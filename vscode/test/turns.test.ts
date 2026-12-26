import assert from "node:assert/strict";
import { test } from "node:test";
import { together, Turns } from "../src/turns.ts";

const pause = (ms = 1) => new Promise((done) => setTimeout(done, ms));
/** A busy computer can take longer than any fixed pause. */
async function until(isTrue: () => boolean): Promise<void> {
  for (let i = 0; i < 5000 && !isTrue(); i++) await pause();
}

/** A window that takes a few steps to change the project, and a list of what happened in it. */
function setting({ refuses = "", breaks = "" } = {}) {
  const log: string[] = [];
  const window = { here: "a" };
  const turns: Turns = new Turns({
    show: async (root, isWanted, act) => {
      if (root === breaks) throw new Error("no such folder");
      if (root === refuses) return false;
      if (window.here !== root) {
        await pause(5);
        window.here = root;
        log.push(`folder ${root}`);
      }
      await pause(5);
      if (!isWanted()) return true;
      await act();
      await pause(5);
      return true;
    },
    failed: (root, e) => log.push(`${root}: ${(e as Error).message}`),
    onChange: () => {},
  });
  const want = (root: string, what = "last chat") => turns.want(root, async () => void log.push(`${root}: ${what}`));
  return { log, window, turns, want };
}

test("of several clicks, the last one counts", async () => {
  const { log, window, turns, want } = setting();
  const clicks = [want("b"), want("c"), want("d")];
  assert.equal(turns.going, "d");
  assert.deepEqual(await Promise.all(clicks), [false, false, true]);
  assert.equal(window.here, "d");
  assert.deepEqual(log.filter((l) => l.includes("chat")), ["d: last chat"]);
  assert.equal(turns.going, undefined);
  assert.equal(turns.isBusy, false);
});

test("back to the project that is still on show", async () => {
  const { log, window, want } = setting();
  const first = want("b");
  await until(() => window.here === "b"); // but its chat isn't there yet
  const second = want("a");
  assert.deepEqual(await Promise.all([first, second]), [false, true]);
  assert.equal(window.here, "a");
  assert.deepEqual(log, ["folder b", "folder a", "a: last chat"]);
});

test("a new chat right after a click on its project takes the place of the last chat", async () => {
  const { log, window, want } = setting();
  const click = want("b");
  await until(() => window.here === "b");
  assert.deepEqual(await Promise.all([click, want("b", "new chat")]), [false, true]);
  assert.deepEqual(log, ["folder b", "b: new chat"]);
});

test("a new chat when the last one is on show already comes after it", async () => {
  const { log, want } = setting();
  const click = want("b");
  await until(() => log.length === 2);
  assert.deepEqual(log, ["folder b", "b: last chat"]);
  await Promise.all([click, want("b", "new chat")]);
  assert.deepEqual(log, ["folder b", "b: last chat", "b: new chat"]);
});

test("a project that can't be shown doesn't hold up the next one", async () => {
  const { log, window, turns, want } = setting({ refuses: "no", breaks: "gone" });
  assert.equal(await want("no"), false);
  assert.equal(await want("gone"), false);
  assert.deepEqual(log, ["gone: no such folder"]);
  assert.equal(turns.going, undefined);
  assert.equal(await want("b"), true);
  assert.equal(window.here, "b");
});

test("what Collie does by itself waits, and stops when someone clicks", async () => {
  const { log, turns, want } = setting();
  const click = want("b");
  const own = turns.between(async (isWanted) => {
    log.push("look");
    await pause(10);
    log.push(isWanted() ? "goes on" : "stops");
  });
  await click;
  await until(() => log.includes("look"));
  const next = want("c");
  await Promise.all([own, next]);
  assert.deepEqual(log, ["folder b", "b: last chat", "look", "stops", "folder c", "c: last chat"]);
});

test("what Collie does by itself isn't done when a click does it anyway", async () => {
  const { log, turns, want } = setting();
  await turns.between(async () => void log.push("first"));
  const [, , skipped] = [want("b"), pause(), turns.between(async () => void log.push("own"))];
  await want("c");
  await skipped;
  assert.deepEqual(log.at(-1), "own"); // nothing was wanted any more by then
  await assert.rejects(turns.between(() => Promise.reject(new Error("broken"))), /broken/);
  await want("d");
  assert.equal(turns.isBusy, false);
});

test("whatever goes wrong around it, the next click works", async () => {
  const problems: string[] = [];
  let isBroken = true;
  const turns = new Turns({
    show: async () => true,
    failed: (_, e) => problems.push((e as Error).message),
    onChange: () => {
      if (isBroken) throw new Error("can't draw");
    },
  });
  assert.equal(await turns.want("a", async () => {}), true);
  isBroken = false;
  assert.equal(await turns.want("b", async () => {}), true);
  assert.equal(turns.isBusy, false);
  assert.deepEqual([...new Set(problems)], ["can't draw"]);
});

test("when one of several things fails, the others are still done first", async () => {
  let isDone = false;
  const long = pause(10).then(() => (isDone = true));
  await assert.rejects(together(long, undefined, Promise.reject(new Error("no answer"))), /no answer/);
  assert.equal(isDone, true);
});
