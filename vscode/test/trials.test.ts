import assert from "node:assert/strict";
import { test } from "node:test";
import type { Finished } from "../src/finished.ts";
import { hitsIn, pullsIn, startOf, type Pull } from "../src/month.ts";
import { monthPageOf, type MonthFacts } from "../src/monthLines.ts";
import { idOfWatch, readMonth } from "../src/monthText.ts";
import { readRecord } from "../src/record.ts";
import { trialCard, triedRows, type Effort } from "../src/trialLines.ts";
import { dropText, itsTurnText, testOneText, testText, tryText } from "../src/trialText.ts";
import { casesFor, changesIn, idOfChange, suggestionOf, trialIn, type Change, type Choice } from "../src/trials.ts";

/** A day of December 2026, or of a month before or after it. */
const day = (n: number, month = 12) => new Date(2026, month - 1, n, 12).getTime();
const at = (n: number, month?: number) => new Date(day(n, month)).toISOString();
const NEW_YEAR = new Date(2027, 0, 1, 9).getTime();

const ID = "small-reviewers-2026-11";
const big = (more: object = {}) => ({ at: at(1), line: "change", id: ID, what: "Three small reviewers", size: "big", better: "left open", old: "before/x", ...more });
const small = (more: object = {}) => ({ at: at(12), line: "change", id: "access-2026-12", what: "The review asks who may open a page", size: "small", better: "access rights", ...more });
const point = (pull: number, on: number, more: object = {}) => ({ at: at(on), line: "point", id: `${pull}/T1`, pull_request: pull, what: `Point of ${pull}`, known: "no", fixed: true, serious: false, kind: "access rights", ...more });
const late = (pull: number, on: number) => point(pull, on, { known: "yes", kind: "speed" });
const fine = (pull: number, on: number) => ({ at: at(on), line: "start", skill: "pr-comments", pull_request: pull });
const tested = (found_more: string, more: object = {}) => ({ at: at(28), line: "test", id: `t${found_more}`, change: ID, found_more, ...more });

/** Each pull request is finished on the day of its number, and those above 100 in November. */
const bookOf = (...lines: object[]) => readRecord(lines.map((l) => JSON.stringify({ repo: "shop-app", ...l })).join("\n"));
function world(lines: object[], choices: Record<string, Choice> = {}): { changes: Change[]; pulls: Pull[] } {
  const book = bookOf(...lines);
  const numbers = [...new Set([...book.starts, ...book.remarks].map((l) => l.pull!))];
  const finished = numbers.map((pull): Finished => ({ pull, at: pull > 100 ? day(pull - 100, 11) : day(pull), title: `Change ${pull}`, by: "kim@example.com" }));
  const source = { root: "/p/shop-app", name: "shop-app", book, repositories: [{ name: "shop-app", finished, me: "kim@example.com" }] };
  return { changes: changesIn([source], (id) => choices[id]), pulls: pullsIn(source, 0, Infinity) };
}
/** Nobody knows what the chats took. */
const NOTHING: Effort = { work: () => undefined, partOfPlan: () => undefined };
const cardOf = (lines: object[], now = NEW_YEAR, choice?: Choice, effort = NOTHING) => {
  const { changes, pulls } = world(lines, choice && { [ID]: choice });
  return trialCard(changes, pulls, effort, now);
};
const five = [fine(2, 2), fine(3, 3), fine(4, 4), fine(5, 5), fine(6, 6)];
const before = [late(120, 1), late(121, 1), late(122, 1), late(123, 1), fine(124, 1)];

test("a change has the day on which it was made, and not the one on which it was planned", () => {
  const { shifts, tests, broken } = bookOf(big({ became: "waits" }), { at: at(9), line: "change", id: ID, became: "made" }, { at: at(20), line: "change", id: ID, became: "undone" }, small(), tested("old"), { line: "test" });
  assert.deepEqual(shifts.map((s) => [s.id, s.at, s.madeAt, s.undoneAt]), [[ID, day(1), day(9), day(20)], ["access-2026-12", day(12), day(12), undefined]]);
  assert.deepEqual([tests.map((t) => [t.change, t.foundMore]), broken], [[[ID, "old"]], 1]);
  const [again] = bookOf(big(), { at: at(5), line: "change", id: ID, became: "undone" }, { at: at(7), line: "change", id: ID, became: "made" }).shifts;
  assert.deepEqual([again!.madeAt, again!.undoneAt], [day(7), undefined]);
});

// A big change

test("a big change is on trial until the next page, beside the five pull requests before", () => {
  const lines = [...before, late(119, 1), big(), fine(2, 2), late(3, 3)];
  const running = cardOf(lines, day(20))!;
  assert.deepEqual([running.heading, running.isDue, running.buttons.map(([, label]) => label)], ["On trial", false, ["Test it", "Drop"]]);
  assert.equal(running.about, "On trial since 1 December. 2 pull requests finished so far. You decide on 1 January.");
  assert.equal(running.better, "Something that Claude knew about was left open in 1 of the 2 since then, and in 4 of the 5 before.");
  const due = cardOf(lines)!;
  assert.deepEqual([due.heading, due.isDue, due.where], ["Decide today", true, "shop-app"]);
  assert.match(due.cost, /^A test takes roughly 12 to 30% of the five hours of your plan\./);
});

test("what fits first is suggested", () => {
  const cases: [what: string, lines: object[], choice?: Choice][] = [
    ["Drop", [...before, big(), fine(2, 2), tested("old")]],
    ["One more month", [...before, big(), fine(2, 2)]],
    ["Test it", [...before, big(), fine(2, 2)], { hasMore: true }],
    ["Test it", [...before, big(), ...five]],
    ["Keep", [...before, big(), ...five, tested("same")]],
    ["Keep", [...before, big(), ...five.slice(1), late(7, 7), tested("new")]],
    ["Drop", [late(120, 1), fine(121, 1), fine(122, 1), big(), ...five.slice(1), late(7, 7), late(8, 8), tested("same")]],
    // Nobody can count these well enough, so the test decides.
    ["Keep", [...before, big({ better: "access rights" }), ...five, tested("new")]],
    ["Drop", [point(120, 1), point(121, 1), big({ better: "access rights" }), ...five, tested("same")]],
    ["Keep", [big({ better: "less to read" }), ...five, tested("new")]],
  ];
  for (const [label, lines, choice] of cases) {
    // One more month ends a month later.
    const card = cardOf(lines, choice ? startOf("2027-02") : NEW_YEAR, choice)!;
    assert.equal(card.buttons[0]![1], label, JSON.stringify(lines.at(-1)));
    assert.equal(card.buttons.some(([, l]) => l === "One more month"), !choice, label);
  }
  assert.equal(cardOf([...before, big(), fine(2, 2)])!.suggestion, "Too early to tell: only 1 of the 5 pull requests that it takes is finished. Suggestion: one more month.");
  assert.equal(cardOf([...before, big(), tested("old")])!.suggestion, "The old way found more when both were tried. Suggestion: drop it.");
});

test("what slipped through can be tried the old way, and the page says what that found", () => {
  const run = (number: number) => [{ do: "runOld", id: ID, repo: "shop-app", number }, "Run the old way on it"];
  const slipped = (...lines: object[]) => cardOf([big(), fine(2, 2), ...lines])!.slipped;
  assert.equal(slipped(), undefined);
  const one = slipped(point(3, 3))!;
  assert.deepEqual([one.text, one.button, one.parts[0]!.text], ["One point slipped through, in #3. Nobody has checked yet whether the old way finds it.", run(3), ""]);
  assert.equal(slipped(point(3, 3), tested("same", { pull_request: 3 }))!.text, "One point slipped through, in #3. The old way doesn't find it either.");

  const two = [point(3, 3), point(4, 4), { ...point(4, 4), id: "4/T2" }];
  assert.deepEqual([slipped(...two)!.text, slipped(...two)!.button], ["3 points slipped through, in #3 and #4. Nobody has checked yet whether the old way finds them.", undefined]);
  const some = slipped(...two, tested("old", { pull_request: 4 }))!;
  assert.equal(some.text, "3 points slipped through, in #3 and #4. The old way finds what did in #4. Nobody has checked #3 yet.");
  assert.deepEqual(some.parts.map((p) => [p.text, p.button]), [["Nobody has checked yet whether the old way finds it.", run(3)], ["The old way finds them.", undefined]]);
});

test("a trial that should make reviewing less goes by its share of the work, beside what slipped through", () => {
  const less = big({ better: "reviewing" });
  const effort = (now: number, then: number): Effort => ({ ...NOTHING, work: (from) => ({ building: 100 - (from === day(1) ? now : then), own: from === day(1) ? now : then, others: 0 }) });
  const due = (lines: object[], now: number, then: number) => cardOf([...before, less, ...lines], NEW_YEAR, undefined, effort(now, then))!;
  assert.equal(due(five, 20, 45).better, "Reviewing took about a fifth of the work since then, and less than half in the month before. Nothing slipped through since then.");
  assert.doesNotMatch(due([...five, point(6, 6)], 20, 45).better, /Nothing slipped through/);
  const suggests = (...found: [now: number, then: number, more: string]) => /Suggestion: (.+)\.$/.exec(due([...five, tested(found[2])], found[0], found[1]).suggestion)![1];
  assert.deepEqual([suggests(20, 45, "same"), suggests(44, 45, "same"), suggests(20, 45, "old")], ["keep it", "drop it", "drop it"]);
  assert.equal(due(five, 20, 45).buttons[0]![1], "Test it");
  // Nobody knows the share, so only the test can tell.
  assert.equal(cardOf([...before, less, ...five, tested("new")])!.better, "It should see to it that reviewing takes less of the work.");
  const small = page(world([{ ...less, size: "small" }, ...five]), { work: effort(20, 45).work });
  assert.equal(small.tried[0]!.about, "Small change. Reviewing took about a fifth of the work since then, and less than half in the month before.");
});

test("the page says how much of the plan the last test took", () => {
  const cost = (percent: number | undefined, more: object = { chat: "c1" }) => cardOf([...before, big(), ...five, tested("new", more)], NEW_YEAR, undefined, { ...NOTHING, partOfPlan: (chat) => (chat === "c1" ? percent : undefined) })!.cost;
  assert.equal(cost(13.6), "The last test took at most 14% of the five hours of your plan. Another one only starts when you send it.");
  assert.equal(cost(0.4), "The last test took less than 1% of the five hours of your plan. Another one only starts when you send it.");
  assert.deepEqual([cost(undefined), cost(13, {})], ["", ""]);
});

test("only one is on trial at a time, in all projects", () => {
  const second = big({ at: at(5), id: "b", what: "Another model" });
  const { changes, pulls } = world([big(), second, small(), ...five]);
  const { trial, waiting } = trialIn(changes, pulls);
  assert.deepEqual([trial!.change.id, waiting.map((c) => c.id)], [ID, ["b"]]);
  assert.match(triedRows(changes, pulls, NOTHING.work).find((r) => r.says === "Another model")!.about, /Its own trial begins when the other one is decided/);

  // Its trial begins when the first one is decided.
  const decided = world([big(), second, ...five, fine(20, 20)], { [ID]: { decided: { how: "keep", at: day(18), result: "It got better." } } });
  const now = trialIn(decided.changes, decided.pulls);
  assert.deepEqual([now.trial!.change.id, now.trial!.from, now.trial!.pulls.map((p) => p.number), now.waiting], ["b", day(18), [20], []]);
  assert.equal(triedRows(decided.changes, decided.pulls, NOTHING.work).find((r) => r.says === "Three small reviewers")!.about, "Big change. It got better. You kept it on 18 December.");
});

test("a big one that waited gets its turn", () => {
  const waits = big({ id: "b", what: "Another model", became: "waits" });
  const busy = page(world([big(), waits]));
  assert.deepEqual([busy.trial?.says, busy.next], ["Three small reviewers", undefined]);
  assert.match(busy.tried.find((r) => r.says === "Another model")!.about, /It waits until you have decided about “Three small reviewers”/);
  const free = page(world([waits]));
  assert.deepEqual([free.trial, free.next], [undefined, { says: "Another model", where: "shop-app", button: [{ do: "itsTurn", id: "b" }, "Try it now"] }]);
  assert.match(itsTurnText(world([waits]).changes[0]!, [], "1 February"), /^Change how we work: Another model\.\n\nIt is a big change that waited .+\n[\s\S]*A big one is on trial until 1 February\./);
});

test("one that was dropped isn't forgotten until the old version is back", () => {
  const choice = { [ID]: { decided: { how: "drop" as const, at: day(30), result: "" } } };
  const rows = (...more: object[]) => { const w = world([big(), ...more], choice); return triedRows(w.changes, w.pulls, NOTHING.work)[0]!; }; // prettier-ignore
  assert.deepEqual([rows().about, rows().buttons], ["Big change. You dropped it on 30 December. The old version isn't back yet.", [[{ do: "putBack", id: ID }, "Put it back"]]]);
  assert.deepEqual([rows({ at: at(30), line: "change", id: ID, became: "undone" }).buttons], [[]]);
});

// A small change

test("a small change gets no trial, and the page says whether it still happens", () => {
  const lines = [point(115, 1), point(120, 1), point(3, 3), small(), point(14, 14), fine(15, 15)];
  const { trial, tried, missedMost } = page(world(lines));
  assert.equal(trial, undefined);
  assert.deepEqual([tried[0]!.day, tried[0]!.about], ["12 December", "Small change. The review missed it in shop-app once since then, and three times in the month before."]);
  assert.equal(missedMost[0]!.since, "The review has looked for this since 12 December. It missed it in shop-app once since then, and three times in the month before.");
  assert.equal(page(world([point(115, 1), point(3, 3), small(), fine(15, 15)])).missedMost[0]!.since, "The review has looked for this since 12 December. It hasn't missed it in shop-app since then. In the month before, that happened twice.");
  assert.equal(page(world([fine(3, 3), small({ better: "left open" }), fine(15, 15)])).tried[0]!.about, "Small change. Nothing was left open in shop-app since then. In the month before, it didn't happen either.");
  assert.equal(page(world([point(3, 3), small()])).tried[0]!.about, "Small change. Nothing was finished in shop-app since then, so nobody can tell yet.");
});

test("the person can say that a change is bigger or smaller than Claude thinks", () => {
  const w = (choices: Record<string, Choice>) => page(world([big(), small()], choices));
  assert.deepEqual(w({}).tried.map((r) => r.buttons.map(([, l]) => l)), [["Put it on trial"], ["It needs no trial"]]);
  assert.equal(w({ [ID]: { size: "small" } }).trial, undefined);
  assert.equal(w({ [ID]: { size: "small" }, "access-2026-12": { size: "big" } }).trial?.says, "The review asks who may open a page");
});

// What the page suggests

/** The page of December. */
function page({ changes, pulls }: { changes: Change[]; pulls: Pull[] }, more: Partial<MonthFacts> = {}) {
  const [from, to] = [startOf("2026-12"), startOf("2026-12", 1)];
  const of = (a: number, b: number) => pulls.filter((p) => p.at >= a && p.at < b);
  return monthPageOf({ month: "2026-12", pulls: of(from, to), before: of(0, from), after: of(to, Infinity), changes, asked: {}, hidden: {}, watched: [], sentBack: [], broken: 0, unknown: [], stale: [], uncounted: [], ...NOTHING, now: NEW_YEAR, ...more });
}
const three = [point(3, 3), point(4, 4), point(5, 5)];
const RULE = "shop-app-have-the-review-check-access-rights-2026-12";

test("a suggestion goes when the person doesn't want it now, and can come back", () => {
  const w = world(three);
  const { changes, noChange } = page(w);
  assert.deepEqual([changes[0]!.id, changes[0]!.buttons.map(([what]) => what.do)], [RULE, ["try", "notNow"]]);
  const hidden = page(w, { hidden: { [RULE]: day(31) } });
  assert.deepEqual([hidden.changes, hidden.noChange], [[], "Nothing else to change."]);
  assert.deepEqual([hidden.rules[0]!.about, hidden.rules[0]!.button![0]], ["You said not now on 31 December. 3 of the 3 points that slipped through are about access rights.", { do: "takeBack", id: RULE }]);
  assert.notEqual(noChange, "Nothing else to change.");
});

test("a suggestion says what came of it", () => {
  const w = (lines: object[], more?: Partial<MonthFacts>) => page(world([...three, ...lines]), more).changes[0];
  const own = { ...small(), id: RULE };
  assert.deepEqual([w([], { asked: { [RULE]: day(31) } })!.state, w([own])!.state, w([own])!.buttons], ["You opened a chat for this on 31 December. Nothing is changed yet.", "Changed on 12 December.", []]);
  assert.equal(w([{ ...own, size: "big", became: "waits" }])!.state, "This is a big change, and it waits for its turn.");
  // It was changed before, and it still happens. If it was changed after the last point, there is nothing to suggest.
  assert.equal(w([small({ at: at(4) })])!.state, "You have changed that already, on 4 December, and it still happens.");
  assert.equal(w([small()]), undefined);
  assert.match(page(world([...three, small()])).rules[0]!.about, /All of them are from before 12 December, when you changed that\.$/);
  // It counts for the project that it was made in.
  assert.equal(page(world([...three, small()].map((l) => (l.line === "change" ? { ...l, better: "speed" } : l)))).changes[0]!.state, "");
});

test("what Claude noticed can be looked for every month", () => {
  const w = world(three);
  const { pulls } = w;
  const answer = { changes: [{ says: "Reload after a click", project: "shop-app", points: [1, 2], shared: "were only on the screen" }], rules: [] };
  const read = (watched: string[], said: object = answer) => readMonth(said, pulls, hitsIn(pulls), watched, NEW_YEAR)!;
  const [card] = page(w, { written: read([]) }).changes;
  assert.deepEqual([card!.isNew, card!.buttons.map(([, l]) => l)], [true, ["Try this next", "Look for it every month", "Not now"]]);
  const watched = ["Reload after a click"];
  assert.equal(page(w, { written: read([]), watched }).changes[0]!.buttons[1]![1], "Stop looking for it");
  const last = (facts: Partial<MonthFacts>) => page(w, { watched, ...facts }).rules.at(-1)!;
  assert.deepEqual([last({}).where, last({}).about], ["Your own", "Claude looks for this every month, and hasn't yet in December."]);
  assert.equal(last({ written: read(watched, { changes: [], rules: [{ rule: "W1", taken: false, why: "It didn't happen." }] }) }).about, "Claude left it out: It didn't happen.");
  const again = read(watched, { ...answer, changes: [{ ...answer.changes[0]!, rule: "W1" }] });
  assert.deepEqual([again.changes[0]!.hit, page(w, { written: again }).changes[0]!.isNew], [idOfWatch(watched[0]!), false]);
});

test("an older page says nothing about what came later", () => {
  const w = world([big(), small(), ...three]);
  assert.deepEqual(page(w).buttons.map(([, l]) => l), ["Try an idea of my own", "Ask Claude about December"]);
  const old = page(w, { month: "2026-11", now: NEW_YEAR });
  assert.deepEqual([old.trial, old.tried, old.buttons.map(([, l]) => l)], [undefined, [], ["Ask Claude about November"]]);
  assert.equal(page(w, { month: "2026-12", now: startOf("2027-02") }).trial, undefined);
});

// What Collie writes into the box

/** The line that the chat should add has to be one that Collie can read. */
function lineIn(text: string): Record<string, unknown> {
  const line = text.split("\n").find((l) => l.startsWith("{"))!;
  assert.equal(readRecord(line).broken, 0);
  return JSON.parse(line) as Record<string, unknown>;
}

test("a change is called like what it says, with whole words", () => {
  assert.equal(idOfChange("client-portal Settle what the review found before a pull request goes out", "2026-11"), "client-portal-settle-what-the-review-found-2026-11");
  assert.deepEqual([idOfChange("Ü – ¿?", "2026-11"), idOfChange("“…”", "2026-11")], ["u-2026-11", "change-2026-11"]);
});

test("each request has the line that tells Collie what came of it", () => {
  const wish = { id: RULE, says: "Have the review check access rights", better: "access rights", why: { month: "December", about: "3 of the 3 points are about access rights.", points: ["shop-app #3: Point of 3 (serious)"] }, others: [], until: "1 February" };
  const text = tryText(wish);
  assert.match(text, /^Change how we work: Have the review check access rights\.\n\nWhy: 3 of the 3 .+ That was in December\.\n- shop-app #3: Point of 3 \(serious\)\nWhat should get better: Claude's review misses less about access rights\.\n/);
  assert.deepEqual([lineIn(text).id, lineIn(text).better, lineIn(text).became, lineIn(text).everywhere], [RULE, "access rights", "made", undefined]);
  const busy = tryText({ ...wish, others: ["/p/docs-site"], busy: { what: "Three small reviewers", until: "1 January" } });
  assert.match(busy, /don't make it yet: “Three small reviewers” is on trial until 1 January/);
  assert.equal(lineIn(busy).everywhere, true);

  const { changes, pulls } = world([point(103, 1), point(104, 1, { serious: true }), late(105, 1), big(), point(3, 3)]);
  const [change] = changes;
  assert.deepEqual([lineIn(dropText(change!)).became, /are in before\/x,/.test(dropText(change!))], ["undone", true]);
  // Only from before the change, and the serious one first.
  assert.deepEqual(casesFor(change!, pulls).map((p) => p.number), [104, 103]);
  assert.match(testText(change!, { cases: casesFor(change!, pulls) }), /Take these, in which something slipped through: shop-app #104, shop-app #103\./);
  const set = testText(change!, { folder: "/old", cases: [] });
  assert.match(set, /Take two or three from \/old /);
  assert.deepEqual([lineIn(set).line, lineIn(set).change], ["test", ID]);
  const one = testOneText(change!, pulls.find((p) => p.number === 3)!, ["Point of 3"]);
  assert.deepEqual([lineIn(one).pull_request, lineIn(one).id], [3, `${ID}/shop-app-3`]);
});

test("a trial without a test says so, and never judges by the number of points", () => {
  const { changes, pulls } = world([...before, big({ better: "access rights" }), ...five.map((_, i) => point(i + 2, i + 2)), tested("new")]);
  assert.equal(suggestionOf(trialIn(changes, pulls).trial!), "keep");
});

test("a change for all projects counts once, also if each project has it in its record", () => {
  const sources = ["shop-app", "client-portal"].map((name, i) => {
    const lines = [big({ at: at(2 - i), everywhere: true, old: `before/${name}` }), small(), ...(i ? [tested("new"), { at: at(9), line: "change", id: ID, became: "undone" }] : [])];
    return { root: `/p/${name}`, name, book: bookOf(...lines) };
  });
  const changes = changesIn(sources, () => undefined);
  assert.deepEqual(changes.map((c) => [c.id, c.root]).sort(), [["access-2026-12", "/p/client-portal"], ["access-2026-12", "/p/shop-app"], [ID, "/p/client-portal"]]);
  const one = changes.find((c) => c.id === ID)!;
  assert.deepEqual([one.madeAt, one.undoneAt, one.tests.length, one.records], [day(1), day(9), 1, [{ root: "/p/client-portal", old: "before/client-portal" }, { root: "/p/shop-app", old: "before/shop-app" }]]);
  assert.match(dropText(one), /take it back there as well, and add the line below to their records too:\n- \/p\/shop-app\n\nThen add/i);
  assert.doesNotMatch(dropText(changes.find((c) => c.root === "/p/shop-app")!), /as well/);
});
