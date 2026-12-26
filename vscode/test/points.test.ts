import assert from "node:assert/strict";
import { test } from "node:test";
import { checkText, firstSentence, missingText, readChecked } from "../src/check.ts";
import { afterWork, idOf, openOf, placeOf, sayPoint, settleText, sourceOf, type Point } from "../src/points.ts";

const point = (more: Partial<Point>): Point => ({ kind: "left", root: "/p", session: "s", title: "Checkout", text: "Refunds aren't handled", at: 1, ...more });

test("a point stays open until it is settled, and one in the code until its line is gone", () => {
  const todo = point({ kind: "todo", text: "round", file: "/p/a.ts", source: "// TODO: round", line: 3, at: 5 });
  const open = (points: Point[], text?: string) => openOf(points.map((p) => [idOf(p), p]), () => text, 10).map(([, p]) => [p.text, p.line]);
  assert.deepEqual(open([point({}), todo], "x\n// TODO: round"), [["round", 2], ["Refunds aren't handled", undefined]]);
  assert.deepEqual(open([todo], "x"), []);
  assert.deepEqual(open([todo]), [], "the file is gone");
  assert.deepEqual(open([point({ settled: { at: 2, how: "left" } }), point({ given: { session: "t", at: 2 } })]), []);
  assert.deepEqual(afterWork({ ...point({}), given: { session: "t", at: 2 } }, 9).settled, { at: 9, how: "done" });
  assert.deepEqual(open([afterWork({ ...todo, given: { session: "t", at: 2 } }, 9)], "// TODO: round"), [["round", 1]], "the chat didn't do it");
});

test("knows a point again", () => {
  const todo = point({ kind: "todo", file: "/p/a.ts", source: "// TODO: x", line: 3 });
  assert.equal(idOf(todo), idOf({ ...todo, line: 9, at: 9, session: "other", title: "Other" }), "another chat only moved it");
  assert.notEqual(idOf(point({})), idOf(point({ text: "Something else" })));
  assert.notEqual(idOf(point({})), idOf(point({ root: "/q" })));
});

test("says what a point is, and what to do about it", () => {
  const off = point({ kind: "test", text: "adds up", file: "/p/test/cart.test.ts", line: 4, source: `it.skip("adds up", () => {` });
  assert.equal(sayPoint(off), "The test “adds up” is turned off");
  assert.equal(sayPoint({ kind: "todo", text: "other currencies" }), "Other currencies");
  assert.deepEqual([sourceOf(off), placeOf(off)], ["turned off in “Checkout”", "test/cart.test.ts:4"]);
  assert.match(settleText(off), /^A test is turned off in test\/cart\.test\.ts:4:\n\nit\.skip\("adds up", \(\) => \{\n\nTurn it on again, .* pass\. If the point is wrong/);
  assert.match(settleText(point({})), /:\n\nRefunds aren't handled\n\nSettle that\. If the point is wrong/);
});

test("reads whether all is there, and says what is missing", () => {
  assert.deepEqual(readChecked({ asked: [{ what: " A ", isThere: true }, { what: "B" }, null], left: [{ text: "x", file: "" }, {}], settled: [1, "2"] }), { asked: [{ what: "A", isThere: true }], left: [{ text: "x" }], settled: [0] });
  assert.equal(readChecked({ asked: [] }), undefined);
  assert.equal(readChecked(undefined), undefined);
  assert.match(missingText(["a message when the card is declined"]), /this is missing:\n\na message when the card is declined\n\nDo that too/);
  assert.match(missingText(["a", "b"]), /these are missing:\n\n1\. a\n2\. b\n/);
  const text = checkText({ asked: ["x".repeat(9000), "last"], said: ["Done"], files: ["a.ts"], open: ["old one"] });
  assert.match(text, /<asked>\n…x+\n\nlast\n<\/asked>[^]*- a\.ts\n\nThese points were still open before:\n1\. old one\n[^]*Third/);
  assert.doesNotMatch(checkText({ asked: [], said: [], files: [], open: [] }), /Third|open before/);
});

test("takes the first sentence of what Claude said", () => {
  assert.equal(firstSentence("## Summary\n\n**Done.** All tests pass. More."), "Done. All tests pass.");
  assert.equal(firstSentence("The checkout now takes cards, all 33 tests pass.\n\n- a"), "The checkout now takes cards, all 33 tests pass.");
  assert.equal(firstSentence("Version 2.1 works"), "Version 2.1 works");
  assert.equal(firstSentence(""), "");
  assert.equal(firstSentence("a ".repeat(100)).length, 110);
});
