import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, test } from "node:test";
import { keyOf } from "../src/agents.ts";
import { ContainerAgents, findDocker, folderOfAuthority, inside, readContainer, toHost } from "../src/containers.ts";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "collie-docker-"));
after(() => fs.rmSync(tmp, { recursive: true }));

const details = (metadata: unknown, more = {}) => ({
  Config: { User: "node", Labels: { "devcontainer.local_folder": "/u/me/shop", "devcontainer.metadata": JSON.stringify(metadata), ...more } },
  Mounts: [
    { Source: "/run/docker.sock", Destination: "/var/run/docker.sock" },
    { Source: "/host_mnt/u/me/shop", Destination: "/workspace" },
  ],
});

test("reads which project a container is for, and who works in it", () => {
  const c = readContainer("c1", details([{ remoteUser: "vscode" }, { init: true }, { remoteUser: "dev" }]));
  assert.deepEqual(c, { id: "c1", folder: "/u/me/shop", mount: "/workspace", user: "dev" });
  assert.equal(readContainer("c1", details([{ containerUser: "box" }])).user, "box");
  assert.equal(readContainer("c1", details({ remoteUser: "one" })).user, "one");
  assert.equal(readContainer("c1", details([])).user, "node");
  assert.equal(readContainer("c1", details([], { "devcontainer.metadata": "{broken" })).user, "node");
});

test("a folder inside a git repository, which is there as a whole", () => {
  const Labels = { "devcontainer.local_folder": "/u/me/mono/apps/shop" };
  const Mounts = [
    { Source: "/u/me", Destination: "/home/dev/mac" },
    { Source: "/host_mnt/u/me/mono", Destination: "/workspaces/mono" },
  ];
  assert.equal(readContainer("c1", { Config: { Labels }, Mounts }).mount, "/workspaces/mono/apps/shop");
});

test("a folder in the container is one in the project", () => {
  const c = readContainer("c1", details([]));
  assert.equal(toHost("/workspace", c), "/u/me/shop");
  assert.equal(toHost("/workspace/src/app", c), "/u/me/shop/src/app");
  assert.equal(toHost("/home/dev", c), "/u/me/shop");
});

test("a window's address leads back to the project", () => {
  const hex = (s: string) => Buffer.from(s).toString("hex");
  assert.equal(folderOfAuthority(`dev-container+${hex("/u/me/shop")}`), "/u/me/shop");
  assert.equal(folderOfAuthority(`dev-container+${hex('{"hostPath":"/u/me/shop","configFile":{}}')}@desktop-linux`), "/u/me/shop");
  assert.equal(folderOfAuthority("ssh-remote+server"), undefined);
});

test("scripts look for Claude Code's files where VS Code tells it to keep them", () => {
  const c = readContainer("c1", details([{ remoteEnv: { CLAUDE_CONFIG_DIR: "${containerWorkspaceFolder}/.claude", TOKEN: "secret" } }]));
  assert.deepEqual(inside(c), ["-u", "node", "-e", "CLAUDE_CONFIG_DIR=/workspace/.claude", "c1"]);
  assert.ok(!JSON.stringify(c).includes("secret")); // Collie writes down what it knows of a container
  assert.deepEqual(inside(readContainer("c1", details([]))), ["-u", "node", "c1"]);
});

/** A docker that answers from files next to it, and writes down what it was asked. */
function fakeDocker(name: string) {
  const dir = path.join(tmp, name);
  fs.mkdirSync(dir);
  const program = path.join(dir, "docker");
  fs.writeFileSync(program, `#!/bin/sh\necho "$1" >>'${dir}/asked'\n[ -f '${dir}/'"$1" ] || { echo "$1 is broken" >&2; exit 1; }\ncat '${dir}/'"$1"\n`, { mode: 0o755 });
  return {
    program,
    answer: (command: string, text: string) => fs.writeFileSync(path.join(dir, command), text),
    breaks: (command: string) => fs.rmSync(path.join(dir, command)),
    asked: () => fs.readFileSync(path.join(dir, "asked"), "utf8").trim().split("\n"),
  };
}
const unix = { skip: process.platform === "win32" };
const session = { cwd: "/workspace/src", kind: "background", id: "ab12", startedAt: 1 };

test("lists the agents in a container as part of the project", unix, async () => {
  const d = fakeDocker("good");
  d.answer("ps", "c1\n");
  d.answer("inspect", JSON.stringify([details([{ remoteUser: "dev" }])]));
  d.answer("exec", JSON.stringify([session]));
  const agents = new ContainerAgents(assert.fail);
  const [a] = await agents.list(d.program, 0);
  assert.equal(a!.cwd, "/u/me/shop/src");
  assert.equal(a!.container!.user, "dev");
  assert.equal(keyOf(a!), "c1-ab12");
  await agents.list(d.program, 3_000);
  assert.deepEqual(d.asked(), ["ps", "inspect", "exec", "ps", "exec"]);

  d.answer("ps", "");
  assert.deepEqual(await agents.list(d.program, 6_000), []);
});

test("a container that fails keeps its last agents for a while, and is left alone", unix, async () => {
  const d = fakeDocker("shaky");
  d.answer("ps", "c1\n");
  d.answer("inspect", JSON.stringify([details([])]));
  d.answer("exec", JSON.stringify([session]));
  const problems: string[] = [];
  const agents = new ContainerAgents((p) => problems.push(p));
  await agents.list(d.program, 0);
  d.breaks("exec");
  for (const now of [3_000, 6_000, 9_000, 12_000]) assert.equal((await agents.list(d.program, now)).length, 1);
  assert.equal(d.asked().filter((a) => a === "exec").length, 4, "the longer it fails, the longer the breaks");
  assert.equal((await agents.list(d.program, 70_000)).length, 0);
  assert.deepEqual(problems, ["Container c1: exec is broken"]);
  d.answer("exec", JSON.stringify([session]));
  assert.equal((await agents.list(d.program, 110_000)).length, 1);
});

test("when docker doesn't answer for a moment, its containers and their agents are still there", unix, async () => {
  const d = fakeDocker("hiccup");
  d.answer("ps", "c1\n");
  d.answer("inspect", JSON.stringify([details([])]));
  d.answer("exec", JSON.stringify([session]));
  const agents = new ContainerAgents(() => {});
  await agents.list(d.program, 0);
  d.breaks("ps");
  assert.equal((await agents.list(d.program, 3_000)).length, 1);
  assert.equal((await agents.open(d.program, 4_000)).length, 1);
  assert.deepEqual(await agents.open(d.program, 70_000), []);
  d.answer("ps", "c1\n");
  assert.equal((await agents.open(d.program, 110_000)).length, 1);
});

test("asks docker once for everyone who wants to know in the same round", unix, async () => {
  const d = fakeDocker("once");
  d.answer("ps", "");
  const agents = new ContainerAgents(assert.fail);
  await Promise.all([agents.list(d.program, 5_000), agents.open(d.program, 5_500, 5_000)]);
  await agents.open(d.program, 6_000, 4_000);
  assert.deepEqual(d.asked(), ["ps"]);
  await agents.open(d.program, 6_000);
  assert.deepEqual(d.asked(), ["ps", "ps"]);
});

test("knows more of an agent in a container from what Claude Code writes down in there", unix, async () => {
  const d = fakeDocker("details");
  d.answer("ps", "c1\n");
  d.answer("inspect", JSON.stringify([details([])]));
  const running = { cwd: "/workspace", kind: "interactive", sessionId: "s1", pid: 7, startedAt: 1 };
  // Of another container with the same ~/.claude.
  const [theirs, ours] = [{ ...session, id: "cd34", cwd: "/workspaces/other" }, session];
  const about = { pid: 7, sessionId: "s1", entrypoint: "claude-vscode", statusUpdatedAt: 5 };
  d.answer("exec", `${JSON.stringify({ ...about, sessionId: "s0" })}\n${JSON.stringify(about)}\n${JSON.stringify([running, theirs, ours])}`);
  const found = await new ContainerAgents(assert.fail).list(d.program, 0);
  assert.deepEqual(found.map((a) => [keyOf(a), a.entrypoint, a.statusAt]), [["c1-s1", "claude-vscode", 5], ["c1-ab12", undefined, undefined]]);
});

test("without a running docker there are no containers, and one complaint", unix, async () => {
  const d = fakeDocker("closed");
  const problems: string[] = [];
  const agents = new ContainerAgents((p) => problems.push(p));
  for (let now = 0; now <= 120_000; now += 3_000) assert.deepEqual(await agents.list(d.program, now), []);
  assert.deepEqual(problems, ["docker: ps is broken"]);
  assert.equal(d.asked().length, 8);
  assert.equal(findDocker(path.dirname(d.program)), d.program);
  assert.equal(findDocker(tmp), undefined);
});

test("a chat only ended if its container did, and not if docker has no answer for a moment", unix, async () => {
  const program = path.join(tmp, "says");
  const says = (command: string) => fs.writeFileSync(program, `#!/bin/sh\n${command}\n`, { mode: 0o755 });
  const agents = new ContainerAgents(() => {});
  const c = readContainer("c1", details([]));
  const outcome = async () => (await agents.endingOf(program, c, "s1"))?.outcome;
  says(`echo '{"type":"assistant","timestamp":"2026-12-22T10:46:00.000Z","message":{"stop_reason":"end_turn"}}'`);
  assert.equal(await outcome(), "done");
  for (const [problem, expected] of [["Error response from daemon: No such container: c1", "open"], ["Error response from daemon: container c1 is not running", "open"], ["context deadline exceeded", "unknown"]] as const) {
    says(`echo '${problem}' >&2; exit 1`);
    assert.equal(await outcome(), expected);
  }
  // While docker is silent, nobody asks for each chat.
  says("echo 'i/o timeout' >&2; exit 1");
  await agents.open(program, 0);
  says("echo asked >&2; touch asked; exit 1");
  assert.equal(await outcome(), "unknown");
});
