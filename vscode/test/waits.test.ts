import assert from "node:assert/strict";
import { test } from "node:test";
import { reasonLines, today, dayLines } from "../src/waitLines.ts";
import { barsOf, dayOf, hoursOf, lasting, leadOf, reasonsOf, type Stretch } from "../src/waits.ts";

const MIN = 60_000;
const HOUR = 60 * MIN;
/** The hours of a day, for example 9.5 for half past nine. */
const at = (hour: number) => new Date(2026, 11, 22).getTime() + hour * HOUR;
const s = (what: Stretch["what"], from: number, to: number, more: Partial<Stretch> = {}): Stretch => ({ what, from: at(from), to: at(to), ...(what === "away" ? {} : { session: "a", root: "/p/shop" }), ...more });
const npm = { verb: "Run", object: "npm test", rules: ["Bash(npm test *)"], isYes: true };

test("a day begins when the person is back from the night, and nobody waits for them while they are away", () => {
  const day = dayOf([s("work", -2, -1), s("look", -1, 9.25), s("away", -1, 9), s("work", 9.25, 10), s("allow", 10, 10.5), s("away", 12, 14.5), s("look", 11.5, 15)], at(15))!;
  assert.deepEqual([day.from, day.to], [at(9), at(15)]);
  assert.equal(day.worked, 0.75 * HOUR);
  assert.equal(day.waited, (0.25 + 0.5 + 0.5 + 0.5) * HOUR);
  assert.deepEqual(day.chats.get("a")!.map((x) => x.what), ["look", "work", "allow", "look", "look"]);
  assert.equal(dayOf([s("work", 9, 9.1)], at(9.2)), undefined, "too little to say anything");
  assert.equal(dayOf([], at(9)), undefined);
});

test("says it in one sentence", () => {
  assert.match(leadOf({ worked: 200, waited: 265 }), /longer than they worked/);
  assert.match(leadOf({ worked: 200, waited: 100 }), /worked longer than/);
  assert.match(leadOf({ worked: 200, waited: 190 }), /about as long/);
  assert.match(leadOf({ worked: 200, waited: 10 }), /hardly/);
  assert.deepEqual([20_000, 48 * MIN, 60 * MIN, 200 * MIN].map(lasting), ["under a minute", "48 min", "1 h", "3 h 20 min"]);
  const lines = dayLines(today([s("work", 9.2, 12), s("look", 12, 13)], at(13) + 30_000)!);
  assert.deepEqual([lines.since, lines.worked, lines.waited], ["9:12", "2 h 48 min", "1 h"]);
});

test("draws a bar for each chat, without parts that nobody could see", () => {
  const day = dayOf([s("work", 8, 9), s("allow", 9, 9.01), s("work", 9.01, 10), s("look", 10, 13), s("work", 17, 18, { session: "b" })], at(18))!;
  assert.deepEqual(barsOf(day, "a"), [{ isWait: false, left: 0, width: 20 }, { isWait: true, left: 20, width: 30 }]);
  assert.deepEqual(barsOf(day, "b"), [{ isWait: false, left: 90, width: 10 }]);
  assert.deepEqual(barsOf(day, "c"), []);
  assert.deepEqual(hoursOf(day).map((h) => h.hour), [9, 12, 15]);
  assert.deepEqual(hoursOf({ from: at(9.2), to: at(10.1) }), [{ hour: 10, at: 88.9 }]);
});

test("adds up what they waited for, and offers what would help", () => {
  const all = [s("allow", 9, 9.2, npm), s("allow", 10, 10.2, npm), s("allow", 11, 11.4, npm), s("allow", 12, 12.1, { verb: "Run", object: "git push", rules: ["Bash(git push *)"], isYes: true }), s("allow", 13, 13.1, { verb: "Run", object: "git push", rules: ["Bash(git push *)"], isYes: false }), s("look", 14, 16), s("work", 16, 17)];
  const lines = reasonLines(all, at(17), () => false, false);
  assert.deepEqual(lines.map(({ text, object, about, help }) => [text, object, about, help]), [
    ["For you to look at finished work", undefined, "Once, 2 h in all.", "remind"],
    ["To run", "npm test", "shop · 3 times, 48 min in all. You said yes every time.", "allow"],
    ["To run", "git push", "shop · Twice, 12 min in all. You said no once.", undefined],
  ]);
  assert.equal(reasonLines(all, at(17), (_, rules) => rules[0] === "Bash(npm test *)", true).length, 2, "nobody asks that any more");
});

test("never offers to allow for good what can't be undone", () => {
  const offered = (...rules: string[]) => reasonsOf([1, 2, 3].map((n) => s("allow", n, n + 0.5, { verb: "Run", object: "x", rules, isYes: true })), at(9))[0]!.rules;
  for (const rule of ["Bash(git push *)", "Bash(rm *)", "Bash(sudo apt *)", "Bash(gh pr merge *)", "Bash(python3 *)", "Bash(*)", "Bash", "Bash(curl *)"]) assert.equal(offered(rule), undefined, rule);
  assert.equal(offered("Bash(npm test *)", "Bash(git push *)"), undefined);
  assert.deepEqual(offered("Bash(git status *)"), ["Bash(git status *)"]);
});

test("puts commands together that one rule would allow, and all changes of files", () => {
  const rules = ["Bash(npm run *)"];
  const [run, files] = reasonsOf([s("allow", 1, 2, { verb: "Run", object: "npm run a", rules }), s("allow", 3, 4, { verb: "Run", object: "npm run b", rules }), s("allow", 5, 5.1, { verb: "Change", object: "a.ts" }), s("allow", 6, 6.1, { verb: "Write", object: "b.ts" })], at(9));
  assert.deepEqual([run!.object, run!.n], ["npm run …", 2]);
  assert.deepEqual([files!.object, files!.n], [undefined, 2]);
});

test("lists the questions with what the person said last", () => {
  const ask = (hour: number, object: string, answer?: string) => s("answer", hour, hour + 0.2, { verb: "Asks", object, ...(answer ? { answer } : {}) });
  const [line] = reasonLines([ask(1, "Which language?", "Python"), ask(2, "Which colour?"), ask(3, "which language?", "JavaScript")], at(9), () => false, false);
  assert.deepEqual(line!.questions!.map((q) => [q.question, q.about, Boolean(q.task)]), [["which language?", "shop · asked twice. You said “JavaScript”.", true], ["Which colour?", "shop · asked once", false]]);
});

test("a wait that went on after VS Code was closed counts once", () => {
  assert.equal(reasonsOf([s("look", 1, 2), s("look", 3, 4, { isRest: true })], at(9))[0]!.n, 1);
});
