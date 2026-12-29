import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, test } from "node:test";
import { Awake, isToHold, LINGER_MS } from "../src/awake.ts";
import { isAlive } from "../src/shared.ts";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "collie-awake-"));
after(() => fs.rmSync(tmp, { recursive: true }));
const until = async (is: () => boolean) => {
  for (let i = 0; i < 200 && !is(); i++) await new Promise((r) => setTimeout(r, 10));
  assert.ok(is());
};
/** Stands in for the Mac's tool: notes what it was started with, and stays until someone ends it. */
function stayer(): { program: string; started: () => { pid: number; args: string }[] } {
  const note = path.join(tmp, `started-${fs.readdirSync(tmp).length}`);
  const program = `${note}.sh`;
  fs.writeFileSync(program, `#!/bin/sh\necho "$$ $*" >> '${note}'\nexec sleep 60\n`, { mode: 0o755 });
  const started = () =>
    (fs.existsSync(note) ? fs.readFileSync(note, "utf8") : "").split("\n").filter(Boolean).map((l) => ({ pid: Number(l.split(" ")[0]), args: l.slice(l.indexOf(" ") + 1) }));
  return { program, started };
}

test("the Mac stays awake while a chat is at work, and for a moment after", () => {
  assert.equal(isToHold(1, undefined, 0), true);
  assert.equal(isToHold(0, undefined, 0), false, "nothing was ever at work");
  assert.equal(isToHold(0, 1000, 1000 + LINGER_MS - 1), true, "it may only be between two steps");
  assert.equal(isToHold(0, 1000, 1000 + LINGER_MS), false);
});

test("holds one thing for all chats, tied to this process, and lets go once they are done", async () => {
  const { program, started } = stayer();
  const said: string[] = [];
  const awake = new Awake((text) => said.push(text), program);
  awake.follow(0, 0);
  assert.equal(awake.isHolding, false);
  awake.follow(2, 1000);
  assert.equal(awake.isHolding, true);
  awake.follow(3, 2000);
  await until(() => started().length > 0);
  assert.deepEqual(started().map((s) => s.args), [`-i -w ${process.pid}`], "one for all of them");
  const pid = started()[0]!.pid;
  awake.follow(0, 2000 + LINGER_MS - 1);
  assert.equal(awake.isHolding, true, "not yet");
  assert.ok(isAlive(pid));
  awake.follow(0, 2000 + LINGER_MS);
  assert.equal(awake.isHolding, false);
  await until(() => !isAlive(pid));
  assert.match(said[0]!, /^Keeping the Mac awake while 2 chats are at work\.$/);
  assert.match(said[1]!, /^No chat is at work any more, so the Mac may go to sleep again\.$/);
  assert.equal(said.length, 2);
});

test("lets go at once when asked to, and starts again for the next chat", async () => {
  const { program, started } = stayer();
  const said: string[] = [];
  const awake = new Awake((text) => said.push(text), program);
  awake.follow(1, 1000);
  await until(() => started().length === 1);
  awake.release("You turned that off");
  assert.equal(awake.isHolding, false);
  await until(() => !isAlive(started()[0]!.pid));
  awake.follow(0, 1500);
  assert.equal(awake.isHolding, false, "what was at work before doesn't count any more");
  awake.follow(1, 2000);
  await until(() => started().length === 2);
  awake.release();
  await until(() => !isAlive(started()[1]!.pid));
  assert.deepEqual(said, ["Keeping the Mac awake while a chat is at work.", "You turned that off, so the Mac may go to sleep again.", "Keeping the Mac awake while a chat is at work.", "No chat is at work any more, so the Mac may go to sleep again."]);
});

test("doesn't try again and again on a computer that hasn't got the tool", async () => {
  const said: string[] = [];
  const awake = new Awake((text) => said.push(text), path.join(tmp, "missing"));
  awake.follow(1, 1000);
  await until(() => !awake.isHolding);
  awake.follow(1, 2000);
  awake.follow(1, 3000);
  assert.equal(awake.isHolding, false);
  assert.equal(said.length, 2, said.join(" | "));
  assert.match(said[1]!, /^What kept the Mac awake has ended \(.*ENOENT.*\)\. Collie leaves it at that\.$/);
});
