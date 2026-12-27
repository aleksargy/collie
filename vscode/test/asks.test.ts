import assert from "node:assert/strict";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, test } from "node:test";
import { askOf, Asks, HOOK_SETTINGS, NO, readHook, sentenceOf, yes } from "../src/asks.ts";
import { Runs } from "../src/runs.ts";

const unix = { skip: process.platform === "win32" };
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "collie asks-")));
process.env.CLAUDE_CONFIG_DIR = path.join(tmp, "config");
after(() => fs.rmSync(tmp, { recursive: true }));
const until = async (isTrue: () => unknown) => {
  for (let i = 0; i < 100 && !(await isTrue()); i++) await new Promise((done) => setTimeout(done, 30));
  assert.ok(await isTrue(), "it took too long");
};

test("says what a chat wants, and offers a yes only for what is all there", () => {
  const say = (tool: string, input: Record<string, unknown>) => {
    const ask = askOf("s", tool, input, "/p/shop");
    return `${sentenceOf(ask)}${ask.isWhole ? "" : " (look first)"}`;
  };
  assert.equal(say("Bash", { command: "npm test", description: "Runs the tests" }), "wants to run npm test");
  assert.equal(say("Bash", { command: "npm test\nrm -rf /" }), "wants to run npm test… (look first)");
  assert.equal(say("Bash", { command: `echo ${"x".repeat(300)}` }).endsWith("… (look first)"), true);
  assert.equal(say("Edit", { file_path: "/p/shop/src/a.ts" }), "wants to change src/a.ts");
  assert.equal(say("Write", { file_path: "/etc/hosts" }), "wants to write /etc/hosts");
  assert.equal(say("mcp__jira__create_issue", { title: "x" }), 'wants to use create_issue of jira with {"title":"x"}');
  assert.equal(say("Bash", {}), "wants to run  (look first)");
  assert.equal(say("ExitPlanMode", { plan: "…" }), "has a plan for you to read (look first)");
  assert.equal(say("AskUserQuestion", { questions: [{ question: "Keep the lockfile?", options: [{ label: "Yes" }] }] }), "asks: “Keep the lockfile?” (look first)");
});

test("answers go to Claude together with the questions", () => {
  const input = { questions: [{ question: "Which?", options: [{ label: "A", description: "a" }, { label: "B" }], multiSelect: true }] };
  const ask = askOf("s", "AskUserQuestion", input);
  assert.deepEqual(ask.questions, [{ question: "Which?", choices: [{ label: "A", description: "a" }, { label: "B", description: "" }], isMulti: true }]);
  assert.deepEqual(yes(ask, { "Which?": "A, B" }), { behavior: "allow", updatedInput: { ...input, answers: { "Which?": "A, B" } } });
  assert.deepEqual(yes(ask), { behavior: "allow" });
  assert.equal(readHook("nothing"), undefined);
});

test("the hook writes the question down, waits, and hands Collie's answer to Claude Code", unix, async () => {
  const { command } = JSON.parse(HOOK_SETTINGS).hooks.PermissionRequest[0].hooks[0];
  const start = (session: string, what = "npm test", agent_id?: string) => {
    const hook = spawn("sh", ["-c", command]) as ChildProcessWithoutNullStreams & { text?: string };
    hook.stdout.on("data", (d) => (hook.text = (hook.text ?? "") + d));
    hook.stdin.end(JSON.stringify({ session_id: session, cwd: "/p", tool_name: "Bash", tool_input: { command: what }, agent_id }));
    return hook;
  };
  const asks = new Asks((problem) => assert.fail(problem));
  const left = () => fs.readdirSync(Asks.folder());
  const first = start("s1");
  await until(async () => (await asks.read([]), asks.of("s1")));
  const second = start("s2");
  await until(async () => (await asks.read([]), asks.of("s1") && asks.of("s2")));
  assert.equal(asks.of("s1")!.ask.object, "npm test");
  assert.equal(await asks.read([]), false, "nothing is new");

  await asks.of("s1")!.answer(NO);
  assert.equal(asks.of("s1"), undefined);
  await until(() => first.exitCode !== null);
  assert.deepEqual(JSON.parse(first.text!), { hookSpecificOutput: { hookEventName: "PermissionRequest", decision: NO } });

  // Someone answers in the chat. Claude Code doesn't tell the hook, and asks the next thing.
  const third = start("s2", "git push");
  await until(async () => (await asks.read([]), asks.of("s2")!.ask.object === "git push"));
  const helper = start("s2", "ls", "a1");
  await until(async () => (await asks.read([]), left().length === 3));
  assert.equal(asks.of("s2")!.ask.object, "git push", "a helper's question comes after it");
  await asks.tidy(() => true, Date.now());
  await until(() => second.exitCode !== null);
  assert.deepEqual([second.text, third.exitCode, helper.exitCode], [undefined, null, null], "only the old one is over");
  await asks.tidy((session) => session === "s2", Date.now() + 60_000);
  await until(() => third.exitCode !== null && helper.exitCode !== null && !left().length);
  assert.equal(asks.of("s2"), undefined);

  const fourth = start("s2");
  await until(async () => (await asks.read([]), asks.of("s2")));
  fourth.kill();
  await until(() => !left().length);
  assert.equal(await asks.read([]), true);
  assert.equal(asks.of("s2"), undefined);
});

/** Talks like Claude Code with `--input-format stream-json`. */
const CLAUDE = `
const say = (what) => console.log(JSON.stringify(what));
let input = "";
process.stdin.on("data", (d) => {
  const lines = (input += d).split("\\n");
  input = lines.pop();
  for (const line of lines.map((l) => JSON.parse(l))) {
    const text = line.message?.content;
    if (text === "die") process.exit(console.error("No conversation found") ?? 1);
    if (line.request?.subtype === "interrupt") say({ type: "result", subtype: "error_during_execution", is_error: true });
    if (text === "two at once") for (const n of ["r1", "r2"]) say({ type: "control_request", request_id: n, request: { subtype: "can_use_tool", tool_name: "Bash", input: { command: n }, agent_id: "helper " + n } });
    else if (text === "with a helper") {
      say({ type: "system", subtype: "background_tasks_changed", tasks: [{ task_type: "local_agent" }, { task_type: "local_bash" }] });
      say({ type: "result", result: "The helper is at it", is_error: false, structured_output: { notes: [] } });
      setTimeout(() => say({ type: "control_request", request_id: "r1", request: { subtype: "can_use_tool", tool_name: "Bash", input: { command: "ls" } } }), 100);
    } else if (text === "just answer") say({ type: "result", result: "Done", is_error: false, structured_output: { notes: [] } });
    else if (text) say({ type: "control_request", request_id: "r1", request: { subtype: "can_use_tool", tool_name: "Bash", input: { command: text } } });
    if (process.argv.includes("--helper") && line.type === "control_response") say({ type: "system", subtype: "background_tasks_changed", tasks: [{ task_type: "local_bash" }] });
    if (line.type === "control_response" && !(process.argv.includes("--two") && !global.isSecond && (global.isSecond = true))) say({ type: "result", result: JSON.stringify(line.response), is_error: false });
  }
});
process.stdin.on("end", () => process.exit(0));
if (process.argv.includes("--broken")) process.exit(3);
`;

test("runs a chat by itself: it is on the list from the start, asks through Collie, and rests when it is done", async () => {
  const asks = new Asks(() => {});
  const file = path.join(tmp, "runs.json");
  let changes = 0;
  const running = new Map<string, number>();
  const keeper = { begins: (session: string, pid: number) => void running.set(session, pid), ends: (session: string) => void running.delete(session) };
  const runs = new Runs(file, asks, keeper, () => changes++);
  const start = (text: string, ...more: string[]) => runs.start([process.execPath, "-e", CLAUDE, "--", ...more], { root: tmp, text, args: [] });
  const { session, ended } = start("npm test\nplease");
  const status = () => runs.agents().find((a) => a.sessionId === session);
  assert.deepEqual([status()?.status, status()?.name, runs.isAtWork(session)], ["busy", "npm test", true]);
  assert.ok(running.get(session)! > 0, "whoever would open the chat a second time can find out");
  await until(() => asks.of(session));
  assert.deepEqual([status()?.status, status()?.waitingFor], ["waiting", "permission prompt"]);
  await asks.of(session)!.answer({ behavior: "allow" });
  const end = await ended;
  assert.deepEqual(JSON.parse(end.text).response, { updatedInput: { command: "npm test\nplease" }, behavior: "allow" });
  assert.deepEqual([end.isOk, status()?.status, runs.isAtWork(session), running.size], [true, "idle", false, 0]);
  assert.ok(changes >= 3);
  assert.equal(new Runs(file, asks, keeper, () => {}).get(session)?.root, tmp, "another window knows it, too");

  const stopped = start("npm start");
  await until(() => asks.of(stopped.session));
  runs.stop(stopped.session);
  assert.deepEqual(await stopped.ended, { isOk: false, text: "", isStopped: true });
  assert.equal(asks.of(stopped.session), undefined);

  assert.deepEqual((await start("just answer").ended).answer, { notes: [] });
  assert.deepEqual(await start("die").ended, { isOk: false, text: "", problem: "No conversation found" });
  assert.equal((await start("x", "--broken").ended).problem, "Claude Code ended with 3");
  const missing = runs.start([path.join(tmp, "nowhere")], { root: tmp, text: "x", args: [] });
  assert.match((await missing.ended).problem!, /ENOENT/);

  // Two helpers ask at the same time. Neither question gets lost.
  const two = start("two at once", "--two");
  const asked = () => asks.of(two.session)?.ask;
  await until(() => asked());
  assert.deepEqual([asked()!.object, asked()!.helper], ["r1", "helper r1"]);
  await asks.of(two.session)!.answer({ behavior: "allow" });
  assert.equal(asked()!.object, "r2");
  assert.ok(asks.of(two.session)!.at > 0);
  await asks.of(two.session)!.answer({ behavior: "allow" });
  assert.equal((await two.ended).isOk, true);

  // Claude has answered, but a helper still wants something. Without anyone to ask, it would be told no.
  const helped = start("with a helper", "--helper");
  await until(() => asks.of(helped.session));
  await asks.of(helped.session)!.answer({ behavior: "allow" });
  const last = await helped.ended;
  assert.deepEqual([JSON.parse(last.text).response.behavior, last.answer], ["allow", { notes: [] }]);
});
