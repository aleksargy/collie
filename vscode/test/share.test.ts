import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { test } from "node:test";
import { dirNameOf, useList } from "../src/projects.ts";
import { partOfPlan, sayShare, shareOf, splitOf, type Whose } from "../src/share.ts";
import { Tallies, type Took } from "../src/tallies.ts";
import { addLine, readOn, reviewedIn, SPAN_MS, turns, weightOf, type About, type Tally } from "../src/tally.ts";

const AT = Date.UTC(2026, 11, 10, 9);
const MINUTE = 60_000;
const near = (a: number | undefined, b: number) => assert.ok(a !== undefined && Math.abs(a - b) < 1e-9, `${a} isn't ${b}`);

function answer(id: string, output: number, more: object = {}, at = AT): string {
  return JSON.stringify({ type: "assistant", timestamp: new Date(at).toISOString(), cwd: "/code/shop-app", message: { id, role: "assistant", model: "claude-opus-5-6", content: [], usage: { input_tokens: 0, output_tokens: output } }, ...more });
}
const asks = (text: string, cwd = "/code/shop-app") => JSON.stringify({ type: "user", timestamp: new Date(AT).toISOString(), cwd, message: { role: "user", content: text } });
const tallyOf = (lines: string[], about: About = {}): Tally => {
  const tally: Tally = { size: 0, folder: "-code-shop-app", spans: {} };
  for (const line of lines) addLine(tally, line, about);
  return tally;
};
const sum = ({ spans }: Tally) => Object.values(spans).reduce((a, b) => a + b, 0);

// What an answer takes

test("a written token weighs more than one that goes in, and that more than one from the cache", () => {
  near(weightOf("claude-opus-5-6", { input_tokens: 1e6 }), 4);
  near(weightOf("claude-opus-5-6", { output_tokens: 1e6 }), 20);
  near(weightOf("claude-opus-5-6", { cache_read_input_tokens: 1e6 }), 0.2);
  near(weightOf("claude-opus-5-6", { cache_creation_input_tokens: 1e6 }), 5);
  near(weightOf("claude-opus-5-6", { cache_creation_input_tokens: 1e6, cache_creation: { ephemeral_1h_input_tokens: 1e6 } }), 8);
});

test("a small model weighs less, and one that Collie doesn't know as much as Opus", () => {
  near(weightOf("claude-haiku-5-5-20261001", { output_tokens: 1e6 }), 0.5);
  near(weightOf("claude-fable-5-1", { cache_read_input_tokens: 1e6 }), 1);
  near(weightOf("claude-fable-5-2", { cache_read_input_tokens: 1e6 }), 0.2);
  near(weightOf(undefined, { output_tokens: 1e6 }), 20);
});

test("of an answer in several parts, only the last count of it counts", () => {
  near(sum(tallyOf([answer("a", 10), answer("b", 100), answer("a", 1e6)])), 20 + 0.002);
});

test("what a chat has from the one that it is a copy of was counted there", () => {
  near(sum(tallyOf([answer("a", 1e6, { forkedFrom: { sessionId: "x" } }), answer("b", 1e6)])), 20);
  // Its helpers don't say so, but they have the id of the chat that started them.
  near(sum(tallyOf([answer("a", 1e6, { sessionId: "x" }), answer("b", 1e6, { sessionId: "y" })], { session: "y" })), 20);
});

test("broken lines and other lines don't matter", () => {
  near(sum(tallyOf(["", "{", '{"type":"assistant","usage":1}', '{"type":"summary"}', answer("a", 1e6)])), 20);
});

// What a chat is for

test("a helper that reviews is told by what its chat calls it, or by its task", () => {
  assert.deepEqual(reviewedIn("Review PR 118 for access rights", "Look at the change"), { numbers: [118], isPull: true });
  assert.deepEqual(reviewedIn("Look for mistakes", "You are a reviewer of https://github.com/example/shop-app/pull/7, which follows #5 and #7"), { numbers: [7, 5], isPull: true });
  assert.deepEqual(reviewedIn("Review the fix for #12", ""), { numbers: [12] });
  assert.deepEqual(reviewedIn("Sweep the diff", ""), { numbers: [] });
  assert.equal(reviewedIn("Find where prices are rounded", "For PR 118"), undefined);
});

test("a chat of the person's builds, whatever it says", () => {
  assert.equal(tallyOf([asks("review PR 118"), answer("a", 1)]).reviews, undefined);
  assert.deepEqual(tallyOf([asks("For PR 118"), asks("For PR 119"), answer("a", 1)], { task: "Review it" }).reviews, { numbers: [118], isPull: true });
});

test("a file is read on from where it ended, also in the middle of a line", async () => {
  const whole = Buffer.from(`${[asks("Hello"), answer("a", 10), answer("b", 1e6), answer("b", 2e6)].join("\n")}\n`);
  const tally: Tally = { size: 0, folder: "-code-shop-app", spans: {} };
  const parts = async function* (from: number, to: number) {
    for (let at = from; at < to; at += 50) yield whole.subarray(at, Math.min(at + 50, to));
  };
  await readOn(tally, parts(0, whole.length - 30), {}, turns());
  assert.ok(tally.size < whole.length - 30);
  await readOn(tally, parts(tally.size, whole.length), {}, turns());
  assert.equal(tally.size, whole.length);
  near(sum(tally), 40 + 0.0002);
});

// All chats

function computer() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "collie-share-"));
  const shop = path.join(home, "code", "shop-app");
  fs.mkdirSync(path.join(shop, ".git"), { recursive: true });
  const chats = path.join(home, ".claude", "projects", dirNameOf(shop));
  fs.mkdirSync(path.join(chats, "one", "subagents"), { recursive: true });
  useList([shop]);
  const write = (name: string, lines: string[]) => fs.appendFileSync(path.join(chats, name), `${lines.join("\n")}\n`);
  const there = (id: string, output: number, at?: number) => answer(id, output, { cwd: shop }, at);
  write("one.jsonl", [asks("Build it", shop), there("a", 3e6)]);
  write("one/subagents/agent-1.jsonl", [asks("Look at the change", shop), there("b", 1e6)]);
  fs.writeFileSync(path.join(chats, "one/subagents/agent-1.meta.json"), '{"agentType":"general-purpose","description":"Review the change"}');
  const file = path.join(home, "tallies.json");
  const open = (isReview = (_: string) => false) => new Tallies(file, isReview, path.join(home, ".claude"));
  return { shop, chats, write, there, file, open };
}
const nobody: Whose = () => undefined;
const DAY = 24 * 60 * MINUTE;
const fail = (problem: string) => assert.fail(problem);

test("the chats on this computer are counted with their helpers, and what is new in them the next time", async () => {
  const { shop, write, there, open } = computer();
  const tallies = open();
  await tallies.read(undefined, [], fail, AT + DAY);
  assert.deepEqual(splitOf(tallies.all(), nobody, AT, AT + DAY, shop), { building: 60, own: 20, others: 0 });
  write("one.jsonl", [there("c", 1e6, AT + DAY)]);
  await tallies.read(undefined, [], fail, AT + 2 * DAY);
  assert.deepEqual(splitOf(tallies.all(), nobody, AT, AT + 2 * DAY, shop), { building: 80, own: 20, others: 0 });
  assert.deepEqual(splitOf(tallies.all(), nobody, AT, AT + DAY, shop), { building: 60, own: 20, others: 0 });
});

test("a chat belongs to the project where it began, wherever Claude and its helpers go", async () => {
  const { shop, chats, open } = computer();
  const away = (id: string) => answer(id, 1e6, { cwd: "/tmp/copy-of-it" });
  fs.writeFileSync(path.join(chats, "two.jsonl"), `${away("x")}\n`);
  fs.writeFileSync(path.join(chats, "one/subagents/agent-2.jsonl"), `${away("y")}\n`);
  const tallies = open();
  await tallies.read(undefined, [], fail, AT + DAY);
  assert.deepEqual(splitOf(tallies.all(), nobody, AT, AT + DAY, shop), { building: 100, own: 20, others: 0 });
});

test("the copies that Collie keeps of the chats in a container aren't counted", async () => {
  const { shop, chats, write, there, open } = computer();
  const copies = path.join(chats, "..", "..", "copies");
  fs.mkdirSync(copies);
  write("two.jsonl", [there("x", 1e6)]);
  fs.renameSync(path.join(chats, "two.jsonl"), path.join(copies, "two.jsonl"));
  fs.symlinkSync(copies, path.join(chats, "..", "-window--collie"));
  const tallies = open();
  await tallies.read(undefined, [], fail, AT + DAY);
  assert.equal(splitOf(tallies.all(), nobody, AT, AT + DAY, shop).building, 60);
  assert.ok(!tallies.all().some((t) => t.session === "two"));
});

test("what Claude Code has deleted still counts, and another window goes on from there", async () => {
  const { shop, chats, open } = computer();
  await open().read(undefined, [], fail, AT + DAY);
  fs.rmSync(chats, { recursive: true });
  const other = open();
  await other.read(undefined, [], fail, AT + 2 * DAY);
  assert.deepEqual(splitOf(other.all(), nobody, AT, AT + DAY, shop), { building: 60, own: 20, others: 0 });
});

test("a chat that Collie started to look at what another one did is a review", async () => {
  const { shop, write, there, open } = computer();
  write("two.jsonl", [asks("Look at it", shop), there("x", 1e6)]);
  const tallies = open((session) => session === "two");
  await tallies.read(undefined, [], fail, AT + DAY);
  assert.equal(splitOf(tallies.all(), nobody, AT, AT + DAY).own, 40);
});

test("nothing is missing from the days that Claude Code still had when Collie began to count", async () => {
  const { shop, chats, open } = computer();
  const tallies = open();
  assert.equal(tallies.sinceFor(shop, false), undefined);
  fs.writeFileSync(path.join(chats, "..", "..", "settings.json"), '{"cleanupPeriodDays":10}');
  await tallies.read(undefined, [], fail, AT);
  assert.equal(tallies.sinceFor(shop, false), AT - 10 * DAY);
  assert.equal(tallies.sinceFor(shop, true), undefined);
  await tallies.read(undefined, [], fail, AT + 5 * DAY);
  assert.equal(tallies.sinceFor(shop, false), AT - 10 * DAY);
  // Nobody has counted for longer than that.
  await tallies.read(undefined, [], fail, AT + 20 * DAY);
  assert.equal(tallies.sinceFor(shop, false), AT + 10 * DAY);
});

// The share

const took = (weight: number, at = AT, more: Partial<Took> = {}): Took => ({ root: "/shop", session: "s", spans: [[at / SPAN_MS, weight]], ...more });

test("the first pull request that is known tells whose work was reviewed", () => {
  const whose: Whose = (_, n) => (n === 1 ? "own" : n === 2 ? "others" : undefined);
  const reviews = (...numbers: number[]) => ({ reviews: { numbers } });
  const all = [took(10), took(5, AT, reviews(9, 1, 2)), took(3, AT, reviews(2, 1)), took(2, AT, reviews()), took(7, AT, { root: "/other" })];
  assert.deepEqual(splitOf(all, whose, AT, AT + DAY, "/shop"), { building: 10, own: 7, others: 3 });
  near(shareOf(splitOf(all, whose, AT, AT + DAY, "/shop")), 0.35);
  assert.equal(shareOf(splitOf(all, whose, AT + DAY, AT + 2 * DAY)), undefined);
  // An open pull request that isn't in the record is somebody else's. A number alone can be anything.
  assert.deepEqual(splitOf([took(1, AT, { reviews: { numbers: [9], isPull: true } }), took(2, AT, reviews(9))], whose, AT, AT + DAY), { building: 0, own: 2, others: 1 });
});

test("a share is said in words", () => {
  const said = [0.02, 0.11, 0.3, 0.44, 0.5, 0.55, 0.64, 0.97].map(sayShare);
  assert.deepEqual(said, ["hardly any", "about a tenth", "about a third", "less than half", "about half", "more than half", "about two thirds", "nearly all"]);
});

test("a test took its share of what all chats took in the same five hours", () => {
  const endsAt = AT + 4 * 60 * MINUTE;
  const all = [took(20, AT, { session: "test" }), took(10, AT, { session: "test" }), took(30), took(100, AT + 3 * 60 * MINUTE), took(500, AT - 2 * 60 * MINUTE)];
  const window = { endsAt, at: AT + 60 * MINUTE, percent: 40 };
  near(partOfPlan("test", all, [window]), 20);
  assert.equal(partOfPlan("test", all, []), undefined);
  assert.equal(partOfPlan("nobody", all, [window]), undefined);
  // It went on after these five hours, and nobody knows about the next ones.
  assert.equal(partOfPlan("test", [...all, took(30, endsAt + MINUTE * 10, { session: "test" })], [window]), undefined);
});
