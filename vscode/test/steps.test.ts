import assert from "node:assert/strict";
import { test } from "node:test";
import { graphOf, HEAD, PAST } from "../src/lineGraph.ts";
import { fixText, nextStage, readNotes, reviewText, stepOf, type Handoff } from "../src/steps.ts";
import { overlapsIn } from "../src/work.ts";

const done = { added: 1, removed: 0, files: 1 };
const handoff = (more: Partial<Handoff>): Handoff => ({ root: "/p", now: "build", since: 100, wantsReview: true, past: [], ...more });

test("a review follows once it is built, and the end once its notes are fixed", () => {
  const next = (h: Partial<Handoff>, since = 200) => nextStage(handoff(h), { bucket: "finished", since }, done);
  assert.equal(next({}), "review");
  assert.equal(nextStage(handoff({}), { bucket: "finished", since: 200 }, undefined), "done", "nothing was changed");
  assert.equal(next({}, 50), undefined, "it finished something else before");
  assert.equal(next({ wantsReview: false }), undefined);
  assert.equal(next({ now: "fix" }), "done");
  assert.equal(next({ now: "fix", notes: [{ text: "x" }] }), undefined, "the chat doesn't have the notes yet");
  assert.equal(nextStage(handoff({}), { bucket: "working", since: 200 }, done), undefined);
  const past = [{ what: "built" as const, at: 100 }];
  assert.deepEqual((["build", "review", "fix", "done"] as const).map((now) => stepOf(handoff({ now, past }))), [1, 2, 3, 4]);
  assert.deepEqual([stepOf(handoff({})), stepOf(handoff({ now: "done" }))], [1, undefined], "nothing was changed, so nobody reviewed it");
  assert.equal(stepOf(handoff({ now: "done", wantsReview: false })), undefined, "someone changed their mind");
  assert.equal(stepOf(undefined), undefined);
});

test("takes the notes that make sense, and passes them on", () => {
  assert.equal(readNotes(undefined), undefined);
  assert.equal(readNotes({ notes: "none" }), undefined);
  const notes = readNotes({ notes: [{ file: "a.ts", line: 3, text: " Off by one " }, { text: "No test" }, { text: "" }, null] })!;
  assert.deepEqual(notes, [{ file: "a.ts", line: 3, text: "Off by one" }, { text: "No test" }]);
  assert.match(fixText(notes), /has 2 notes:\n\n1\. a\.ts:3: Off by one\n2\. No test\n/);
  assert.match(reviewText(["Fix it", "And test it"], [{ file: "a.ts", done }]), /<task>\nFix it\n\nAnd test it\n<\/task>[^]*- a\.ts \(1 lines added, 0 removed\)/);
});

test("finds the files that several chats change at the same time", () => {
  const now = Date.parse("2026-12-24T12:00:00Z");
  const change = (file: string, hour = 11) => ({ file: `/p/${file}`, last: new Date(Date.UTC(2026, 11, 24, hour)).toISOString() });
  const chat = (name: string, ...changes: ReturnType<typeof change>[]) => ({ root: "/p", chat: name, changes });
  assert.deepEqual(overlapsIn([chat("a", change("x"), change("y"), change("z")), chat("b", change("y"), change("z")), chat("c", change("x", 2))], now), [{ root: "/p", chats: ["a", "b"], files: ["y", "z"] }]);
  assert.deepEqual(overlapsIn([chat("a", change("x")), { ...chat("b", change("x")), root: "/q" }], now), []);
});

test("draws a line for each chat, and one beside it for its review", () => {
  const chat = (more = {}) => ({ look: "working" as const, isAside: false, past: [], ...more });
  const graph = graphOf([chat(), chat({ past: [{ isAside: true }, { isAside: false }] }), chat()], [[0, 2]]);
  const columns = [...new Set(graph.dots.map((d) => d.x))];
  assert.equal(columns.length, 4);
  assert.deepEqual(graph.dots.map((d) => d.look), ["working", "working", "past", "past", "working"]);
  assert.deepEqual(graph.dots.map((d) => d.y), [13, HEAD + 13, 2 * HEAD + PAST / 2, 2 * HEAD + 1.5 * PAST, 2 * HEAD + 2 * PAST + 13]);
  assert.deepEqual(graph.bridges.map((b) => [b.x1, b.x2]), [[columns[0], columns[3]]]);
  assert.ok(graph.width >= columns[3]!);
  assert.ok(graphOf(Array.from({ length: 12 }, () => chat())).width < 100, "many lines get closer to each other");
});
