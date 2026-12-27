import assert from "node:assert/strict";
import { test } from "node:test";
import { activityOf, keyOf, parseAgents, waitingShort, waitingText, type Agent } from "../src/agents.ts";
import { canArchive, GAP_MS, isArchived, isOpened, lastOf, shownBucket, step, toLookUp, type Move, type State } from "../src/ledger.ts";
import type { Ending, Outcome } from "../src/transcripts.ts";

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
  assert.equal(parseAgents(`[warn] an old setting\n${JSON.stringify([chat()], null, 2)}`).length, 1);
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
  const looked = (at: number, isDone = false) => ({ at, isDone });
  assert.equal(shownBucket(e, looked(T)), "finished");
  assert.equal(shownBucket(e, looked(T + 7000)), "quiet");
  assert.equal(shownBucket(follow(chat({ status: "waiting" })), looked(T + 99_000)), "needs");

  // It stays in the Inbox for a day, unless the person is done with it before.
  const [seen, day] = [looked(T + 7000), 24 * 3_600_000];
  assert.deepEqual([T, T + 7000 + day - 1, T + 7000 + day].map((now) => isOpened(e, seen, now)), [true, true, false]);
  assert.deepEqual([undefined, looked(T), looked(T + 7000, true)].map((s) => isOpened(e, s, T + 8000)), [false, false, false]);
  assert.equal(isOpened(follow(chat({ status: "waiting" })), looked(T + 99_000), T + 99_000), false);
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

/** Three seconds later: these agents, and how the last turns of those ended that Collie looks up. */
const next = (state: State, agents: Agent[], outcome?: Outcome, at = state.polledAt, openedAt = 0) => {
  const endings = toLookUp(state, agents).flatMap((a): [string, Ending][] => (outcome ? [[keyOf(a), { outcome, at }]] : []));
  return step(state, agents, state.polledAt + 3000, new Map(endings), openedAt);
};
const inPane = (over: Partial<Agent> = {}) => chat({ entrypoint: "claude-vscode", statusAt: T, ...over });
const busy = step(step(undefined, [], T - 3000), [inPane({ status: "busy" })], T);

test("the next question is news, also if it looks like the last one", () => {
  const asks = (statusAt: number, waitingFor = "permission prompt") => inPane({ status: "waiting", waitingFor, statusAt });
  const first = next(busy, [asks(T + 1)]);
  assert.equal(next(first, [asks(T + 1)]).entries.s1!.event!.at, T + 3000, "it still waits for the same thing");
  assert.equal(next(first, [asks(T + 5000)]).entries.s1!.event!.at, T + 6000, "someone answered, and it asks again");
  assert.equal(next(first, [asks(T + 1, "input needed")]).entries.s1!.since, T + 6000);
});

test("a chat that ended with an error failed, and one that someone stopped is no news", () => {
  const { s1: failed } = next(busy, [inPane()], "failed").entries;
  assert.deepEqual([failed!.bucket, failed!.failed, failed!.event!.kind], ["finished", true, "failed"]);
  const { s1: stopped } = next(busy, [inPane()], "stopped").entries;
  assert.deepEqual([stopped!.bucket, stopped!.event], ["quiet", undefined]);
  assert.equal(next(busy, [inPane()]).entries.s1!.event!.kind, "finished", "also if Collie can't tell how it ended");
});

test("a turn that began and ended between two readings is news", () => {
  const resting = next(busy, [inPane({ statusAt: T + 1000 })], "done");
  const [again, later] = [[inPane({ statusAt: T + 5000 })], T + 4900];
  assert.equal(next(resting, again, "done", later).entries.s1!.event!.at, T + 6000);
  assert.equal(next(resting, again, "failed", later).entries.s1!.failed, true);
  // A command like /model, or another program that opened the chat.
  assert.equal(next(resting, again, "done", T + 900).entries.s1!.event!.at, T + 3000);
  assert.equal(next(resting, again, "open", later).entries.s1!.event!.at, T + 3000);
  assert.equal(next(resting, again, "done", T + 2000).entries.s1!.event!.at, T + 3000, "that turn was news already");
});

test("of two programs that have the same chat, the one that has something to say counts", () => {
  const terminal = (over: Partial<Agent> = {}) => chat({ pid: 20, entrypoint: "cli", ...over });
  const pidOf = (...agents: Agent[]) => {
    const pids = [agents, agents.toReversed()].map((a) => next(busy, a).entries.s1!.agent.pid);
    assert.equal(pids[0], pids[1]);
    return pids[0];
  };
  assert.equal(pidOf(inPane({ status: "busy" }), terminal()), 10);
  assert.equal(pidOf(inPane(), terminal({ status: "busy" })), 20);
  assert.equal(pidOf(inPane({ status: "busy" }), terminal({ status: "waiting" })), 20);
  assert.equal(pidOf(inPane(), terminal()), 10, "a click can show that one");
});

test("a chat that was at work when its program ended was interrupted, and needs someone", () => {
  let state = next(busy, [], "open", T - 1000);
  assert.deepEqual([state.entries.s1!.bucket, state.entries.s1!.agent.pid], ["working", undefined], "it can come right back");
  const soon = state;
  for (let i = 0; i < 5; i++) state = next(state, [], "open", T - 1000);
  const { s1: gone } = state.entries;
  assert.deepEqual([gone!.bucket, waitingText(gone!.agent), gone!.since, gone!.event!.kind], ["needs", "was interrupted", T - 1000, "needs"]);
  assert.deepEqual(next(state, [], "open").entries.s1, gone, "it stays like that");

  const opened = inPane({ pid: 30 });
  for (const before of [soon, state]) {
    assert.deepEqual([next(before, [opened], "open").entries.s1!.bucket, next(before, [opened], "open").entries.s1!.event], ["quiet", undefined]);
    assert.equal(next(before, [{ ...opened, status: "busy" }]).entries.s1!.bucket, "working");
  }
  assert.equal(next(soon, [opened], "done").entries.s1!.event!.kind, "finished", "it went on by itself");
});

test("a question that nobody could answer any more counts as interrupted, whatever Claude Code made of it", () => {
  for (const outcome of ["done", "stopped", "open"] as const) {
    let state = step(busy, [inPane({ status: "waiting" })], T + 3000);
    for (let i = 0; i < 6; i++) state = next(state, [], outcome, T + 4000);
    assert.equal(waitingText(state.entries.s1!.agent), "was interrupted");
    assert.equal(next(state, [inPane({ pid: 30 })], outcome, T + 4000).entries.s1!.bucket, "quiet", "someone looks at it");
  }
});

test("a chat that is gone is forgotten if it had come to an end, or was in a terminal", () => {
  const long = (state: State, outcome?: Outcome) => {
    for (let i = 0; i < 6; i++) state = next(state, [], outcome);
    return state.entries.s1;
  };
  for (const outcome of ["done", "stopped", "failed", undefined] as const) assert.equal(long(busy, outcome), undefined);
  assert.equal(long(step(undefined, [chat({ status: "busy", entrypoint: "cli" })], T), "open"), undefined);
  assert.equal(long(step(undefined, [inPane()], T), "open"), undefined, "it rested");
});

test("what stopped together with VS Code is on the list, but no news", () => {
  let state = busy;
  // It can take the programs a few seconds to end.
  for (let i = 0; i < 6; i++) state = next(state, [], "open", T, T - 5000);
  assert.deepEqual([state.entries.s1!.bucket, state.entries.s1!.event], ["needs", undefined]);
  const days = (n: number) => step(state, [], T + n * 24 * 3_600_000).entries.s1;
  assert.deepEqual([days(1)?.bucket, days(3)], ["needs", undefined]);
});

test("as long as nobody can tell how a chat ended, it stays as it was", () => {
  const container = { id: "c1", user: "dev", folder: "/code/app", mount: "/workspace" };
  const busy = chat({ status: "busy", entrypoint: "claude-vscode", container });
  let state = step(undefined, [busy], T);
  const ending = (outcome: Outcome, at = T): [string, Ending][] => [[keyOf(busy), { outcome, at }]];
  for (let s = 3; s < 60; s += 3) state = step(state, [], T + s * 1000, new Map(ending("unknown")));
  assert.equal(state.entries[keyOf(busy)]!.bucket, "working");
  assert.deepEqual(toLookUp(state, []).map(keyOf), [keyOf(busy)]);
  const back = step(state, [busy], T + 60_000);
  assert.deepEqual([back.entries[keyOf(busy)]!.bucket, back.entries[keyOf(busy)]!.event], ["working", undefined]);
  const finished = step(state, [{ ...busy, status: "idle" }], T + 60_000, new Map(ending("done", T + 50_000)));
  assert.equal(finished.entries[keyOf(busy)]!.event?.kind, "finished");
  assert.equal(step(state, [], T + 60_000, new Map(ending("open"))).entries[keyOf(busy)]!.bucket, "needs");
});

test("what an older Collie wrote down doesn't say which program runs a chat, and it counts as VS Code's", () => {
  const busy = chat({ status: "busy" });
  let state = step(undefined, [busy], T);
  for (let s = 3; s < 30; s += 3) state = step(state, [], T + s * 1000, new Map([[keyOf(busy), { outcome: "open", at: T }]]));
  assert.equal(state.entries[keyOf(busy)]!.bucket, "needs");
});

test("a chat that waits for a command isn't done until Claude has heard of its end", () => {
  const tasks = [{ id: "b1", says: "Run the evals", at: T }];
  const waits = inPane({ tasks, statusAt: T + 1000 });
  assert.equal(activityOf(waits), "working");
  assert.equal(activityOf({ ...waits, status: "waiting" }), "needs", "what needs the person comes first");
  let state = next(busy, [waits], "done");
  assert.deepEqual([state.entries.s1!.bucket, state.entries.s1!.event, state.entries.s1!.since], ["working", undefined, busy.entries.s1!.since]);
  state = next(state, [inPane({ status: "busy", statusAt: T + 9000 })]);
  assert.equal(state.entries.s1!.event, undefined);
  state = next(state, [inPane({ statusAt: T + 12_000 })], "done");
  assert.deepEqual([state.entries.s1!.bucket, state.entries.s1!.event!.kind], ["finished", "finished"], "only once, at the end");

  let gone = next(busy, [waits], "done");
  for (let i = 0; i < 6; i++) gone = next(gone, [], "done");
  assert.deepEqual([gone.entries.s1!.bucket, waitingText(gone.entries.s1!.agent), gone.entries.s1!.agent.tasks], ["needs", "was interrupted", undefined], "the command ended with the program");
});
