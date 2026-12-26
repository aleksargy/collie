import assert from "node:assert/strict";
import { test } from "node:test";
import { countLines, short } from "../src/count.ts";

test("counts the lines that a change added and removed, as git does", () => {
  const count = (before: string, after: string) => Object.values(countLines(before, after)).join(" ");
  assert.equal(count("", "a\nb\n"), "2 0");
  assert.equal(count("a\nb\n", ""), "0 2");
  assert.equal(count("a\nb\nc\n", "a\nx\nc\n"), "1 1");
  assert.equal(count("a\nb\nc\nd\n", "a\nc\nnew\nd\n"), "1 1");
  assert.equal(count("a\r\nb\r\n", "a\nb"), "0 0", "line ends don't count");
  const long = Array.from({ length: 5000 }, (_, i) => `line ${i}`);
  assert.equal(count(long.join("\n"), [...long.slice(0, 10), "x", ...long.slice(11, 4000), "y", "z", ...long.slice(4000)].join("\n")), "3 1");
});

test("writes big numbers short", () => {
  assert.deepEqual([0, 999, 1000, 412_345, 999_499, 999_600, 1_449_000, 21_400_000, 123_000_000, 2_340_000_000].map(short), ["", "999", "1k", "412k", "999k", "1.0M", "1.4M", "21.4M", "123M", "2.3B"]);
});
