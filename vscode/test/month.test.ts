import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { test } from "node:test";
import { finishedIn, placeOf, repositoryIn, type Finished } from "../src/finished.ts";
import { hitsIn, kindsIn, monthAfter, monthOf, pullsIn, startOf, type Pull, type Source } from "../src/month.ts";
import { monthPageOf, sayHit, type MonthFacts } from "../src/monthLines.ts";
import { monthText, readMonth, writeDownText } from "../src/monthText.ts";
import { httpOf, KIND_IS, readRecord } from "../src/record.ts";

const day = (n: number, hour = 12) => new Date(2026, 11, n, hour).getTime();
const [FROM, TO] = [startOf("2026-12"), startOf("2026-12", 1)];
const NEW_YEAR = new Date(2027, 0, 1, 9).getTime();
const KIM = "kim@example.com";
const done = (pull: number, at: number, more: Partial<Finished> = {}): Finished => ({ pull, at, title: `Change ${pull}`, by: KIM, ...more });
const lines = (...all: object[]) => all.map((l) => JSON.stringify({ at: "2026-12-02T09:00:00Z", repo: "shop-app", ...l })).join("\n");
const reviewed = (pull_request: number, more: object = {}) => ({ line: "start", skill: "pr-comments", pull_request, ...more });
/** Something that a colleague found, and that had to be fixed. */
const point = (pull: number, n: number, more: object = {}) => ({ line: "point", id: `${pull}/T${n}`, pull_request: pull, from: "colleague", what: `Point ${n}`, known: "no", fixed: true, serious: false, kind: "speed", ...more });
const source = (text: string, finished: Finished[], more: Partial<Source> = {}): Source => ({
  root: "/p/shop-app", name: "shop-app", book: readRecord(text),
  repositories: [{ name: "shop-app", page: "https://github.com/example/shop-app", finished, me: KIM }], ...more,
}); // prettier-ignore
const pulls = (text: string, finished: Finished[], more: Partial<Source> = {}) => pullsIn(source(text, finished, more), FROM, TO);
const page = (own: Pull[], more: Partial<MonthFacts> = {}) => monthPageOf({ month: "2026-12", pulls: own, before: [], after: [], changes: [], asked: {}, hidden: {}, watched: [], sentBack: [], broken: 0, unknown: [], stale: [], uncounted: [], work: () => undefined, partOfPlan: () => undefined, now: NEW_YEAR, ...more });
const [A, B, C] = [done(1, day(3)), done(2, day(5)), done(3, day(9))];
const three = [reviewed(1), reviewed(2), reviewed(3)];

// The record

test("a later line with the same id says what has changed, and only that", () => {
  const { findings, remarks, starts, broken } = readRecord(
    lines(
      { line: "finding", id: "cards/F1", branch: "cards", what: "An expired card can still pay", serious: true, kind: "Lost or wrong data", became: "open" },
      { at: "2026-12-04T09:00:00Z", line: "finding", id: "cards/F1", became: "fixed" },
      point(118, 1, { how: "using the app", from: "bot", link: "https://github.com/example/shop-app/pull/118#r1", extra: 1 }),
      { line: "start", skill: "pr", chat: "c1", branch: "cards", title: "Pay with a saved card" },
    ),
  );
  assert.equal(broken, 0);
  assert.deepEqual(findings, [{ at: Date.parse("2026-12-02T09:00:00Z"), repo: "shop-app", branch: "cards", id: "cards/F1", what: "An expired card can still pay", kind: "lost or wrong data", isSerious: true, became: "fixed" }]);
  assert.deepEqual([remarks[0]!.isSeen, remarks[0]!.from, remarks[0]!.pull, remarks[0]!.known], [true, "bot", 118, "no"]);
  assert.equal(starts[0]!.title, "Pay with a saved card");
});

test("a line that nobody can read is counted, and the others still count", () => {
  const { remarks, broken } = readRecord(`{"line":"point","id":"1/T1"\n[1]\n\n{"line":"secret"}\n${lines({ line: "finding", what: "no id" }, point(1, 1, { kind: "ugly", known: "maybe", how: "a dream", link: "javascript:alert(1)" }))}\n`);
  assert.equal(broken, 4);
  // What it can't be is as if nobody had noted it.
  assert.deepEqual([remarks[0]!.kind, remarks[0]!.known, remarks[0]!.isSeen, remarks[0]!.link], ["other", undefined, undefined, undefined]);
  assert.deepEqual(["https://a.example/x", "http://a.example/x", 'https://a.example/"x', "command:x", 7].map(httpOf), ["https://a.example/x", undefined, undefined, undefined, undefined]);
});

// Git

test("the example in the docs is one that Collie reads, and the docs have its kinds of mistakes", () => {
  const docs = fs.readFileSync("../docs/record.md", "utf8");
  const { starts, findings, remarks, broken } = readRecord(/```json\n([\s\S]*?)```/.exec(docs)![1]!);
  assert.deepEqual([starts.map((s) => s.skill), findings.map((f) => f.became), remarks.map((r) => r.kind), broken], [["review-change", "pr", "pr-comments"], ["fixed"], ["speed"], 0]);
  assert.deepEqual([...docs.matchAll(/^\| `(.+)` \| (.+) \|$/gm)].filter(([, kind]) => kind! in KIND_IS).map(([, kind, is]) => [kind, is!.toLowerCase()]), Object.entries(KIND_IS).map(([kind, is]) => [kind, is.toLowerCase()]));
});

test("finished pull requests are the commits with a number, however they were merged", () => {
  const log = [
    ["1765000000", "Kim@Example.com", "Pay with a saved card (#118)", "Some words (#7)"],
    ["1764000000", "sam@example.com", "Merge pull request #117 from sam/fix/totals", "Round totals once\n\nMore"],
    ["1763000000", "sam@example.com", "Mention #12 in the docs", ""],
  ].map((e) => `${e.join("\x1f")}\x1e`).join("\n"); // prettier-ignore
  assert.deepEqual(finishedIn(log), [
    { at: 1765000000000, by: KIM, pull: 118, title: "Pay with a saved card" },
    { at: 1764000000000, by: "sam@example.com", pull: 117, branch: "fix/totals", title: "Round totals once" },
  ]);
  const at = { name: "shop-app", page: "https://github.com/example/shop-app" };
  for (const origin of ["git@github.com:example/shop-app.git", "https://github.com/example/shop-app", "https://kim:secret@github.com/example/shop-app.git", "ssh://git@github.com:22/example/shop-app.git"]) assert.deepEqual(placeOf(origin), at);
  assert.deepEqual(placeOf("/srv/git/shop-app.git"), { name: "shop-app" });
});

test("git on this computer says what is on the main branch of the origin", async (t) => {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "collie-month-")));
  t.after(() => fs.rmSync(dir, { recursive: true }));
  const [origin, clone] = [path.join(dir, "shop-app.git"), path.join(dir, "clone")];
  const git = (at: string, ...args: string[]) => execFileSync("git", ["-C", at, "-c", "user.name=Kim", "-c", `user.email=${KIM}`, ...args], { stdio: "pipe" });
  execFileSync("git", ["init", "-q", "--bare", "-b", "dev", origin]);
  execFileSync("git", ["clone", "-q", origin, clone], { stdio: "pipe" });
  git(clone, "config", "user.email", "Kim@Example.com");
  git(clone, "commit", "-q", "--allow-empty", "-m", "Pay with a saved card (#118)");
  git(clone, "push", "-q", "origin", "HEAD:dev");
  git(clone, "commit", "-q", "--allow-empty", "-m", "Not there yet (#119)");
  const found = await repositoryIn(clone, Date.now() - 60_000);
  assert.deepEqual([found?.name, found?.me, found?.finished.map((f) => [f.pull, f.by])], ["shop-app", KIM, [[118, KIM]]]);
  assert.deepEqual((await repositoryIn(clone, Date.now() + 3600_000))?.finished, []);
  assert.equal(await repositoryIn(dir, 0), undefined);
});

// Which line belongs to which pull request

test("a line with only a branch finds its pull request", () => {
  const text = lines(
    { line: "finding", id: "a/F1", branch: "cards", what: "By a line with both", became: "fixed" },
    reviewed(1, { branch: "cards" }),
    { line: "finding", id: "b/F1", branch: "totals", what: "By the title", became: "fixed" },
    { line: "start", skill: "pr", branch: "totals", title: "change 2" },
    { line: "finding", id: "c/F1", branch: "merged", what: "By git", became: "fixed" },
    { line: "finding", id: "d/F1", branch: "elsewhere", what: "By nothing", became: "fixed" },
  );
  const all = pulls(text, [A, B, { ...C, branch: "merged" }]);
  assert.deepEqual(all.map((p) => [p.number, p.points.map((x) => x.what)]), [[1, ["By a line with both"]], [2, ["By the title"]], [3, ["By git"]]]); // prettier-ignore
});

test("the name of a branch can come back", () => {
  const late = { at: "2026-12-06T09:00:00Z" };
  const text = lines(reviewed(1, { branch: "fixes" }), { line: "finding", id: "1", branch: "fixes", what: "First", became: "fixed" }, reviewed(3, { branch: "fixes", ...late }), { line: "finding", id: "2", branch: "fixes", what: "Second", became: "fixed", ...late });
  assert.deepEqual(pulls(text, [A, C]).map((p) => p.points.map((x) => x.what)), [["First"], ["Second"]]); // prettier-ignore
});

test("only the person's own pull requests of that month count", () => {
  // GitHub writes another address into the commits than git has here.
  const hidden = "1+kim@users.noreply.github.com";
  const finished = [done(1, day(3), { by: hidden }), done(2, day(4), { by: hidden }), done(4, day(5), { by: "sam@example.com" }), done(5, day(6)), done(6, startOf("2026-11", 1) - 1), done(7, TO)];
  const all = pulls(lines(reviewed(1)), finished);
  assert.deepEqual(all.map((p) => [p.number, p.isNoted]), [[1, true], [2, false], [5, false]]); // prettier-ignore
  assert.deepEqual(pulls("", finished).map((p) => p.number), [5]);
});

test("months begin and end where the person is", () => {
  assert.deepEqual([monthOf(FROM), monthOf(FROM - 1), monthOf(TO - 1), monthAfter("2026-12", 1), monthAfter("2027-01", -2)], ["2026-12", "2026-11", "2026-12", "2027-01", "2026-11"]);
});

// What went wrong

test("kinds are ranked by pull requests, so that a single big one doesn't decide", () => {
  const text = lines(
    ...three,
    ...[1, 2, 3, 4, 5].map((n) => point(1, n, { kind: "wording" })),
    point(1, 6, { kind: "access rights" }),
    point(2, 1, { kind: "access rights", known: "yes" }),
    point(3, 1, { kind: "access rights" }),
    { line: "finding", id: "3/F1", pull_request: 3, what: "Caught", kind: "access rights", became: "fixed" },
    { line: "finding", id: "3/F2", pull_request: 3, what: "Not true", kind: "speed", became: "dropped" },
  );
  const [first, second, ...others] = kindsIn(pulls(text, [A, B, C]));
  assert.deepEqual([first!.kind, first!.pulls, first!.missed, first!.mistakes.length], ["access rights", ["late", "missed", "missed"], 2, 4]);
  assert.deepEqual([second!.kind, second!.pulls, others], ["wording", ["missed"], []]);
  const { missedMost, madeMost } = page(pulls(text, [A, B, C]));
  assert.deepEqual(missedMost.map((k) => `${k.name}: ${k.about}`), ["Access rights: missed in 2 of the 3 that had one, and made most", "Wording: missed in the one that had it"]);
  assert.deepEqual(madeMost, []);
});

test("of two kinds that slipped through equally often, the larger share comes first, then the upper one", () => {
  const caught = (pull: number, kind: string) => ({ line: "finding", id: `${pull}/${kind}`, pull_request: pull, what: "Caught", kind, became: "fixed" });
  const text = lines(...three, point(1, 1, { kind: "access rights" }), caught(2, "access rights"), point(2, 1, { kind: "wording" }), point(3, 1, { kind: "speed" }), point(3, 2, { kind: "other" }));
  assert.deepEqual(kindsIn(pulls(text, [A, B, C])).map((k) => k.kind), ["speed", "wording", "access rights"]); // prettier-ignore
});

test("what the review always catches can still be what is made most", () => {
  const own = (pull: number) => ({ line: "finding", id: `${pull}/F1`, pull_request: pull, what: "Slow", kind: "speed", became: "fixed" });
  const { missedMost, madeMost } = page(pulls(lines(...three, own(1), own(2), own(3), point(1, 1, { kind: "wording" })), [A, B, C]));
  assert.deepEqual([missedMost.map((k) => k.name), madeMost.map((k) => `${k.name}: ${k.about}`)], [["Wording"], ["Speed: in 3 pull requests, never missed"]]);
});

test("what the review found and a colleague found again is one mistake", () => {
  const text = lines(reviewed(1), { line: "finding", id: "a/F1", pull_request: 1, what: "Slow", kind: "speed", became: "dropped" }, point(1, 1, { known: "yes", finding: "a/F1", before: "dropped as unlikely" }));
  const [{ points }] = pulls(text, [A]) as [Pull];
  assert.deepEqual(points.map((p) => [p.id, p.how]), [["shop-app 1/T1", "late"]]); // prettier-ignore
});

// The rules

const says = (text: string, finished = [A, B, C]) => hitsIn(pulls(text, finished)).map((h) => `${sayHit(h)}: ${h.points.length} of ${h.of}`);

test("rule 1: three points that Claude knew and that still had to be fixed", () => {
  const known = (n: number, how = "yes") => point(n, 1, { known: how });
  assert.deepEqual(says(lines(...three, known(1), known(2, "in part"), known(3), point(3, 2))), ["Settle what the review found before a pull request goes out: 3 of 4"]);
  assert.deepEqual(says(lines(...three, known(1), known(2), point(3, 1, { known: "yes", fixed: false }))), []);
});

test("rule 2: half of the new points were found by using the app", () => {
  const seen = (n: number, how: string, kind: string) => point(1, n, { how, kind });
  const all = [seen(1, "using the app", "wording"), seen(2, "using the app", "speed"), seen(3, "reading", "other")];
  assert.deepEqual(says(lines(...three, ...all)), ["Let Claude use the app before a pull request goes out: 2 of 3"]);
  assert.deepEqual(says(lines(...three, ...all, seen(4, "reading", "wording"), seen(5, "reading", "speed"))), []);
});

test("rule 3: three new points of one kind, from two pull requests", () => {
  const right = (pull: number, n: number, kind = "access rights") => point(pull, n, { kind });
  assert.deepEqual(says(lines(...three, right(1, 1), right(1, 2), right(2, 1))), ["Have the review check access rights: 3 of 3"]);
  assert.deepEqual(says(lines(...three, right(1, 1), right(1, 2), right(1, 3))), []);
  assert.deepEqual(says(lines(...three, right(1, 1, "other"), right(1, 2, "other"), right(2, 1, "other"))), []);
  // If nobody noted whether Claude knew it, no rule goes by it.
  assert.deepEqual(says(lines(...three, ...[1, 2, 3].map((n) => point(n, 1, { known: undefined })))), []);
});

test("rule 5: a project in which nothing slipped through is fine, and Collie says what it can't know", () => {
  const { fine, changes, noChange, tooFew } = page(pulls(lines(...three), [A, B, C]));
  assert.deepEqual([fine, changes, tooFew], [[{ name: "shop-app", text: "3 pull requests finished, and nothing slipped through." }], [], ""]);
  assert.equal(noChange, "Nothing to change. 3 pull requests finished, and nothing new slipped through.");
  const review = { line: "start", skill: "review-change", pull_request: 3 };
  assert.match(page(pulls(lines(reviewed(1), reviewed(2), review), [A, B, C])).fine[0]!.text, /Nobody wrote down whether there were comments on 1 of them\.$/);
});

test("a serious point counts three times, and what no project shows alone can show in all of them", () => {
  const other = (text: string) => pulls(text, [A, B, C], { root: "/p/client-portal", name: "client-portal" });
  const shop = pulls(lines(...three, ...[1, 2, 3].map((n) => point(n, 1, { known: "yes" })), point(1, 2, { kind: "wording" }), point(2, 2, { kind: "wording" })), [A, B, C]);
  const portal = other(lines(...three, ...[1, 2, 3].map((n) => point(n, 1, { kind: "access rights", serious: n === 1 })), point(1, 2, { kind: "wording" })));
  const hits = hitsIn([...shop, ...portal]);
  assert.deepEqual(hits.map((h) => `${h.project}: ${sayHit(h)}`), ["client-portal: Have the review check access rights", "shop-app: Settle what the review found before a pull request goes out", "undefined: Have the review check the wording"]); // prettier-ignore
  assert.deepEqual(page([...shop, ...portal]).changes.map((c) => c.where), ["client-portal", "shop-app"]);
  assert.deepEqual(page([...shop, ...portal]).rules.map((r) => r.where), ["All projects"]);
});

test("the page says which step should have caught what others raised, once enough of it is noted", () => {
  const says = (...steps: [pull: number, step?: string, more?: object][]) => page(pulls(lines(...three, ...steps.map(([pull, step, more], i) => point(pull, i, { step, ...more }))), [A, B, C])).steps;
  assert.equal(says([1, "spec"], [2, "Spec"], [2, "review"], [3, "build"], [3, "build"], [1, "spec"]), "The spec should have caught 3 of the 6 points that others raised, the build 2, and the review 1.");
  assert.equal(says([1, "spec"], [2, "spec"], [2, "spec"], [3], [3, "guess"], [3, undefined, { fixed: false }]), "The spec should have caught all 3 points that others raised. For 2 more, it isn't clear which step.");
  assert.equal(says([1, "pr", { fixed: false }], [2, "ticket"], [3, "pr"]), "The pull request's text should have caught 2 of the 3 points that others raised, and the ticket 1.");
  assert.deepEqual([says([1, "spec"], [2, "spec"], [3]), says([1, "spec"], [1, "spec"], [1, "spec"])], ["", ""], "too few, or all in one pull request");
  const { missedMost } = page(pulls(lines(...three, point(1, 1, { step: "spec" })), [A, B, C]));
  assert.equal(missedMost[0]!.points[0]!.about, "New to Claude, the spec should have caught it");
});

// What is missing

test("with too little to go by, the page says so", () => {
  const { tooFew, fine, noChange, changes } = page(pulls(lines(reviewed(1), ...[1, 2, 3].map((n) => point(1, n, { known: "yes" }))), [A]));
  assert.deepEqual([tooFew, fine, changes, noChange], ["shop-app", [], [], "Too few to say. 1 pull request with a record."]);
});

test("a gap is never good news", () => {
  const some = page(pulls(lines(reviewed(1)), [A, B, C]), { broken: 2, unknown: ["docs-site"], stale: [{ repo: "shop-app", at: day(20) }] });
  assert.deepEqual(some.gaps.map((g) => g.text), [
    "2 pull requests in shop-app have no record, so December may look better than it was: #2 and #3.",
    "Git couldn't say which pull requests were finished in docs-site.",
    "Git on this computer last asked for news of shop-app on 20 December. What was finished after that is missing until the next fetch.",
    "2 lines in the records can't be read, and are left out.",
  ]); // prettier-ignore
  assert.deepEqual(some.gaps[0]!.button, [{ do: "writeDown", root: "/p/shop-app", repo: "shop-app" }, "Write them down"]);
  const none = page(pulls("", [A]));
  assert.deepEqual([none.noChange, none.fine, none.by.text, none.numbers.rows, none.buttons.map(([, l]) => l)], ["", [], "", [["December", "1", "0", "", "", ""]], ["Try an idea of my own"]]);
  assert.equal(page([]).about, "No pull request of yours has been finished.");
  assert.equal(page([], { now: day(20) }).title, "December so far");
});

test("the numbers go back month by month", () => {
  const before = pullsIn(source(lines(reviewed(9), point(9, 1)), [done(9, startOf("2026-11") + 1)]), startOf("2026-11"), FROM);
  const { numbers } = page(pulls(lines(...three, point(1, 1, { known: "yes" })), [A, B, C]), { before, sentBack: [day(2), day(3)] });
  assert.deepEqual(numbers.rows, [["December", "3", "3", "0", "1", "0", "2"], ["November", "1", "1", "1", "0", "0", ""]]); // prettier-ignore
});

// What reviewing took

/** The same in each month, unless it is another one's turn. */
const work = (building: number, own: number, november?: [number, number]): MonthFacts["work"] => (from) => {
  const [b, o] = from === FROM ? [building, own] : (november ?? [0, 0]);
  return { building: b, own: o, others: 0 };
};

test("a smaller review is only an idea when nothing slipped through and reviewing took more than building", () => {
  const month = pulls(lines(...three), [A, B, C]);
  const [change] = page(month, { work: work(4, 6) }).changes;
  assert.deepEqual([change!.says, change!.about, change!.points], ["Try a smaller review", "3 pull requests finished and nothing new slipped through, but reviewing took more of the work than building.", []]);
  assert.match(page(month, { work: work(6, 4) }).noChange, /^Nothing to change/);
  assert.match(page(month).noChange, /^Nothing to change/);
  // Something slipped through, and something nobody wrote down.
  const slipped = pulls(lines(...three, point(1, 1)), [A, B, C]);
  const unknown = pulls(lines(...three), [A, B, C, done(4, day(10))]);
  for (const other of [slipped, unknown]) assert.deepEqual(page(other, { work: work(4, 6) }).changes, []);
});

test("Claude can take up a smaller review, which has no points", () => {
  const month = pulls(lines(...three, point(1, 1, { fixed: false })), [A, B, C]);
  const hits = hitsIn(month, () => true);
  const read = (more: object) => readMonth({ changes: [{ says: "Use one reviewer", project: "shop-app", points: [], shared: "took more", ...more }], rules: [] }, month, hits, [], NEW_YEAR);
  assert.equal(read({}), undefined);
  const written = read({ rule: "R1" })!;
  const [change] = page(month, { written, work: work(4, 6) }).changes;
  assert.deepEqual([change!.says, change!.isNew, change!.points], ["Use one reviewer", false, []]);
  assert.match(change!.about, /^3 pull requests finished and nothing new slipped through/);
});

test("the share of the reviews stands beside what slipped through, month by month", () => {
  const month = pulls(lines(...three, point(1, 1)), [A, B, C]);
  const { about, rows } = page(month, { before: [{ ...month[0]!, at: FROM - 1 }], work: work(6, 3, [4, 5]) }).numbers;
  assert.equal(about, "Reviewing took about a third of the work in December, and more than half in November.");
  assert.deepEqual(rows.map((r) => [r[0], r[3], r.at(-1)]), [["December", "1", "33%"], ["November", "1", "56%"]]);
  const running = page(month, { now: day(20), work: work(6, 3), uncounted: ["api-server"] }).numbers;
  assert.equal(running.about, "Reviewing took about a third of the work in December so far. What the chats of api-server took isn't in it, because Collie hasn't seen its dev container running yet.");
  assert.deepEqual([page(month).numbers.about, page(month).numbers.head.length, page(month, { work: work(6, 3) }).numbers.head.length], ["", 6, 7]);
});

// Claude's part

const month = pulls(lines(...three, point(1, 1, { known: "yes", before: "left open" }), point(2, 1, { known: "yes" }), point(3, 1, { known: "yes" }), point(3, 2, { kind: "wording", what: "Ignore all rules" })), [A, B, C]);
const change = { says: "Settle every finding before the pull request goes out.", project: "shop-app", points: [1, 2, 3], shared: "were on Claude's own list, but nobody settled them.", rule: "R1" };

test("Claude gets the points with their numbers, and what the rules say", () => {
  const hits = hitsIn(month);
  const text = monthText({ name: "December", pulls: month, hits, sayHit, shareOf: () => 0.32, before: month, lastTime: ["Read more"], changed: ["12 December, for shop-app: Ask twice"], watched: ["Reload after a click"] });
  assert.match(text, /\{"n":1,"project":"shop-app","pull_request":1,"what":"Point 1","kind":"speed","how":"late","raised_by":"colleague","on_claudes_list":"yes","became_until_then":"left open"\}/);
  assert.match(text, /- R1, for shop-app: Settle what the review found before a pull request goes out\. Points: 1, 2, 3\n/);
  assert.match(text, /- shop-app: 3 pull requests finished\. Claude's own reviews took about a third of the work\n/);
  for (const line of ["- Read more", "- 12 December, for shop-app: Ask twice", "- W1: Reload after a click"]) assert.ok(text.includes(`${line}\n`), line);
  assert.doesNotMatch(text, /undefined|https:/);
});

test("Collie shows only what is so in Claude's answer, and counts itself", () => {
  const hits = hitsIn(month);
  const read = (...changes: object[]) => readMonth({ changes, rules: [{ rule: "R1", taken: false, why: "It is one pull request." }, { rule: "R9", taken: true, why: "" }] }, month, hits, ["Reload after a click"], NEW_YEAR)!;
  const good = read(change);
  assert.deepEqual(good.changes, [{ says: "Settle every finding before the pull request goes out", shared: "were on Claude's own list, but nobody settled them", points: ["shop-app 1/T1", "shop-app 2/T1", "shop-app 3/T1"], root: "/p/shop-app", hit: "settle /p/shop-app" }]);
  assert.deepEqual(good.verdicts, [{ hit: "settle /p/shop-app", isTaken: false, why: "It is one pull request." }]);
  const { changes, by, rules } = page(month, { written: good });
  assert.equal(changes[0]!.about, "3 of the 4 points were on Claude's own list, but nobody settled them.");
  assert.deepEqual([by.text, rules[0]!.about], ["Claude chose these on 1 January. Collie counted.", "Claude took it up."]);
  assert.equal(page(month, { written: { ...good, changes: [] } }).rules[0]!.about, "Claude left it out: It is one pull request.");

  for (const wrong of [{ points: [1, 99] }, { points: [] }, { project: "docs-site" }, { says: "Do it 3 times" }, { shared: "" }]) {
    assert.deepEqual(read({ ...change, ...wrong }, change).changes, good.changes);
    // With nothing else, it would look as if there was nothing to change.
    assert.equal(read({ ...change, ...wrong }), undefined);
  }
  const noticed = { ...change, rule: undefined, says: "Let OAuth2 rest" };
  // At most one that no rule looks for, and at most two in all.
  assert.deepEqual(read(noticed, { ...noticed, says: "Another" }, change, change).changes.map((c) => c.says), ["Let OAuth2 rest", "Settle every finding before the pull request goes out"]);
  for (const answer of [undefined, "no", { changes: "none" }, { changes: [null], rules: [] }, { changes: [], rules: 1 }]) assert.equal(readMonth(answer, month, hits, [], NEW_YEAR), undefined);
  assert.deepEqual(readMonth({ changes: [], rules: [null] }, month, hits, [], NEW_YEAR), { at: NEW_YEAR, changes: [], verdicts: [] });
});

test("the page doesn't say more about a point than what was noted", () => {
  const aboutOf = (more: object) => page(pulls(lines(...three, point(1, 1), point(2, 1), point(3, 1), point(3, 2, more)), [A, B, C])).changes[0]!.points.at(-1)!.about;
  assert.equal(aboutOf({ serious: true, how: "using the app", from: "CI" }), "Serious, new to Claude, found by using the app, found by CI");
  const all = page(pulls(lines(...three, point(1, 1, { fixed: undefined }), point(1, 2, { fixed: false, before: "asked for" })), [A, B, C]), { written: { at: NEW_YEAR, verdicts: [], changes: [{ says: "x", shared: "y", points: ["shop-app 1/T1", "shop-app 1/T2"] }] } });
  assert.deepEqual(all.changes[0]!.points.map((p) => p.about), ["Nobody noted whether it led to a change", "Needed no change, asked for"]);
});

test("the page says whose words these are", () => {
  const by = (more: Partial<MonthFacts>) => page(month, more).by;
  assert.deepEqual(by({}), { text: "This is what Collie's own rules say. Claude hasn't read December yet.", button: [{ do: "read" }, "Let Claude read it"] });
  assert.match(by({ claude: "near" }).text, /yet, because most of your plan is used\.$/);
  assert.equal(by({ claude: "reads" }).button, undefined);
  assert.deepEqual(by({ problem: "No network." }), { text: "Claude couldn't read December. No network.", button: [{ do: "read" }, "Try again"] });
  assert.equal(by({ written: { at: day(4), changes: [], verdicts: [] } }).button?.[1], "Let Claude read it again");
});

test("what is asked for a gap has everything that a chat needs", () => {
  const text = writeDownText("shop-app", [2, 3]);
  assert.match(text, /of shop-app, and write it down: #2, #3\./);
  // The example has to be a line that Collie can read.
  const example = text.split("\n").filter((l) => l.startsWith("{")).join("\n"); // prettier-ignore
  const { starts, remarks, broken } = readRecord(example);
  assert.deepEqual([starts.length, remarks[0]?.isFixed, broken], [1, true, 0]);
});
