import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, test } from "node:test";
import { DAY_MS, HOUR_MS, SPAN_MS, type Kinds } from "../src/kinds.ts";
import { addLine, emptyTally, sourcesIn, TokenBook } from "../src/tokens.ts";
import { usageOf, windowOf, windowText } from "../src/usage.ts";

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

const spans = (...at: [hoursAgo: number, tokens: number][]) => new Map(at.map(([h, n]): [number, Kinds] => [Math.floor((NOW - h * HOUR_MS) / SPAN_MS), [0, n, 0, 0]]));

test("five hours begin with the first message after the last five were over", () => {
  const at = (hoursAgo: number) => Math.floor((NOW - hoursAgo * HOUR_MS) / SPAN_MS) * SPAN_MS;
  assert.deepEqual(windowOf(spans([7, 1], [3, 1], [1, 1]), NOW), { from: at(1), endsAt: at(1) + 5 * HOUR_MS });
  assert.deepEqual(windowOf(spans([4, 1], [1, 1]), NOW), { from: at(4), endsAt: at(4) + 5 * HOUR_MS });
  assert.equal(windowOf(spans([6, 1]), NOW), undefined);
});

test("sums up the five hours, today, the week and the hours of today", () => {
  const sums = { bySession: new Map(), spans: spans([100, 1000], [20, 100], [4, 7], [1, 5], [0, 3]), week: new Map([["small", 5], ["big", 900], ["unknown", 9999]]) };
  const about = (session: string) => (session === "unknown" ? undefined : { title: session, project: "shop" });
  const usage = usageOf(sums, NOW, undefined, about, true);
  assert.deepEqual([usage.window?.tokens, usage.today, usage.week], [15, 15, 1115]);
  assert.deepEqual(usage.hours.map((h) => [h.hour, h.tokens]), [[11, 7], [12, 0], [13, 0], [14, 5], [15, 3]]);
  assert.deepEqual(usage.heaviest.map((h) => h.title), ["big", "small"]);
  assert.match(windowText(usage, NOW)!, /^15 tokens in this 5 h window · ends about 16:/);

  // What the plan says about its own window counts for more.
  const limits = { fiveHours: { percent: 37, endsAt: NOW + 3 * HOUR_MS } };
  const known = usageOf(sums, NOW, limits, about, true);
  assert.equal(known.window?.tokens, 8);
  assert.equal(windowText(known, NOW), "37% of your 5 h limit · 8 tokens · ends at 18:05");
});
