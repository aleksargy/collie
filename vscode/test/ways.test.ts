import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, test } from "node:test";
import { lateness, readContainer } from "../src/containers.ts";
import { copyPart, startScriptOf, type Entrance } from "../src/entrance.ts";
import { OneWindow } from "../src/oneWindow.ts";
import { inContainer } from "../src/shells.ts";
import { Ways } from "../src/ways.ts";

const unix = { skip: process.platform === "win32" };
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "collie-ways-")));
after(() => fs.rmSync(tmp, { recursive: true }));

/** A project, and a docker that knows one container at most: `state` is "running", "stopped" or "none", or "down" for no docker. */
function setting(name: string) {
  const dir = path.join(tmp, name);
  const root = path.join(dir, "shop");
  fs.mkdirSync(path.join(root, ".devcontainer"), { recursive: true });
  const file = (f: string) => path.join(dir, f);
  const program = file("docker");
  fs.writeFileSync(program, `#!/bin/sh
cd '${dir}'; echo "$1" >>asked; state=$(cat state)
[ $state = down ] && { echo "no docker" >&2; exit 1; }
case $1 in
  ps) [ $state = none ] || cat id ;;
  inspect) sed "s/RUNNING/$([ $state = running ] && echo true || echo false)/" details ;;
  start) [ -e broken ] && { echo "port is taken" >&2; exit 1; }; sleep 0.1; echo running >state ;;
esac`, { mode: 0o755 });
  const setId = (id: string) => {
    fs.writeFileSync(file("id"), id);
    fs.writeFileSync(file("details"), JSON.stringify([{ Id: id, State: { Running: "RUNNING" }, Config: { User: "dev", Labels: { "devcontainer.local_folder": root } }, Mounts: [{ Source: root, Destination: "/workspace" }] }]).replace('"RUNNING"', "RUNNING"));
  };
  const setState = (state: string) => fs.writeFileSync(file("state"), state);
  setId("c1");
  const one = new OneWindow(file("window"), file("config"));
  const ways = new Ways({ one, docker: () => program, log: { info: () => {}, warn: () => {} } });
  const container = (id = "c1") => readContainer(id, JSON.parse(fs.readFileSync(file("details"), "utf8").replace("RUNNING", "true"))[0]);
  const asked = () => (fs.existsSync(file("asked")) ? fs.readFileSync(file("asked"), "utf8").trim().split("\n") : []);
  /** What Collie does once it knows the way. */
  const show = async () => {
    const way = await ways.find(root);
    if ("entrance" in way) one.show(root, startScriptOf(way.entrance));
    else if (way.is === "here") one.show(root);
    return way;
  };
  return { file, root, one, ways, setId, setState, container, asked, show };
}

test("a container that is running, and one that has to start first", unix, async () => {
  const { root, ways, setState, container, asked, show } = setting("start");
  setState("stopped");
  const way = await show();
  assert.ok(way.is === "stopped");
  const starting = ways.start(root, way.entrance);
  assert.equal((await ways.find(root)).is, "starting");
  await starting;
  assert.equal((await ways.find(root)).is, "ready");
  ways.notice([container()]);
  const before = asked().length;
  assert.equal((await ways.find(root)).is, "ready");
  assert.equal(asked().length, before); // no need to ask docker again
});

test("a container that can't start says why, and can be tried again", unix, async () => {
  const { file, root, ways, setState, show } = setting("broken");
  setState("stopped");
  fs.writeFileSync(file("broken"), "");
  const way = await show();
  assert.ok(way.is === "stopped");
  await assert.rejects(ways.start(root, way.entrance), /port is taken/);
  assert.equal((await ways.find(root)).is, "stopped");
});

test("a project that was in a container doesn't move to this computer by itself", unix, async () => {
  const { root, ways, setState, show, one } = setting("gone");
  setState("running");
  assert.equal((await show()).is, "ready");
  setState("down");
  assert.deepEqual(await ways.find(root), { is: "unreachable", isOnlyWay: true });
  setState("none");
  assert.deepEqual(await ways.find(root), { is: "gone", isOnlyWay: true });
  assert.equal(one.isInContainer(root), true);
  ways.stayHere(root);
  assert.equal((await show()).is, "here");
  assert.equal(one.isInContainer(root), false);
  assert.equal((await ways.find(root)).is, "here");
});

test("one that wants a container, but has never been in one, can be used here meanwhile", unix, async () => {
  const { setState, show } = setting("never");
  setState("down");
  assert.deepEqual(await show(), { is: "unreachable", isOnlyWay: false });
  setState("none");
  assert.equal((await show()).is, "here");
});

test("notices the first container of a project, and a new one", unix, async () => {
  const { root, ways, setId, setState, container, show } = setting("first");
  setState("none");
  assert.equal(await ways.prepare(root), true);
  assert.equal((await show()).is, "here");
  setState("running");
  ways.notice([container()]);
  setState("stopped"); // someone closed its window again before they came back to Collie
  ways.notice([]);
  assert.equal((await show()).is, "stopped");
  setState("running");
  setId("c2");
  ways.notice([container("c2")]);
  const way = await show();
  assert.ok(way.is === "ready");
  assert.equal(way.entrance.container.id, "c2");
});

test("prepares what it can without starting anything", unix, async () => {
  const { root, ways, setState, asked, one } = setting("prepare");
  setState("stopped");
  assert.equal(await ways.prepare(root), false);
  assert.ok(!asked().includes("start"));
  setState("down");
  await assert.rejects(ways.prepare(root), /no docker/);
  setState("running");
  assert.equal(await ways.prepare(root), true);
  assert.equal(one.isInContainer(root), true);
});

test("a copy that doesn't get any further ends", unix, async () => {
  const program = path.join(tmp, "stuck");
  fs.writeFileSync(program, "#!/bin/sh\nprintf abc\nexec sleep 60\n", { mode: 0o755 });
  const entrance: Entrance = { docker: program, container: { id: "c1", user: "dev", folder: "/u/me/shop", mount: "/workspace" }, env: {} };
  await assert.rejects(copyPart(entrance, "-workspace", "a.jsonl", 0, 6, path.join(tmp, "a.jsonl"), 100), /Only a part/);
});

test("knows when a container's clock is behind", () => {
  const now = 1_800_000_000_000;
  assert.equal(lateness("now 1800000000\n[]", now + 900), 0);
  assert.equal(lateness("Welcome\nnow 1799999880\n[]", now), 120_000);
  assert.equal(lateness("[]", now), 0);
});

/** Runs the terminal of a project in a container, and lets it have a conversation. */
function terminal(name: string, script: string) {
  const dir = path.join(tmp, name);
  fs.mkdirSync(dir);
  const docker = path.join(dir, "docker");
  fs.writeFileSync(docker, `#!/bin/sh\ncd '${dir}'\n${script}\n`, { mode: 0o755 });
  const wait = path.join(dir, "wait");
  const child = spawn("/bin/sh", inContainer("it's a shop", wait, "c1", [docker, "exec", "a b"]));
  let said = "";
  child.stdout.on("data", (d: Buffer) => (said += d));
  const ended = new Promise<number | null>((resolve) => child.on("close", resolve));
  const says = async (what: RegExp) => {
    for (let i = 0; i < 100 && !what.test(said); i++) await new Promise((done) => setTimeout(done, 20));
    assert.match(said, what);
    said = "";
  };
  return { dir, wait, enter: () => child.stdin.write("\n"), says, ended };
}

test("a terminal ends with its shell, but stays when the container stops", unix, async () => {
  const running = terminal("ends", 'case $1 in inspect) echo true ;; exec) echo "shell $2"; exit 130 ;; esac');
  await running.says(/shell a b/);
  assert.equal(await running.ended, 0);
  const t = terminal("stops", "case $1 in inspect) [ -e again ] && echo true || echo false ;; exec) echo shell; [ -e again ] || exit 137 ;; esac");
  await t.says(/shell\n\nThe dev container of it's a shop has stopped\. Press Enter/);
  fs.writeFileSync(path.join(t.dir, "again"), "");
  t.enter();
  await t.says(/^shell\n$/);
  assert.equal(await t.ended, 0);
});

test("a terminal waits while its container starts, unless Collie is gone", unix, async () => {
  const dir = path.join(tmp, "waits");
  const wait = path.join(dir, "wait");
  const docker = "case $1 in inspect) echo true ;; *) echo shell ;; esac";
  const t = terminal("waits", `[ -e first ] || { touch first; echo ${process.pid} >wait; }; ${docker.replace("echo true", "[ -e second ] && echo true; touch second")}`);
  await t.says(/shell\n\nThe dev container of .* has stopped/);
  t.enter();
  await t.says(/is starting…\n$/);
  await new Promise((done) => setTimeout(done, 200));
  fs.rmSync(wait);
  await t.says(/shell/);
  assert.equal(await t.ended, 0);
});
