import assert from "node:assert/strict";
import { test } from "node:test";
import { activityOf, keyOf, parseAgents, waitingShort, waitingText, type Agent } from "../src/agents.ts";
import { canArchive, GAP_MS, isArchived, lastOf, shownBucket, step, type Move } from "../src/ledger.ts";

const T = 1_800_000_000_000;
const chat = (over: Partial<Agent> = {}): Agent => ({
  cwd: "/code/app", kind: "interactive", startedAt: T - 60_000, pid: 10, sessionId: "s1", name: "app-3f", status: "idle", ...over,
});
const bg = (over: Partial<Agent> = {}): Agent => ({
  cwd: "/code/app", kind: "background", startedAt: T - 60_000, id: "ab12", sessionId: "s2", state: "working", ...over,
});
/** Feeds readings three seconds apart and returns the last entry for the one agent in them. */
const follow = (...readings: Agent[]) => {
  let state = step(undefined, [], T);
  readings.forEach((a, i) => (state = step(state, [a], T + (i + 1) * 3000)));
  return state.entries[keyOf(readings.at(-1)!)]!;
};

test("reads the documented output and skips entries it can't place", () => {
  assert.equal(parseAgents(JSON.stringify([chat(), { kind: "interactive" }, null])).length, 1);
  assert.deepEqual(parseAgents("[]\n"), []);
  assert.throws(() => parseAgents('{"error":"x"}'));
  assert.throws(() => parseAgents("unknown option --json"));
});

test("activity follows status and state", () => {
  assert.equal(activityOf(chat({ status: "waiting", waitingFor: "permission prompt" })), "needs");
  assert.equal(activityOf(chat({ status: "busy" })), "working");
  assert.equal(activityOf(chat()), "resting");
  assert.equal(activityOf(bg({ state: "blocked" })), "needs");
  assert.equal(activityOf(bg({ state: "working", status: "waiting" })), "needs");
  assert.equal(activityOf(bg({ state: "done", status: "idle" })), "resting");
  assert.equal(activityOf(bg({ state: "failed" })), "failed");
  assert.equal(activityOf(bg({ state: "stopped" })), "stopped");
});

test("waiting reasons read as a sentence, also ones Collie doesn't know", () => {
  assert.equal(waitingText(chat({ waitingFor: "input needed" })), "has a question");
  assert.equal(waitingText(chat({ waitingFor: "new reason" })), "is waiting: new reason");
  assert.equal(waitingText(bg({ state: "blocked" })), "is waiting for you");
  assert.equal(waitingShort(chat({ waitingFor: "permission prompt" })), "permission");
  assert.equal(waitingShort(bg({ state: "blocked" })), "");
});

test("keys are safe as file names and prefer the id that lasts", () => {
  assert.equal(keyOf(bg()), "ab12");
  assert.equal(keyOf(chat()), "s1");
  assert.equal(keyOf(chat({ sessionId: "../../x" })), "______x");
});

test("the first look announces nothing", () => {
  const state = step(undefined, [chat({ status: "waiting" }), bg({ state: "failed" })], T);
  assert.equal(state.entries.s1!.bucket, "needs");
  assert.equal(state.entries.s1!.event, undefined);
  assert.equal(state.entries.s1!.since, undefined);
  assert.equal(state.entries.ab12!.bucket, "quiet");
});

test("busy, then idle, is finished", () => {
  const e = follow(chat({ status: "busy" }), chat());
  assert.equal(e.bucket, "finished");
  assert.deepEqual(e.event, { kind: "finished", at: T + 6000 });
});

test("a chat that was only opened has finished nothing", () => {
  const e = follow(chat({ startedAt: T + 1000 }));
  assert.equal(e.bucket, "quiet");
  assert.equal(e.event, undefined);
});

test("asking for something is news once, however long it takes", () => {
  const e = follow(chat({ status: "busy" }), chat({ status: "waiting" }), chat({ status: "waiting" }));
  assert.deepEqual(e.event, { kind: "needs", at: T + 6000 });
  assert.equal(e.since, T + 6000);
});

test("a second turn is news again", () => {
  const e = follow(chat({ status: "busy" }), chat(), chat({ status: "busy" }), chat());
  assert.equal(e.event!.at, T + 12_000);
});

test("a failure is marked as one, and stays put", () => {
  const e = follow(bg(), bg({ state: "failed" }), bg({ state: "failed" }));
  assert.equal(e.bucket, "finished");
  assert.equal(e.failed, true);
  assert.deepEqual(e.event, { kind: "failed", at: T + 6000 });
});

test("a failed agent that is picked up again and finishes is no longer failed", () => {
  const e = follow(bg(), bg({ state: "failed" }), bg(), bg({ state: "done" }));
  assert.equal(e.failed, undefined);
  assert.equal(e.event!.kind, "finished");
});

test("stopping an agent is the person's own doing, not news", () => {
  const e = follow(bg(), bg({ state: "stopped" }));
  assert.equal(e.bucket, "quiet");
  assert.equal(e.event, undefined);
});

test("a background agent that starts and ends between two readings is still news", () => {
  const e = follow(bg({ state: "done", startedAt: T + 1000 }));
  assert.equal(e.event!.kind, "finished");
});

test("after a long gap, what changed is marked but not announced", () => {
  const before = step(step(undefined, [], T), [chat({ status: "busy" })], T + 3000);
  const e = step(before, [chat()], T + 3000 + GAP_MS).entries.s1!;
  assert.equal(e.bucket, "finished");
  assert.equal(e.event, undefined);
});

test("old finished background sessions drop out, open ones stay", () => {
  const old = { startedAt: T - 72 * 3_600_000 };
  const state = step(undefined, [bg({ ...old, state: "done" }), chat(old)], T);
  assert.deepEqual(Object.keys(state.entries), ["s1"]);
});

test("looking at finished work makes it quiet until it finishes again", () => {
  const e = follow(chat({ status: "busy" }), chat());
  assert.equal(shownBucket(e, undefined), "finished");
  assert.equal(shownBucket(e, T), "finished");
  assert.equal(shownBucket(e, T + 7000), "quiet");
  assert.equal(shownBucket(follow(chat({ status: "waiting" })), T + 99_000), "needs");
});

test("a chat is in the archive until something happens in it again", () => {
  const [day, oldest] = [24 * 3_600_000, T - 14 * 24 * 3_600_000];
  const [recent, old] = [T - day, oldest - day];
  const isIn = (at: number, move?: Move, from = oldest) => isArchived(lastOf(at, move), move, from);
  assert.deepEqual([isIn(recent), isIn(old)], [false, true]);
  assert.equal(isIn(recent, { into: true, at: T }), true);
  assert.equal(isIn(T + 1000, { into: true, at: T }), false);
  assert.equal(isIn(old, { into: false, at: T }), false, "someone took it out");
  assert.equal(isIn(old, { into: false, at: T }, T + day), true, "and left it there");
  assert.equal(isIn(old, undefined, 0), false, "chats don't go there by themselves");
});

test("only a chat that rests can go to the archive", () => {
  const states = [chat(), chat({ status: "busy" }), chat({ status: "waiting" })];
  assert.deepEqual(states.map((s) => canArchive(follow(s))), [true, false, false]);
  assert.equal(canArchive(follow(chat({ status: "busy" }), chat())), true);
});
