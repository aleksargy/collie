import assert from "node:assert/strict";
import { test } from "node:test";
import { challengeText, countOf, FINDINGS_SCHEMA, picked, readFindings, sendText, type Round } from "../src/challenge.ts";

const round = (more: Partial<Round>): Round => ({ at: 1, endedAt: 2, findings: [], fixed: [], picks: {}, notes: {}, ...more });
const finding = (severity: "blocker" | "major" | "minor" | "question", title: string) => ({ severity, title, problem: `${title}, really`, evidence: [] });

test("takes the findings that make sense, the worst first", () => {
  assert.equal(readFindings(undefined), undefined);
  assert.equal(readFindings({ findings: "none" }), undefined);
  const { findings, fixed } = readFindings({
    findings: [
      { severity: "minor", title: " Vague ", problem: "“fast” can't be measured" },
      { severity: "blocker", title: "No deadline", problem: "Retries forever", quote: "retried with backoff", evidence: [{ file: "src/jobs.py", line: 112 }, { file: "" }, { file: "a.py", line: -3 }], earlier: 2 },
      { severity: "nonsense", title: "Odd", problem: "Odd kind" },
      { title: "", problem: "" },
      null,
    ],
    fixed: [1, 1, "2", 0, 3],
  })!;
  assert.deepEqual(
    findings.map((f) => [f.severity, f.title]),
    [["blocker", "No deadline"], ["minor", "Vague"], ["minor", "Odd"]],
  );
  assert.deepEqual(findings[0]!.evidence, [{ file: "src/jobs.py", line: 112 }, { file: "a.py" }]);
  assert.equal(findings[0]!.quote, "retried with backoff");
  assert.equal(findings[0]!.earlier, 2);
  assert.deepEqual(fixed, [1, 3]);
  assert.deepEqual(readFindings({ findings: [] }), { findings: [], fixed: [] }, "no findings is an answer too");
  assert.deepEqual(JSON.parse(FINDINGS_SCHEMA).required, ["findings"]);
});

test("counts them by severity", () => {
  assert.equal(countOf([]), "no findings");
  assert.equal(countOf([finding("major", "a"), finding("blocker", "b"), finding("major", "c"), finding("question", "d")]), "1 blocker, 2 major, 1 question");
});

test("tells the fresh Claude what was decided before", () => {
  const first = challengeText({ file: "docs/spec.md" });
  assert.match(first, /`docs\/spec\.md`/);
  assert.doesNotMatch(first, /challenged before/);
  const last = round({ findings: [finding("blocker", "No deadline"), finding("minor", "Vague")], picks: { 1: "send", 2: "skip" }, notes: { 1: "10 minutes at most" } });
  const again = challengeText({ file: "docs/spec.md" }, last);
  assert.match(again, /1\. \[blocker\] No deadline\. the person sent it back to be fixed, and noted: “10 minutes at most”/);
  assert.match(again, /2\. \[minor\] Vague\. the person left it out: don't raise it again/);
  const plan = challengeText({ plan: "1. Do it\n2. Ship it" });
  assert.match(plan, /<plan>\n1\. Do it\n2\. Ship it\n<\/plan>/);
});

test("sends back only what the person picked, with their notes", () => {
  const r = round({
    findings: [
      { ...finding("blocker", "No deadline"), where: "3 Retries", quote: "retried", evidence: [{ file: "src/jobs.py", line: 112 }], suggestion: "Add one" },
      finding("minor", "Vague"),
      finding("question", "Visible?"),
    ],
    picks: { 1: "send", 2: "skip", 3: "send" },
    notes: { 1: " 10 minutes ", 2: "ignored" },
  });
  assert.deepEqual(picked(r).map((p) => p.n), [1, 3]);
  const text = sendText({ file: "docs/spec.md" }, r);
  assert.match(text, /your spec `docs\/spec\.md`/);
  assert.match(text, /1\. \[blocker\] No deadline \(3 Retries\)\n {3}It says: “retried”/);
  assert.match(text, /See src\/jobs\.py:112\./);
  assert.match(text, /The person adds: 10 minutes\n/);
  assert.match(text, /2\. \[question\] Visible\?/);
  assert.doesNotMatch(text, /Vague|ignored/);
  assert.match(text, /one more, which doesn't count/);
  assert.match(text, /Don't start building yet/);
  assert.match(sendText({ plan: "x" }, r), /your plan.*\n[\s\S]*show it again/);
});
