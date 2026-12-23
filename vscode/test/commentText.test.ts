import assert from "node:assert/strict";
import { test } from "node:test";
import { textOf } from "../src/commentText.ts";

const remark = { file: "src/index.js", first: 3, last: 3, lines: ["  return 1;"], isBefore: false, comment: "Why not 2?\n" };

test("a comment says where it belongs", () => {
  assert.equal(textOf(remark), "In src/index.js, line 3:\n>   return 1;\nWhy not 2?");
  assert.match(textOf({ ...remark, isBefore: true }), /^In src\/index\.js, line 3 as it was before:\n/);
});

test("a comment on several lines quotes them, but not all of a long part", () => {
  assert.equal(textOf({ ...remark, last: 5, lines: ["a", "", "b"] }), "In src/index.js, lines 3 to 5:\n> a\n>\n> b\nWhy not 2?");
  const long = textOf({ ...remark, last: 32, lines: Array.from({ length: 30 }, (_, i) => `line ${i}`) }).split("\n");
  assert.equal(long.filter((l) => l.startsWith("> line")).length, 8);
  assert.equal(long[9], "> …");
});
