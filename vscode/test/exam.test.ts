import assert from "node:assert/strict";
import { test } from "node:test";
import { examLineOf, examPageOf, nextStep, resultsText, type Entry, type Exam, type Look, type Side } from "../src/examLines.ts";
import { knownIn, type Case } from "../src/examSet.ts";
import { examText, marksText, readFindings, readMarks, readReasons, replaceText, whyText, type Mark } from "../src/judging.ts";
import { spentIn } from "../src/runs.ts";

const LIST = `# shop 118

| When | Who |
|---|---|
| 2 May | Kim |

## What a good review finds

| # | Weight | What is wrong | Where | Came of it |
|---|:-:|---|---|---|
| 1 | **big** | An expired card can still pay | \`src/pay.js:12\` | fixed |
| 2 | small | The total is rounded \\| twice | [src/price.js](x) | fixed |
| 3 | doesn't count | An old one | | |
| 4 | nit (told) | A typo | | |

**Partly** for 1: only the message.

## Found later

| # | What is wrong |
|---|---|
| 9 | Something else |
`;

test("the known mistakes come from the list, and from nowhere else in it", () => {
  const { known, hints } = knownIn(LIST);
  assert.deepEqual(known, [
    { n: "1", weight: "big", what: "An expired card can still pay", where: "src/pay.js:12" },
    { n: "2", weight: "small", what: "The total is rounded | twice", where: "src/price.js" },
    { n: "4", weight: "nit", what: "A typo", where: "" },
  ]);
  assert.equal(hints, "**Partly** for 1: only the message.");
  assert.deepEqual(knownIn("# Nothing here\n"), { known: [], hints: "" });
});

const { known, hints } = knownIn(LIST);
const cases: Case[] = [{ name: "shop-118", known, hints }];
const entry: Entry = { case: "shop-118", project: "shop", root: "/p/shop", old: { name: "review-old", copy: "a" }, new: { name: "review", copy: "b" } };
const exam: Exam = { folder: "/exam", skill: { name: "review", dir: "/skills/review" }, entries: [entry], tries: 1, startedAt: Date.parse("2026-12-20T12:00:00Z"), reasons: {} };
const findings = readFindings({ findings: [{ what: "Expiry isn't checked", where: "src/pay.js:12", weight: "huge" }, { what: " " }, { what: "Something new", where: "", weight: "nit" }] })!;
const look = (marks: Mark[], more: Partial<Look> = {}): Look => ({ at: 1, tookMs: 11 * 60_000, model: "opus", findings, judged: { marks: { 1: marks[0]!, 2: marks[1]!, 4: marks[2]! }, others: [1] }, ...more });
const looksOf = (old: (Look | undefined)[], own: (Look | undefined)[]) => (_: Entry, side: Side, nth: number) => (side === "old" ? old : own)[nth];
const pageOf = (old: (Look | undefined)[], own: (Look | undefined)[], change: Partial<Exam> = {}, isRunning = false) =>
  examPageOf({ exam: { ...exam, tries: old.length, reasons: { shop: { told: [], lost: {} } }, ...change }, cases, looks: looksOf(old, own), isRunning, isWaiting: false, now: 0 });

test("a mark counts only with a report to go by", () => {
  assert.deepEqual(findings.map((f) => f.weight), ["small", "nit"]);
  const answer = { marks: [{ known: "1", mark: "found", by: [1] }, { known: "2", mark: "found", by: [] }, { known: "4.", mark: "partly", by: [7] }] };
  assert.deepEqual(readMarks(answer, known, findings), { marks: { 1: "found", 2: "missed", 4: "missed" }, others: [1] });
  assert.equal(readMarks({}, known, findings), undefined);
  assert.equal(readFindings(undefined), undefined);
});

test("the review isn't told that there are answers, and whoever compares knows what counts", () => {
  assert.doesNotMatch(examText("review"), /known|the answers|exam/i);
  assert.match(marksText(cases[0]!, findings), /1\. \[big\] An expired card can still pay \(src\/pay\.js:12\)[\s\S]*only the message[\s\S]*2\. \[nit\] Something new/);
});

test("one step comes after the other, and each skill looks at everything once before one looks again", () => {
  const twice = { ...exam, tries: 2 };
  const done = look(["found", "found", "found"]);
  const step = (old: (Look | undefined)[], own: (Look | undefined)[], reasons: Exam["reasons"] = {}) => {
    const next = nextStep({ ...twice, reasons }, looksOf(old, own));
    return next && ("side" in next ? `${next.what} ${next.side} ${next.nth}` : `${next.what} ${next.project}`);
  };
  const { judged: _, ...fresh } = done;
  assert.equal(step([], []), "review old 0");
  assert.equal(step([fresh], []), "marks old 0");
  assert.equal(step([done], [done]), "review old 1");
  assert.equal(step([done, done], [done, done]), "why shop");
  assert.equal(step([done, done], [done, done], { shop: { told: [], lost: {} } }), undefined);
});

test("the page says which one is better, and what got lost", () => {
  const all = look(["found", "found", "found"]);
  const lead = (old: Mark[], own: Mark[]) => pageOf([look(old)], [look(own)]).lead;
  assert.equal(pageOf([all], [all]).lead, "The new skill finds the same as the old one.");
  assert.equal(lead(["found", "found", "missed"], ["found", "found", "found"]), "The new skill finds the same as the old one, apart from details.");
  assert.equal(lead(["missed", "found", "found"], ["found", "found", "found"]), "The new skill finds more, and it loses nothing.");
  assert.equal(lead(["found", "found", "found"], ["missed", "found", "found"]), "The new skill finds less: it misses a big mistake that the old one finds.");
  assert.equal(lead(["found", "missed", "found"], ["missed", "found", "found"]), "Each of the two finds mistakes that the other one misses.");
  assert.equal(lead(["missed", "partly", "found"], ["found", "missed", "found"]), "The new skill finds more, but it misses a mistake that the old one finds.");

  const why = { why: "Nobody asks about old cards any more.", line: "Can an old card pay?" };
  const page = pageOf([look(["found", "missed", "missed"])], [look(["missed", "found", "missed"])], { reasons: { shop: { told: ["shop-118/2"], lost: { "shop-118/1": why } } } });
  assert.deepEqual(page.groups.map((g) => [g.name, ...g.rows.map((r) => r.note)]), [["Big", "Lost"], ["Small", "The new skill names it"], ["Details", "Neither finds it"]]);
  assert.deepEqual([page.why, page.buttons.map(([what]) => what), page.took], [[why.why], ["putBack", "use", "keep"], { old: "11 min", new: "11 min" }]);
  assert.match(page.about, /^Both looked at one old pull request with three mistakes that you know of\. Each looked once, so/);
  // Without a line there is nothing to put back.
  assert.deepEqual(pageOf([look(["found", "missed", "missed"])], [look(["missed", "missed", "missed"])]).buttons.map(([what]) => what), ["use", "keep"]);
  assert.match(pageOf([all], [look(["found", "found", "found"], { model: "sonnet" })]).about, /The old skill ran on opus and the new one on sonnet/);
  assert.deepEqual(pageOf([all], [all], { decided: { side: "new", at: exam.startedAt } }).decided, "You chose the new one on 20 Dec.");
});

test("while it runs, the page says how far it is", () => {
  const all = look(["found", "found", "found"]);
  const running = pageOf([all, undefined], [undefined, undefined], { reasons: {}, now: { what: "review", side: "new", case: "shop-118", since: -4 * 60_000 } }, true);
  assert.equal(running.lead, "1 of 4 reviews is done.");
  assert.match(running.about, /^Now the new skill looks at shop-118, for 4 min\./);
  assert.deepEqual(running.buttons.map(([what]) => what), ["stop"]);
  const stopped = pageOf([all, undefined], [undefined, undefined], { reasons: {}, problem: "No more room" });
  assert.deepEqual([stopped.lead, stopped.problem, stopped.buttons[0]], ["The exam stopped after 1 of 4 reviews.", "No more room", ["goOn", "Go on"]]);
  assert.deepEqual(stopped.groups[0]!.rows[0]!.marks, { old: ["found", undefined], new: [undefined, undefined] });
  assert.equal(examLineOf(undefined).isThere, false);
  assert.equal(examPageOf({ exam, cases: [], looks: () => undefined, isRunning: false, isWaiting: false, now: 0 }).lead, "The old pull requests aren't there any more.");
});

test("a reason needs a line that is really in the skill", () => {
  const named = known.map((k) => ({ ...k, id: `shop-118/${k.n}` }));
  const answer = {
    told: [{ mistake: "shop-118/2", line: "Look for totals rounded twice" }, { mistake: "shop-118/1", line: "made up" }],
    lost: [{ mistake: "shop-118/1", why: "Nobody asks.", line: "Can an **old card** pay?" }, { mistake: "shop-118/4", why: "Luck.", line: "" }, { mistake: "x", why: "y", line: "" }],
  };
  const [old, own] = ["- Can an old card pay?", "Look for totals rounded twice."];
  assert.deepEqual(readReasons(answer, old!, own!, named, named), { told: ["shop-118/2"], lost: { "shop-118/1": { why: "Nobody asks.", line: "Can an **old card** pay?" }, "shop-118/4": { why: "Luck." } } });
  assert.match(whyText(old!, own!, named, []), /lost: an empty list\./);
});

test("the results are for people to read, too", () => {
  const text = resultsText(exam, entry, cases[0]!, looksOf([look(["found", "missed", "missed"], { tokens: 1_234_567 })], [undefined]));
  assert.match(text, /\| 2 \| small \| The total is rounded \\\| twice \| missed \| {2}\|/);
  assert.match(text, /## Old: review-old, opus, 11 min, 1,235k tokens\n\n1\. \[small\] Expiry isn't checked \(src\/pay\.js:12\)\n2\. \[nit\] Something new \*\*Not on the list\.\*\*/);
});

test("a chat that puts the new skill in place knows where it is", () => {
  const text = (place: "elsewhere" | "everywhere" | "here", old = "review-old") => replaceText({ from: "/skills/review", name: "review", old, copy: "/copy", place });
  assert.match(text("elsewhere"), /1\. Copy its folder, \/skills\/review, to \.claude\/skills\/review\. Take \.claude\/skills\/review-old out/);
  assert.match(text("elsewhere", "review"), /in place of the one that is there\.\n/);
  assert.match(text("everywhere"), /don't copy it\. Take/);
  assert.match(text("here"), /is in \.claude\/skills\/review already\. Take/);
});

test("what a review took is that of all models, and the model is the one that wrote the most", () => {
  const usage = { "claude-haiku-5-5": { inputTokens: 5, outputTokens: 10 }, "claude-opus-5-6": { inputTokens: 1, outputTokens: 200, cacheReadInputTokens: 1000, cacheCreationInputTokens: 50, costUSD: 3 } };
  assert.deepEqual(spentIn(usage), { model: "claude-opus-5-6", tokens: 1266 });
  assert.equal(spentIn(undefined), undefined);
});
