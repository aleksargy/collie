import assert from "node:assert/strict";
import { test } from "node:test";
import { textOf, withCopied } from "../src/commentText.ts";

const remark = { file: "src/index.js", first: 3, last: 3, lines: ["  return 1;"], isBefore: false, isUnsaved: false, comment: "Why not 2?\n" };

test("a comment says where it belongs", () => {
  assert.equal(textOf(remark), "In src/index.js, line 3:\n>   return 1;\nWhy not 2?");
  assert.match(textOf({ ...remark, isBefore: true }), /^In src\/index\.js, line 3 as it was before:\n/);
  assert.match(textOf({ ...remark, isUnsaved: true }), /^In src\/index\.js, line 3 \(I haven't saved this yet\):\n/);
});

test("a comment on several lines quotes them, but not all of a long part", () => {
  assert.equal(textOf({ ...remark, last: 5, lines: ["a", "", "b"] }), "In src/index.js, lines 3 to 5:\n> a\n>\n> b\nWhy not 2?");
  const long = textOf({ ...remark, last: 32, lines: Array.from({ length: 30 }, (_, i) => `line ${i}`) }).split("\n");
  assert.equal(long.filter((l) => l.startsWith("> line")).length, 8);
  assert.equal(long[9], "> …");
});

test("a line that a program wrote doesn't make the comment too long to paste", () => {
  const text = textOf({ ...remark, lines: ["x".repeat(400_000)] });
  assert.ok(text.length < 300);
  assert.match(text, /x…\nWhy not 2\?$/);
});

test("a second comment to paste comes after the first, as long as that is still in the clipboard", () => {
  const first = withCopied("a password", undefined, "one");
  assert.equal(first, "one");
  assert.equal(withCopied(first, first, "two"), "one\n\ntwo");
  assert.equal(withCopied("something else", first, "two"), "two");
});
