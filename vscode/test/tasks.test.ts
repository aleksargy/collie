import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { test } from "node:test";
import type { Agent } from "../src/agents.ts";
import { isEndless, readTasks, Tasks } from "../src/tasks.ts";

const T = Date.parse("2026-12-26T22:00:00.000Z");
const MIN = 60_000;
const at = (min: number) => new Date(T + min * MIN).toISOString();

// As Claude Code 2.1.358 writes it down
const uses = (min: number, id: string, name: string, input: object) => JSON.stringify({ type: "assistant", timestamp: at(min), message: { role: "assistant", content: [{ type: "tool_use", id, name, input }] } });
const result = (min: number, use: string, toolUseResult: object) => JSON.stringify({ type: "user", timestamp: at(min), message: { role: "user", content: [{ tool_use_id: use, type: "tool_result", content: "…" }] }, toolUseResult });
const notice = (ids: string[], status?: string) => `<task-notification>\n${ids.map((id) => `<task-id>${id}</task-id>`).join("\n")}\n${status ? `<status>${status}</status>\n` : ""}<summary>…</summary>\n</task-notification>`;
const queued = (min: number, content: string) => JSON.stringify({ type: "queue-operation", operation: "enqueue", timestamp: at(min), content });
const command = (min: number, id: string, input: object) => [uses(min, `toolu_${id}`, "Bash", { run_in_background: true, ...input }), result(min, `toolu_${id}`, { backgroundTaskId: id })];

const open = (lines: string[]) => readTasks(lines).filter((t) => t.endedAt === undefined).map((t) => t.says);

test("a command runs until Claude hears of its end", () => {
  const lines = [...command(0, "b1", { command: "./evals.sh", description: "Run the evals" }), ...command(1, "b2", { command: "sleep 60\necho two" })];
  assert.deepEqual(open(lines), ["Run the evals", "sleep 60"]);
  assert.deepEqual(open([...lines, queued(3, notice(["b1"], "completed"))]), ["sleep 60"]);
  assert.deepEqual(open([...lines, queued(3, notice(["b2"], "killed"))]), ["Run the evals"], "the person stopped it");
  assert.deepEqual(open([...lines, result(3, "toolu_x", { task_id: "b1", message: "Successfully stopped task: b1" })]), ["sleep 60"], "Claude stopped it");
  const orphans = JSON.stringify({ type: "user", timestamp: at(3), message: { role: "user", content: notice(["b1", "b2"], "stopped") } });
  assert.deepEqual(open([...lines, orphans]), [], "Claude Code was closed in between");
});

test("a helper, a monitor, and a command that Claude Code itself put into the background", () => {
  const helper = [uses(0, "t1", "Agent", { description: "Look into it", prompt: "…" }), result(0, "t1", { isAsync: true, status: "async_launched", agentId: "a1" })];
  const monitor = (more: object) => [uses(0, "t2", "Monitor", { description: "Wait for CI", command: "gh run watch" }), result(0, "t2", { taskId: "m1", timeoutMs: 5 * MIN, persistent: false, ...more })];
  const slow = [uses(0, "t3", "Bash", { command: "make evals", description: "Run it" }), result(2, "t3", { backgroundTaskId: "b3", timedOutAfterMs: 120_000 })];
  assert.deepEqual(open([...helper, ...monitor({}), ...slow]), ["Look into it", "Wait for CI", "Run it"]);
  assert.deepEqual(open([...monitor({}), queued(1, notice(["m1"]))]), ["Wait for CI"], "it only saw a line");
  assert.equal(readTasks(monitor({}))[0]!.until, T + 5 * MIN);
  assert.deepEqual(open(monitor({ persistent: true })), [], "it goes on for ever");
});

test("what only looks like a task is none", () => {
  const todo = result(0, "t1", { success: true, taskId: "1", updatedFields: ["status"] });
  const read = result(0, "t2", { file: { content: `{"backgroundTaskId":"b9"} ${notice(["b1"], "completed")}` } });
  const [use, started] = command(0, "b1", { command: "./evals.sh" }) as [string, string];
  const aside = started.replace('"type":"user"', '"isSidechain":true,"type":"user"');
  assert.deepEqual(open([todo, read, use, aside, "{half a line"]), []);
  assert.deepEqual(open([use, started, read]), ["./evals.sh"], "a file that Claude has read tells nothing about it");
});

test("a server goes on for ever, so no chat waits for one", () => {
  for (const c of ["npm run dev", "cd web && pnpm dev --port 3000", "PORT=1 npm start", "npx vite", "uv run --directory api uvicorn app:main --reload", "varlock run --inject vars -- uv run uvicorn app:main", "python3 -m http.server 8000", "docker compose up", "docker compose -f dev.yml logs -f api", "tail -f out.log", "npx tsc -w", "npm test -- --watch", "make dev", "./manage.py runserver", "next dev -p 3001", "kubectl -n x port-forward svc/db 5432", "npm run dev:web"]) assert.ok(isEndless(c), c); // prettier-ignore
  for (const c of ["npm test", "npm run build", "vite build", "docker compose up -d", "npm run dev & sleep 5; npx playwright test; kill %1", 'D=/tmp/x && varlock run --inject vars -- uv run --directory "$D" evals --rounds 10', "make evals", "tail -n 5 out.log", "cd dev && ./run.sh", "echo npm start", "npm run start-evals", "watchman --version"]) assert.ok(!isEndless(c), c); // prettier-ignore
  assert.deepEqual(open(command(0, "b1", { command: "npm run dev", description: "Start it" })), []);
});

test("asks the chat's file only for what is new, and forgets what is over", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "collie-tasks-"));
  const folder = path.join(dir, "projects", "-code-app");
  fs.mkdirSync(folder, { recursive: true });
  const file = path.join(folder, "s1.jsonl");
  const before = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = dir;
  try {
    fs.writeFileSync(file, `${command(0, "b1", { command: "./evals.sh", description: "Run the evals" }).join("\n")}\n`);
    const agent: Agent = { cwd: "/code/app", kind: "interactive", startedAt: T - MIN, statusAt: T + 1000, pid: 7, sessionId: "s1", status: "idle" };
    const ignored = new Set<string>();
    const tasks = new Tasks((id) => ignored.has(id));
    const says = async (a: Agent, min: number) => (await tasks.of(a, T + min * MIN)).map((t) => t.says);
    assert.deepEqual(await says(agent, 1), ["Run the evals"]);
    assert.deepEqual(await says(agent, 1), ["Run the evals"], "nothing is new");
    ignored.add("b1");
    assert.deepEqual(await says(agent, 1), [], "the person said that it goes on for ever");
    ignored.clear();
    assert.deepEqual(await says(agent, 119), ["Run the evals"]);
    assert.deepEqual(await says(agent, 121), [], "nobody knows whether it ever ends");
    assert.deepEqual(await says({ ...agent, startedAt: T + MIN, statusAt: T + 2 * MIN }, 3), [], "it ended with the program that ran the chat");
    assert.deepEqual(await says({ ...agent, startedAt: T + MIN, statusAt: T + MIN }, 3), [], "nobody has written since it was opened");
    fs.appendFileSync(file, `${queued(4, notice(["b1"], "completed"))}\n`);
    assert.deepEqual(await tasks.of(agent, T + 4.05 * MIN), [{ id: "b1", says: "Run the evals", at: T, isOver: true }], "Claude is about to hear of it");
    assert.deepEqual(await says(agent, 4.2), []);
    assert.deepEqual(await says({ ...agent, sessionId: "s2" }, 1), [], "nothing was written down yet");
  } finally {
    if (before === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = before;
    fs.rmSync(dir, { recursive: true });
  }
});
