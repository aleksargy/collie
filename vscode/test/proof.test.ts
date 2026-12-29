import assert from "node:assert/strict";
import { test } from "node:test";
import { hasTests, isCode, proofsOf, summed, type Known } from "../src/proof.ts";
import type { Ran } from "../src/ran.ts";
import type { Handoff } from "../src/steps.ts";

const MIN = 60_000;
const ran = (kind: Ran["kind"], at: number, isOk?: "failed" | "unclear"): Ran => ({ kind, command: `run ${kind}`, at: at * MIN, isOk: isOk === "unclear" ? undefined : isOk !== "failed", output: "33 passed" });
const say = (more: Partial<Known>) => proofsOf({ changedAt: 100 * MIN, ran: [], hasTests: true, handoff: undefined, asked: undefined, ...more }).map((p) => `${p.sign}: ${p.text}`);

test("says which checks ran after the last change, and how they went", () => {
  assert.deepEqual(say({ ran: [ran("tests", 101)] }), ["yes: Tests ran after the last change, and passed"]);
  assert.deepEqual(say({ ran: [ran("lint", 103), ran("types", 102), ran("tests", 101)] }), ["yes: Tests, type check and lint ran after the last change, and passed"]);
  assert.deepEqual(say({ ran: [ran("tests", 101, "failed"), ran("tests", 104)] }), ["yes: Tests ran after the last change, and passed"], "the last run counts");
  assert.deepEqual(say({ ran: [ran("tests", 101), ran("lint", 104, "failed")] }), ["no: Lint ran after the last change, and failed", "yes: Tests ran after the last change, and passed"]);
  assert.deepEqual(say({ ran: [ran("tests", 101, "unclear")] }), ["open: Tests ran after the last change, but nobody can tell from here how that went"]);
  assert.deepEqual(say({ ran: [ran("tests", 94)] }), ["gap: No test ran after the last change. The last run was 6 minutes before it"]);
  assert.deepEqual(say({ ran: [ran("tests", 40), ran("types", 101)] }), ["yes: Type check ran after the last change, and passed", "gap: No test ran after the last change. The last run was 1 hour before it"]);
  assert.deepEqual(say({ ran: [ran("checks", 101)] }), ["yes: Checks ran after the last change, and passed"]);
  assert.deepEqual(say({}), ["gap: No test ran in this chat"]);
  assert.deepEqual(say({ hasTests: false }), []);
  assert.deepEqual(say({ changedAt: undefined }), [], "only texts changed");
  assert.deepEqual(say({ ran: undefined }), [], "nobody knows what it ran");
});

test("says whether a fresh chat reviewed it, and what came of that", () => {
  const review = (more: Partial<Handoff>, notes = 2, changedAt = 100 * MIN) => say({ hasTests: false, changedAt, handoff: { root: "/p", now: "done", since: 0, wantsReview: true, past: [{ what: "reviewed", at: 99 * MIN, notes }, { what: "fixed", at: 101 * MIN, notes }], ...more } });
  assert.deepEqual(review({}), ["yes: A fresh chat reviewed it, and Claude went through both notes"]);
  assert.deepEqual(review({}, 0, 90 * MIN), ["yes: A fresh chat reviewed it and has no notes"]);
  assert.deepEqual(review({}, 2, 120 * MIN), ["gap: It changed again after a fresh chat had reviewed it"]);
  assert.deepEqual(review({ now: "fix", notes: [{ text: "a" }, { text: "b" }] }), ["gap: A fresh chat reviewed it, and Claude hasn't seen its 2 notes yet"]);
  assert.deepEqual(review({ now: "review" }), []);
});

test("says whether all is there that the person asked for", () => {
  const asked = (...there: boolean[]) => say({ hasTests: false, asked: there.map((isThere, i) => ({ what: `thing ${i + 1}`, isThere })) });
  assert.deepEqual(asked(true), ["yes: What you asked for is there"]);
  assert.deepEqual(asked(true, true), ["yes: Both things that you asked for are there"]);
  assert.deepEqual(asked(true, true, true), ["yes: All three things that you asked for are there"]);
  assert.deepEqual(asked(true, true, false), ["gap: You asked for three things, and two are there. Missing: thing 3"]);
  assert.deepEqual(asked(false, false), ["gap: You asked for two things, and none is there. Missing: thing 1; thing 2"]);
  assert.deepEqual(asked(false), ["gap: What you asked for isn't there: thing 1"]);
  assert.deepEqual(asked(), []);
  assert.deepEqual(say({ hasTests: false, asked: "checking" }), ["open: A fresh chat is comparing it with what you asked for"]);
});

test("knows projects with tests, and files that can break one", () => {
  assert.ok(hasTests(["src", "tests"], undefined));
  assert.ok(hasTests([], '{"scripts":{"test":"vitest"}}'));
  assert.ok(!hasTests(["src"], '{"scripts":{"test":"echo \\"Error: no test specified\\" && exit 1"}}'));
  assert.ok(!hasTests(["src"], "{broken"));
  assert.deepEqual(["a.ts", "docs/a.md", "LICENSE", "package.json", "cart.patch"].filter(isCode), ["a.ts", "package.json"]);
  const [ofClaude, copy] = [["/p/shop/.claude/plans/cart/try.sh", "/p/shop/.claude/worktrees/cart/.claude/try.sh"], ["/p/shop/.claude/worktrees/cart/src/a.ts"]];
  assert.deepEqual([...ofClaude, ...copy].filter(isCode), copy, "a worktree is a copy of the project");
});

test("sums it up in one line when all is well", () => {
  const all = proofsOf({ changedAt: 0, ran: [ran("tests", 1)], hasTests: true, handoff: undefined, asked: [{ what: "a", isThere: true }] });
  const [line, ...rest] = summed(all);
  assert.deepEqual([line!.text, rest], ["Tests and all that you asked for", []]);
  assert.match(line!.more!, /^Tests ran after the last change, and passed\n\$ run tests\n33 passed\n\nWhat you asked for is there\n✓ a$/);
  assert.equal(summed([...all, { sign: "gap", text: "x" }]).length, 3);
});
