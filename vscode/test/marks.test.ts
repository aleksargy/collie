import assert from "node:assert/strict";
import { test } from "node:test";
import { findMark, marksIn } from "../src/marks.ts";

const marks = (file: string, before: string, after: string) => marksIn(file, before, after).map(({ kind, text, line }) => [kind, text, line]);

test("finds the TODOs that a change added", () => {
  const before = "a();\n// TODO: old one\n";
  const after = "// TODO: old one\na();\n  // TODO(claude): other currencies\nb(); /* FIXME rounding */\n# HACK\nconst todo = 'TODO';\n";
  assert.deepEqual(marks("src/price.ts", before, after), [["todo", "other currencies", 3], ["todo", "rounding", 4], ["todo", "", 5]]);
  assert.deepEqual(marks("README.md", "", "<!-- TODO: words -->"), [], "in a text, it is part of the text");
});

test("finds the tests that a change turned off", () => {
  assert.deepEqual(marks("src/cart.test.ts", `it("adds up", () => {`, `it.skip("adds up", () => {\nxit('refunds', f);\nit("works", f);\ndescribe.skip(\`slow ones\`, f)`), [["test", "adds up", 1], ["test", "refunds", 2], ["test", "slow ones", 4]]);
  assert.deepEqual(marks("tests/test_cart.py", "", '@pytest.mark.skip(reason="flaky")\n@other\ndef test_refund():\n    pass\n'), [["test", "test_refund", 1]]);
  assert.deepEqual(marks("cart_test.go", "", 'func TestX(t *testing.T) {\n\tt.Skip("later")\n}'), [["test", "TestX", 2]]);
  assert.deepEqual(marks("src/queue.ts", "", "list.skip(3); it.skip('x')"), [], "that is no test");
});

test("finds a mark again after lines above it have come and gone", () => {
  const mark = { source: "// TODO: x", line: 10 };
  assert.equal(findMark(mark, "\n\n  // TODO: x\n"), 3);
  assert.equal(findMark(mark, "// TODO: x\n".repeat(12)), 10);
  assert.equal(findMark(mark, "x\n"), undefined);
});
