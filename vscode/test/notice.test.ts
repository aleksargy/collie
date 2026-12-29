import assert from "node:assert/strict";
import { test } from "node:test";
import { askOf } from "../src/asks.ts";
import { cut, dealtWith, noticeOf, shortOf } from "../src/notice.ts";

const ask = (tool: string, input: Record<string, unknown>) => askOf("s1", tool, input, "/code/shop");

test("a long ask is said in general, and a short one in full", () => {
  const query = 'PS2 "System Configuration" menu screen browser memory card icons video PS2 BIOS menu background ambience';
  assert.equal(shortOf(ask("WebSearch", { query })), "wants to search the web");
  assert.equal(shortOf(ask("WebSearch", { query: "PS2 menu font" })), "wants to search the web for PS2 menu font");
  assert.equal(shortOf(ask("Bash", { command: "npm test" })), "wants to run npm test");
  assert.equal(shortOf(ask("Bash", { command: "for f in $(git ls-files '*.ts'); do npx prettier --check \"$f\" || exit 1; done" })), "wants to run a command");
  assert.equal(shortOf(ask("Bash", { command: "npm test\nnpm run build" })), "wants to run a command");
  assert.equal(shortOf(ask("Edit", { file_path: "/code/shop/src/cart.ts" })), "wants to change src/cart.ts");
  assert.equal(shortOf(ask("Write", { file_path: `/code/shop/${"deep/".repeat(14)}file.ts` })), "wants to write a file");
  assert.equal(shortOf(ask("WebFetch", { url: `https://example.com/${"a".repeat(80)}` })), "wants to open a web page");
});

test("a tool of a connector is named without what it is given", () => {
  assert.equal(shortOf(ask("mcp__github__search_code", { q: "repo:acme/shop cart" })), "wants to use search_code of github");
  assert.equal(shortOf(ask("Frobnicate", { a: 1, b: "x".repeat(80) })), "wants to use Frobnicate");
  assert.equal(shortOf(ask("Bash", {})), "wants to run a command");
});

test("a question and a plan say what they are", () => {
  const question = `Which of the two databases should hold the vouchers ${"that were handed out before the new shop opened ".repeat(3)}?`;
  const said = shortOf(ask("AskUserQuestion", { questions: [{ question, options: [{ label: "A" }, { label: "B" }] }] }));
  assert.match(said, /^asks: “Which of the two databases/);
  assert.ok(said.length <= 120 && said.endsWith("…”"), said);
  assert.equal(shortOf(ask("AskUserQuestion", { questions: [{ question: "Postgres or SQLite?", options: [] }] })), "asks: “Postgres or SQLite?”");
  assert.equal(shortOf(ask("ExitPlanMode", { plan: "1. Do it" })), "has a plan for you to read");
});

test("a notification says what happened first, and then which chat, on a line of its own", () => {
  const title = "can we do sick ps2 2000s style redesign mockup? find references for it, the look…";
  const said = noticeOf(title, "wants to search the web");
  const [first, second, ...rest] = said.split("\n");
  assert.equal(first, "Wants to search the web");
  assert.equal(second, "can we do sick ps2 2000s style redesign mockup? find references…");
  assert.deepEqual(rest, []);
  assert.equal(noticeOf("Tidy the footer", "has finished"), "Finished\nTidy the footer");
  assert.equal(noticeOf("Tidy the footer", "finished 12 min ago, and you haven't looked at it"), "Finished 12 min ago, and you haven't looked at it\nTidy the footer");
  assert.equal(noticeOf("Fix\nthe   links", "stopped with an error: no network"), "Stopped with an error: no network\nFix the links");
});

test("a cut text is one line and never longer than asked", () => {
  assert.equal(cut("a  b\n c", 10), "a b c");
  assert.equal(cut("abcdefghij", 10), "abcdefghij");
  assert.equal(cut("abcdefghijk", 10), "abcdefghi…");
  assert.equal(cut("abcdefgh ijk", 10), "abcdefgh…");
});

test("a notification goes once what it says isn't so any more", () => {
  const told = [{ key: "asked", since: 10 }, { key: "done", since: 20 }, { key: "answered", since: 30 }];
  const open = [{ key: "asked", since: 10 }, { key: "done", since: 20 }, { key: "new", since: 40 }];
  assert.deepEqual(dealtWith(told, open), ["answered"], "the others still wait for the person");
  assert.deepEqual(dealtWith([], open), []);
  assert.deepEqual(dealtWith([{ key: "gone", since: 1 }], []), ["gone"], "its chat isn't on the list any more");
  // It asked, and then finished while someone looked at it: nothing new was said, and the question is no longer open.
  assert.deepEqual(dealtWith([{ key: "asked", since: 10 }], [{ key: "asked", since: 15 }]), ["asked"]);
  // From before Collie kept a list: it tries each chat it knows that isn't waiting for the person.
  assert.deepEqual(dealtWith([{ key: "answered", since: 30 }], open, ["asked", "quiet", "answered"]), ["answered", "quiet"]);
});
