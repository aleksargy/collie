import assert from "node:assert/strict";
import { test } from "node:test";
import { lessonsPageOf, type LessonFacts, type RuleNow } from "../src/lessonLines.ts";
import type { Lesson, Made, Message } from "../src/repeated.ts";

const DAY = 24 * 60 * 60_000;
const now = new Date(2026, 11, 20, 12).getTime();
const time = (daysAgo: number, root = "/p/shop"): Message => ({ root, session: `s${daysAgo}`, at: now - daysAgo * DAY, text: "too long" });
const lesson = (more: Partial<Lesson> = {}): Lesson => ({ said: "too long", rule: "Be brief.", becomes: "Claude is brief.", fits: "check", times: [time(9), time(3, "/p/portal")], at: now, ...more });
const made = (more: Partial<Made> = {}): Made => ({ how: "rule", at: now - 15 * DAY, isShared: true, chats: { "/p/shop": "a" }, again: [], stops: [], ...more });
const there: RuleNow = { writing: [], missing: [] };
const page = (lessons: [string, Lesson][], more: Partial<LessonFacts> = {}) =>
  lessonsPageOf({ lessons, read: { at: now, count: 214 }, isReading: false, isOn: true, nameOf: (root) => root.slice(3), ruleNow: () => there, now, ...more });

test("what the person says most comes first, with when they said it", () => {
  const { lead, about, said } = page([["a", lesson({ fits: "rule" })], ["b", lesson({ times: [time(9), time(4), time(3)] })]]);
  assert.equal(lead, "You have said these more than once.");
  assert.equal(about, "From 214 messages of yours in the last 30 days, read today. Claude reads them once a week.");
  assert.deepEqual(said.map((s) => [s.id, s.often, s.where, s.ways[0]]), [["b", "3 times", "shop", "check"], ["a", "twice", "shop and portal", "rule"]]);
  assert.deepEqual(said[1]!.times.map((t) => [t.about, t.session]), [["portal · 17 Dec", "s3"], ["shop · 11 Dec", "s9"]]);
});

test("says how it goes when there is nothing yet", () => {
  assert.equal(page([], { read: undefined }).lead, "What you keep saying to Claude turns up here.");
  assert.match(page([], { read: undefined, isOn: false }).about, /only does so when you ask/);
  assert.equal(page([]).lead, "You haven't had to say anything twice.");
  assert.match(page([], { isReading: true }).about, /^Claude is reading/);
  assert.match(page([], { read: { at: now - DAY, count: 1 } }).about, /^From 1 message .* read yesterday\./);
});

const held = (l: Lesson, more: Partial<LessonFacts> = {}) => {
  const [{ look, about, help, isGone }] = page([["a", l]], more).held as [ReturnType<typeof page>["held"][0]];
  return [look, about, help ?? isGone];
};

test("a rule holds as long as nobody has to say it again", () => {
  assert.deepEqual(held(lesson({ made: made() })), ["holds", "A rule for 2 weeks. You haven't had to say it again.", undefined]);
  assert.deepEqual(held(lesson({ made: made({ again: [time(1), time(2)] }) })), ["broken", "A rule for 2 weeks, and you had to say it again twice. Words alone don't hold it.", "check"]);
  assert.deepEqual(held(lesson({ made: made({ how: "check", at: now - DAY, stops: [now, now] }) })), ["holds", "A check since yesterday. It stopped Claude twice.", undefined]);
  assert.deepEqual(held(lesson({ made: made({ how: "check", at: now - 10 * DAY, again: [time(1)] }) })), ["broken", "A check for 10 days, and you had to say it again once. The check misses something.", "fix"]);
});

test("nobody can say whether a rule holds that is new, is still being written, or is gone", () => {
  assert.deepEqual(held(lesson({ made: made({ at: now }) }), { read: { at: now - DAY, count: 9 } }), ["waits", "A rule since today. Whether it holds shows after Claude has read your messages again.", undefined]);
  assert.deepEqual(held(lesson({ made: made() }), { ruleNow: () => ({ writing: ["/p/shop"], missing: [] }) }), ["waits", "Claude is writing it down in shop.", undefined]);
  assert.deepEqual(held(lesson({ made: made() }), { ruleNow: () => ({ writing: [], missing: ["/p/shop"] }) }), ["waits", "It isn't in the rules of shop with these words.", true]);
});

test("a rule of the project that has to be said all the same doesn't hold either", () => {
  const { lead, held: rules } = page([["a", lesson({ there: { root: "/p/shop", file: "CLAUDE.md", line: "Keep it short." } })], ["b", lesson({ noAt: now })]]);
  assert.deepEqual(rules.map((r) => [r.rule, r.look, r.help]), [["Keep it short.", "broken", "check"]]);
  assert.equal(lead, "There is nothing new that you keep saying.");
});
