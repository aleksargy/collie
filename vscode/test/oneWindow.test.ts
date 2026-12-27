import assert from "node:assert/strict";
import { execFile, execFileSync, spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, test } from "node:test";
import { promisify } from "node:util";
import { HOOK_SETTINGS } from "../src/asks.ts";
import { remoteEnv } from "../src/containers.ts";
import { claudeIn, copyChats, type Entrance } from "../src/entrance.ts";
import { isCollies, OneWindow, startScript } from "../src/oneWindow.ts";
import { dirNameOf } from "../src/projects.ts";
import { quote } from "../src/shell.ts";

const unix = { skip: process.platform === "win32" };
// The space is there on purpose: on a Mac, VS Code keeps extensions' files under "Application Support".
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "collie one-")));
after(() => fs.rmSync(tmp, { recursive: true }));

function program(file: string, text: string): string {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `#!/bin/sh\n${text}\n`, { mode: 0o755 });
  return file;
}

/** A window with two projects, and a claude that says where it runs and what it was told. */
function setting(name: string) {
  const dir = path.join(tmp, name);
  const [shop, api] = ["shop app", "it's an api"].map((p) => path.join(dir, "code", p)) as [string, string];
  for (const p of [shop, api]) fs.mkdirSync(p, { recursive: true });
  const config = path.join(dir, "config");
  const one = new OneWindow(path.join(dir, "Application Support"), config);
  const claude = program(path.join(dir, "bin", "claude"), 'pwd; for a; do printf "[%s]\\n" "$a"; done');
  /** One that waits for something that never comes fails after a while. */
  const start = (cwd: string, ...args: string[]) => execFileSync(one.program, [claude, ...args], { cwd, encoding: "utf8", timeout: 20_000 }).trim().split("\n");
  const addChat = (root: string, id: string) => fs.writeFileSync(path.join(config, "projects", dirNameOf(root), `${id}.jsonl`), "{}\n");
  return { dir, shop, api, config, one, claude, start, addChat };
}

test("a chat also gets the hook through which Collie answers, and other uses of claude don't", unix, () => {
  const { shop, one, start } = setting("asks");
  one.write(shop, false);
  one.show(shop);
  const [cwd, first, second, name, value, ...more] = start(one.home, "--permission-prompt-tool=stdio", "x");
  assert.deepEqual([cwd, first, second, name, more], [shop, "[--permission-prompt-tool=stdio]", "[x]", "[--settings]", []]);
  assert.deepEqual(JSON.parse(value!.slice(1, -1)), JSON.parse(HOOK_SETTINGS));
  assert.deepEqual(start(one.home, "agents", "--json"), [shop, "[agents]", "[--json]"]);
});

test("a new chat starts in the project on show, and an old one where it belongs", unix, () => {
  const { shop, api, one, start, addChat } = setting("chats");
  one.write(shop, false);
  one.show(shop);
  addChat(shop, "old");
  one.show(api);
  assert.equal(one.shown, api);
  const extra = `--add-dir=${api}`;
  assert.deepEqual(start(one.home, "--verbose", extra, "two words"), [api, "[--verbose]", "[two words]"]);
  assert.deepEqual(start(one.home, "--resume", "old", extra, "--add-dir=/other"), [shop, "[--resume]", "[old]", "[--add-dir=/other]"]);
  assert.deepEqual(start(one.home, "--resume=old"), [shop, "[--resume=old]"]);
  assert.deepEqual(start(one.home, "--resume", "unknown"), [api, "[--resume]", "[unknown]"]);
});

test("a window from version 0.6 keeps its file until it takes the new name", () => {
  const { shop, one, config } = setting("old name");
  assert.equal(one.hasOldName, false);
  one.write(shop, false);
  fs.renameSync(one.file, path.join(one.dir, "Collie.code-workspace"));
  const old = new OneWindow(one.dir, config);
  assert.equal(old.hasOldName, true);
  old.takeNewName();
  assert.equal(old.hasOldName, false);
  assert.equal(old.file, one.file);
  assert.ok(fs.existsSync(one.file));
  assert.equal(new OneWindow(one.dir, config).file, one.file);
});

test("a project that isn't trusted gets no chats", unix, () => {
  const { dir, shop, api, one } = setting("trust");
  const claude = program(path.join(dir, "bin", "claude"), 'case $* in *workspace-trust*) [ -e trusted ] && echo \'{"trusted":true}\' || echo \'{"trusted":false}\' ;; *) pwd ;; esac');
  const start = (...args: string[]) => {
    const { stdout, stderr, status } = spawnSync(one.program, [claude, ...args], { cwd: one.home, encoding: "utf8" });
    return status === 0 ? stdout.trim() : stderr;
  };
  fs.writeFileSync(path.join(shop, "trusted"), "");
  one.write(shop, false);
  one.show(shop);
  assert.equal(start("--verbose"), shop);
  one.show(api);
  assert.match(start("--setting-sources=user,project,local"), /until you say that you trust it/);
  assert.match(start("--setting-sources", "user,project", "--verbose"), /until you say that you trust it/);
  // Collie leaves a mark, so that not every chat has to ask. It doesn't outlive a change of where the chats start.
  one.setTrusted(api, true);
  assert.equal(start("--verbose"), api);
  one.show(api);
  assert.equal(start("--verbose"), api);
  one.know(api, "#!/bin/sh\necho container\n");
  assert.equal(one.isTrusted(api), false);
  one.show(api);
  // Without the project's settings, nothing of the project can run.
  assert.equal(start("--setting-sources", "user", "--version"), api);
  // What Claude Code's extension asks for the window is about the empty folder.
  fs.writeFileSync(path.join(one.home, "trusted"), "");
  assert.equal(start("--setting-sources", "user", "workspace-trust", "--json"), '{"trusted":true}');
});

test("new chats wait until it is clear where they start, and all chats of a project whose container isn't up yet", unix, async () => {
  const { shop, api, one, claude, start, addChat } = setting("waits");
  one.write(shop, false);
  for (const p of [api, shop]) one.show(p);
  addChat(shop, "old");
  /** Where a chat starts that has to wait until something has happened. */
  const startAfter = async (it: () => void, ...args: string[]) => {
    let isDone = false;
    const chat = promisify(execFile)(one.program, [claude, ...args], { cwd: one.home });
    void chat.then(() => (isDone = true));
    await new Promise((done) => setTimeout(done, 300));
    assert.equal(isDone, false);
    it();
    return (await chat).stdout.split("\n")[0];
  };
  one.hold();
  assert.equal(start(one.home, "--resume", "old")[0], shop, "an old chat doesn't wait for that");
  assert.equal(await startAfter(() => (one.show(api), one.release())), api);
  one.hold(shop);
  assert.equal(start(one.home)[0], api, "this project's container is up");
  assert.equal(await startAfter(() => one.release(shop), "--resume=old"), shop);
  // A Collie that has ended can't say that it is done.
  fs.writeFileSync(one.waitFileOf(api), String(spawnSync("true").pid));
  assert.deepEqual(start(one.home), [api]);
});

test("a new chat starts in the project where someone asked for it, also if they go to another one meanwhile", unix, async () => {
  const { dir, shop, api, one } = setting("goes on");
  one.write(shop, false);
  for (const p of [api, shop]) one.show(p);
  const claude = program(path.join(dir, "bin", "claude"), 'case $* in *workspace-trust*) sleep 0.5; echo \'{"trusted":true}\' ;; *) pwd ;; esac');
  const startAndGo = async (after: () => void) => {
    one.show(shop);
    const before = one.begunAt;
    const chat = promisify(execFile)(one.program, [claude], { cwd: one.home });
    for (let i = 0; i < 500 && one.begunAt === before; i++) await new Promise((done) => setTimeout(done, 20));
    one.show(api);
    after();
    return (await chat).stdout.trim();
  };
  assert.equal(await startAndGo(() => {}), shop); // while Claude Code says whether the person trusts the project
  one.setTrusted(shop, true);
  one.hold(shop); // while its container starts
  assert.equal(await startAndGo(() => one.release(shop)), shop);
});

test("Collie can tell when a chat has started", unix, () => {
  const { shop, one, start, addChat } = setting("started");
  one.write(shop, false);
  one.show(shop);
  addChat(shop, "old");
  const before = Date.now() - 1000;
  assert.equal(one.resumedAt("old"), undefined);
  assert.equal(one.begunAt, 0);
  start(one.home, "--resume", "old");
  assert.ok(one.resumedAt("old")! > before);
  assert.equal(one.resumedAt("other"), undefined);
  assert.equal(one.begunAt, 0);
  start(one.home);
  assert.ok(one.begunAt > before);
});

test("knows its own program, also one from another computer or a window that is gone", () => {
  const { one } = setting("own");
  assert.equal(isCollies("/Users/me/Library/Application Support/Code/User/globalStorage/aleksargy.collie/window-0a1b2c3d/claude"), true);
  assert.equal(isCollies(one.program), false); // this one isn't in Collie's folder
  assert.equal(isCollies("/usr/local/bin/claude-wrapper"), false);
});

test("in all other windows nothing changes", unix, () => {
  const { shop, api, one, start } = setting("others");
  one.write(shop, false);
  one.show(shop);
  assert.deepEqual(start(api, "--resume", "x", `--add-dir=${shop}`), [api, "[--resume]", "[x]", `[--add-dir=${shop}]`]);
});

test("a chat that Collie runs doesn't open a second time, in no window", unix, () => {
  const { shop, api, one, start, addChat, claude } = setting("running");
  one.write(shop, false);
  one.show(shop);
  addChat(shop, "own");
  one.begins("own", process.pid);
  for (const cwd of [one.home, api]) {
    for (const args of [["--resume=own"], ["--verbose", "--resume", "own"]]) {
      const { status, stderr, stdout } = spawnSync(one.program, [claude, ...args], { cwd, encoding: "utf8" });
      assert.deepEqual([status, stdout], [1, ""]);
      assert.match(stderr, /^Collie is running this chat right now/);
    }
  }
  assert.deepEqual(start(one.home, "--resume=other"), [shop, "[--resume=other]"]);
  one.ends("own");
  assert.deepEqual(start(one.home, "--resume=own"), [shop, "[--resume=own]"]);

  // VS Code crashed, and Claude with it.
  const { pid } = spawnSync("true");
  one.begins("own", pid);
  assert.deepEqual(start(one.home, "--resume=own"), [shop, "[--resume=own]"]);
  one.prepare();
  assert.deepEqual(fs.readdirSync(path.join(one.dir, "running")), []);
});

test("Claude Code finds the old chats of the project on show", unix, () => {
  const { shop, api, config, one, addChat } = setting("history");
  // From a time before Collie's program was in place.
  const history = path.join(config, "projects", dirNameOf(one.home));
  fs.mkdirSync(history, { recursive: true });
  one.write(shop, false);
  one.show(shop);
  addChat(shop, "s");
  one.show(api);
  assert.deepEqual(fs.readdirSync(history), []);
  one.showAsBefore(shop);
  assert.deepEqual(fs.readdirSync(history), ["s.jsonl"]);

  one.remove();
  assert.equal(fs.existsSync(one.dir), false);
  assert.equal(fs.lstatSync(history, { throwIfNoEntry: false }), undefined);
  assert.equal(fs.existsSync(path.join(config, "projects", dirNameOf(shop), "s.jsonl")), true);
});

test("after starting over, the window is a new one", unix, () => {
  const storage = path.join(tmp, "storage");
  const first = OneWindow.in(storage);
  first.prepare();
  assert.equal(OneWindow.in(storage).file, first.file);
  first.remove();
  assert.notEqual(OneWindow.in(storage).file, first.file);
});

test("starting over keeps the copies of chats, whose container may be gone", unix, () => {
  const { dir, shop, one, config } = setting("over");
  one.write(shop, false);
  one.show(shop, "#!/bin/sh\necho container\n");
  fs.writeFileSync(path.join(one.chatsOf(shop), "a.jsonl"), "said");
  one.remove();
  assert.equal(fs.existsSync(one.dir), false);
  const next = new OneWindow(path.join(dir, "next"), config);
  next.write(shop, false);
  next.show(shop);
  assert.deepEqual(fs.readdirSync(next.chatsOf(shop)), []);
  next.show(shop, "#!/bin/sh\necho container\n");
  assert.equal(fs.readFileSync(path.join(next.chatsOf(shop), "a.jsonl"), "utf8"), "said");
});

test("knows the last chat of a project, but not those from a terminal", unix, () => {
  const { shop, api, one } = setting("last");
  one.write(shop, false);
  one.show(shop);
  const chat = (id: string, from: string, time: number) => {
    const file = path.join(one.chatsOf(shop), `${id}.jsonl`);
    fs.writeFileSync(file, `{"type":"mode"}\n{"type":"user","entrypoint":"${from}"}\n`);
    fs.utimesSync(file, time, time);
  };
  chat("older", "claude-vscode", 1);
  chat("newer", "claude-vscode", 2);
  chat("terminal", "cli", 3);
  assert.deepEqual([...one.chatsIn(shop)], ["newer", "older"]);
  assert.deepEqual([...one.chatsIn(shop, "older")], ["older", "newer"]);
  assert.deepEqual([...one.chatsIn(shop, "gone")], ["newer", "older"]);
  assert.deepEqual([...one.chatsIn(api)], []);
});

test("the window opens with one project, and hides the folder it needs for itself", unix, () => {
  const { shop, one } = setting("file");
  one.write(shop, false);
  const { folders, settings } = JSON.parse(fs.readFileSync(one.file, "utf8"));
  assert.deepEqual(folders, [{ path: ".collie" }, { path: shop }]);
  assert.deepEqual(settings["files.exclude"], { "**/.collie": true });
});

test("a project in a container starts its chats in there", unix, () => {
  const { dir, shop, one, start } = setting("container");
  const docker = program(path.join(dir, "bin", "docker"), 'for a; do echo "[$a]"; done');
  one.write(shop, false);
  one.show(shop, startScript([docker, "exec", "-i", "-e", "GREETING=it's me", "c1", "claude"]));
  assert.equal(one.isInContainer(shop), true);
  const env = { ...process.env, CLAUDE_CODE_ENTRYPOINT: "claude-vscode", CLAUDE_CONFIG_DIR: "/mac", CLAUDE_CODE_OAUTH_TOKEN: "secret", CLAUDE_API_KEY: "secret", CLAUDE_CODE_TMPDIR: "/mac/tmp" };
  for (const name of Object.keys(env)) if (name.startsWith("CLAUDE_") && !["CLAUDE_CODE_ENTRYPOINT", "CLAUDE_CONFIG_DIR", "CLAUDE_CODE_OAUTH_TOKEN", "CLAUDE_API_KEY", "CLAUDE_CODE_TMPDIR"].includes(name)) delete env[name as keyof typeof env];
  const out = execFileSync(one.program, ["/mac/claude", "--resume", "x"], { cwd: one.home, env, encoding: "utf8" });
  assert.deepEqual(out.trim().split("\n"), ["[exec]", "[-e]", "[CLAUDE_CODE_ENTRYPOINT]", "[-i]", "[-e]", "[GREETING=it's me]", "[c1]", "[claude]", "[--resume]", "[x]"]);
  fs.writeFileSync(path.join(one.chatsOf(shop), "copy.jsonl"), "");
  one.show(shop);
  assert.equal(one.isInContainer(shop), false);
  assert.deepEqual(fs.readdirSync(one.chatsOf(shop)), []);
  one.show(shop, startScript([docker, "exec", "-i", "c1"]));
  assert.deepEqual(fs.readdirSync(one.chatsOf(shop)), ["copy.jsonl"]);
  one.show(shop);
  assert.deepEqual(start(one.home), [shop]);
});

/** Containers have Linux in them. On a Mac, two of its programs are missing or want something else. */
const LINUX = { stat: 'shift 2; exec /usr/bin/stat -f "%z %m %N" "$@"', sha256sum: "exec /usr/bin/shasum -a 256" };
/** A docker whose containers are this computer: runs what comes after the container's name. */
function hereIs(home: string): string {
  if (process.platform === "darwin") for (const [name, text] of Object.entries(LINUX)) program(path.join(home, "linux", name), text);
  return program(path.join(home, "docker"), `while [ "$1" != c1 ]; do shift; done; shift; HOME=${quote(home)} PATH=${quote(path.join(home, "linux"))}:/usr/bin:/bin exec "$@"`);
}
const entrance = (docker: string): Entrance => ({ docker, container: { id: "c1", user: "dev", folder: "/u/me/shop", mount: "/workspace" }, env: { A: "1" } });

test("finds claude in a container, and keeps what a profile prints out of the way", unix, () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "collie-inside-"));
  after(() => fs.rmSync(dir, { recursive: true }));
  const [old, fresh] = ["2.1.9", "2.1.10"].map((v) => program(path.join(dir, ".vscode-server/extensions", `anthropic.claude-code-${v}-linux`, "resources/native-binary/claude"), `cat; echo "${v} $*"`));
  fs.utimesSync(old!, 1, 1);
  fs.writeFileSync(path.join(dir, ".profile"), "echo Welcome\n");
  const [docker, ...args] = claudeIn(entrance(hereIs(dir)), "-i");
  assert.deepEqual(args.slice(0, 8), ["exec", "-i", "-u", "dev", "-w", "/workspace", "-e", "A=1"]);
  assert.equal(execFileSync(docker!, [...args, "--verbose", "a b"], { input: "in, ", encoding: "utf8", stdio: ["pipe", "pipe", "ignore"] }), "in, 2.1.10 --verbose a b\n");
  fs.rmSync(path.dirname(path.dirname(path.dirname(fresh!))), { recursive: true });
  assert.match(execFileSync(docker!, args, { input: "", encoding: "utf8", stdio: ["pipe", "pipe", "ignore"] }), /^2\.1\.9/);
});

test("copies chats out of a container, and of one that grew only the new part", unix, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "collie-chats-"));
  after(() => fs.rmSync(dir, { recursive: true }));
  const [inside, copies] = [path.join(dir, ".claude/projects/-workspace"), path.join(dir, "copies")];
  for (const d of [inside, copies]) fs.mkdirSync(d, { recursive: true });
  const now = Math.floor(Date.now() / 1000);
  const write = (name: string, text: string, age: number) => {
    fs.writeFileSync(path.join(inside, name), text);
    fs.utimesSync(path.join(inside, name), now - age, now - age);
  };
  const copy = async () => {
    const seen: string[] = [];
    for await (const id of copyChats(entrance(hereIs(dir)), copies, 60)) seen.push(id);
    return seen;
  };
  const read = (name: string) => fs.readFileSync(path.join(copies, name), "utf8");
  const long = "x".repeat(10_000);
  write("a.jsonl", long, 100);
  write("b.jsonl", "short\n", 50);
  write("c d.jsonl", "z", 200);
  write("old.jsonl", "old", 7200);
  assert.deepEqual(await copy(), ["b", "a", "c d"]);
  assert.deepEqual([read("a.jsonl"), read("b.jsonl"), read("c d.jsonl")], [long, "short\n", "z"]);
  assert.equal(fs.statSync(path.join(copies, "a.jsonl")).mtimeMs, (now - 100) * 1000);

  fs.writeFileSync(path.join(copies, "a.jsonl"), `Y${long.slice(1)}`); // to see that the start isn't copied again
  write("a.jsonl", `${long}more\n`, 10);
  write("b.jsonl", "something else\n", 20); // Claude Code wrote it anew
  await copy();
  assert.equal(read("a.jsonl"), `Y${long.slice(1)}more\n`);
  assert.equal(read("b.jsonl"), "something else\n");
  write("a.jsonl", "less", 5);
  await copy();
  assert.equal(read("a.jsonl"), "less");
  assert.deepEqual(fs.readdirSync(copies).sort(), ["a.jsonl", "b.jsonl", "c d.jsonl"]);

  // One that can't be read doesn't hold up the others.
  fs.symlinkSync("nowhere", path.join(inside, "b.jsonl.new"));
  fs.rmSync(path.join(inside, "b.jsonl"));
  fs.mkdirSync(path.join(copies, "e.jsonl"));
  write("e.jsonl", "in the way", 1);
  write("a.jsonl", "less and more", 3);
  await assert.rejects(copy());
  assert.equal(read("a.jsonl"), "less and more");
});

test("fills in the variables that devcontainer.json refers to", () => {
  process.env.COLLIE_TEST = "here";
  const metadata = [{ remoteEnv: { PATH: "${containerEnv:PATH}:/x", GONE: null, WHO: "${localEnv:COLLIE_TEST}", NONE: "${localEnv:COLLIE_NOT_SET:other}", FROM: "${localWorkspaceFolder}/a", TO: "${containerWorkspaceFolder}" } }, { remoteEnv: { WHO: "last" } }];
  const Config = { Env: ["PATH=/bin", "X=a=b"], Labels: { "devcontainer.metadata": JSON.stringify(metadata), "devcontainer.local_folder": "/u/me/shop" } };
  assert.deepEqual(remoteEnv({ Config }, "/workspace"), { PATH: "/bin:/x", WHO: "last", NONE: "other", FROM: "/u/me/shop/a", TO: "/workspace" });
});
