import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, test } from "node:test";
import { DAY_MS, type Kinds } from "../src/kinds.ts";
import { addLine, emptyTally, sourcesIn, TokenBook } from "../src/tokens.ts";

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "collie tokens-")));
after(() => fs.rmSync(tmp, { recursive: true }));

const NOW = new Date(2026, 11, 24, 15, 5).getTime();
const answer = (id: string, at: number, [input, output, written, read]: Kinds, more = {}) =>
  `${JSON.stringify({ type: "assistant", timestamp: new Date(at).toISOString(), message: { id, role: "assistant", usage: { input_tokens: input, output_tokens: output, cache_creation_input_tokens: written, cache_read_input_tokens: read } }, ...more })}\n`;

test("each answer counts once, however many lines it has, with what the last one says", () => {
  const tally = emptyTally();
  for (const line of [answer("a", NOW, [1, 1, 10, 100]), answer("helper", NOW, [0, 5, 0, 0]), answer("a", NOW, [1, 9, 10, 100]), "{ broken", answer("b", NOW, [0, 0, 0, 200])]) addLine(tally, line);
  assert.equal(tally.total, 120 + 5 + 200);
  assert.deepEqual(Object.values(tally.spans), [[1, 14, 10, 300]]);
  addLine(tally, answer("c", NOW, [9, 9, 9, 9], { forkedFrom: { sessionId: "x" } }));
  assert.equal(tally.total, 325, "a copy of another chat's line");
});

test("reads only what is new, keeps half a line for later, and knows the sums again after a restart", async () => {
  const dir = path.join(tmp, "one");
  fs.mkdirSync(path.join(dir, "s1", "subagents"), { recursive: true });
  const file = path.join(dir, "s1.jsonl");
  const [first, second] = [answer("a", NOW - 9 * DAY_MS, [0, 10, 0, 0]), answer("b", NOW, [0, 5, 0, 0])];
  fs.writeFileSync(file, first + second.slice(0, 50));
  fs.writeFileSync(path.join(dir, "s1", "subagents", "agent-x.jsonl"), answer("c", NOW, [0, 0, 0, 1000]));
  const sources = sourcesIn([dir], NOW, path.join(tmp, "none"));
  assert.deepEqual(sources.map((s) => s.session), ["s1", "s1"]);
  const saved = path.join(tmp, "tokens.json");
  const book = new TokenBook(saved);
  await book.read(sources, NOW);
  assert.equal(book.sums(sources, NOW).bySession.get("s1"), 1010);
  fs.appendFileSync(file, second.slice(50));
  await book.read(sources, NOW);
  book.save();
  const { bySession, week } = new TokenBook(saved).sums(sources, NOW);
  assert.deepEqual([bySession.get("s1"), week.get("s1")], [1015, 1005]);
});
