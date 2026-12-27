import assert from "node:assert/strict";
import { test } from "node:test";
import { ACCOUNT, ALL, type Read } from "../src/guides.ts";
import type { Pull } from "../src/month.ts";
import { readRecord } from "../src/record.ts";
import { fileOf, pairsOf, sharedBy, shiftedOf, shiftLinesOf, shownPath, type OldFile, type ShiftFacts } from "../src/shiftLines.ts";
import { changesIn, type Choice } from "../src/trials.ts";
import { lookedAt, type Kept } from "../src/versions.ts";

const at = (day: number, hour = 12) => new Date(2026, 11, day, hour).getTime();
const SHOP = "/p/shop-app";
const PORTAL = "/p/client-portal";

const read = (id: string, text: string, saved = 0): Read => {
  const skill = /(?:skills|claude\.ai)\/([^/]+)\//.exec(id)?.[1];
  return { id, file: `/f/${id}`, text, at: saved, ...(skill ? { skill } : {}) };
};
/** How the files were at each of these times. */
const over = (...looks: [at: number, ...files: Read[]][]) => looks.reduce<Kept | undefined>((kept, [now, ...files]) => lookedAt(kept, files, "main", now), undefined)!;

interface World {
  records?: Record<string, object[]>;
  kept?: Record<string, Kept>;
  /** By the folder that a record names. */
  old?: Record<string, OldFile[]>;
  choices?: Record<string, Choice>;
  pulls?: Pull[];
}
function factsOf({ records = {}, kept = {}, old = {}, choices = {}, pulls }: World): ShiftFacts {
  const nameOf = (root: string) => root.slice(3);
  const sources = Object.entries(records).map(([root, lines]) => ({ root, name: nameOf(root), book: readRecord(lines.map((l) => JSON.stringify({ line: "change", size: "small", ...l })).join("\n")) }));
  return { changes: changesIn(sources, (id) => choices[id]), oldOf: ({ records }) => records.flatMap((r) => old[`${r.root}/${r.old}`] ?? []), kept: new Map(Object.entries(kept)), results: pulls && { pulls, work: () => undefined }, now: at(27), nameOf, textOf: (text) => text.replaceAll("|", "\n") };
}
const noted = (day: number, more: object = {}) => ({ at: new Date(at(day)).toISOString(), id: "values", what: "The review checks stored values", better: "lost or wrong data", old: "before/values", ...more });
/** One for each day, and on which of them the review missed something about data. */
const finished = (days: number[], missed: number[], root = SHOP) =>
  days.map((day): Pull => {
    const pull: Pull = { root, project: root.slice(3), repo: root.slice(3), number: day, title: "", at: at(day, 18), isNoted: true, points: [] } as unknown as Pull;
    if (missed.includes(day)) pull.points = [{ kind: "lost or wrong data", how: "missed", what: "", isSerious: false, pull } as unknown as Pull["points"][number]];
    return pull;
  });
const days = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

// What nobody noted

test("what nobody noted says what is different, and in which chat it happened", () => {
  const rules = over([at(1), read(".claude/rules/tests.md", "a|b")], [at(19), read(".claude/rules/tests.md", "a|b|c|d")]);
  rules.seen[0]!.chat = { root: PORTAL, name: "x", title: "Fix the login" };
  const [line] = shiftLinesOf(factsOf({ kept: { [PORTAL]: rules } }));
  assert.deepEqual(line, { id: `${PORTAL}\n${at(19)}`, look: "unnoted", text: "2 more lines in tests.md", about: "client-portal, 19 December. Nobody noted why. It was the chat “Fix the login”.", chat: { root: PORTAL, name: "x", title: "Fix the login" } });
});

test("new skills, gone ones and several files at once have words of their own", () => {
  const says = (before: Read[], after: Read[], place = SHOP) => shiftLinesOf(factsOf({ kept: { [place]: over([at(1), ...before], [at(2), ...after]) } })).map((l) => `${l.text} / ${l.about}`);
  const [skill, helper, rules, check] = [read(".claude/skills/deploy/SKILL.md", "a"), read(".claude/skills/deploy/run.sh", "a"), read("CLAUDE.md", "a|b|c"), read(".claude/hooks/guard.py", "a")];
  assert.deepEqual(says([], [skill, helper]), ["New: the skill deploy / shop-app, 2 December. Nobody noted why."]);
  assert.deepEqual(says([skill, helper], []), ["The skill deploy is gone / shop-app, 2 December. Nobody noted why."]);
  assert.deepEqual(says([skill], [skill, helper]), ["1 more line in the skill deploy / shop-app, 2 December. Nobody noted why."]);
  assert.deepEqual(says([rules], [read("CLAUDE.md", "a")]), ["2 lines fewer in CLAUDE.md / shop-app, 2 December. Nobody noted why."]);
  assert.deepEqual(says([rules], [read("CLAUDE.md", "a|x|c|d")]), ["2 lines changed in CLAUDE.md / shop-app, 2 December. Nobody noted why."]);
  assert.deepEqual(says([], [skill, rules, check]), ["Changed: deploy, CLAUDE.md and guard.py / shop-app, 2 December. Nobody noted why."]);
  assert.deepEqual(says([read("claude.ai/build/SKILL.md", "a")], [read("claude.ai/build/SKILL.md", "b")], ACCOUNT), ["1 line changed in the skill build / Your skills on claude.ai, 2 December. Nobody noted why."]);
  assert.deepEqual(says([read("CLAUDE.md", "a")], [read("CLAUDE.md", "b")], ALL), ["1 line changed in CLAUDE.md / All projects, 2 December. Nobody noted why."]);
});

// What is in a record

test("a change with a note says what it was for, and has no second line for the files", () => {
  const kept = { [SHOP]: over([at(1), read(".claude/skill-rules.md", "a")], [at(12), read(".claude/skill-rules.md", "b")], [at(20), read(".claude/skill-rules.md", "c")]) };
  const lines = shiftLinesOf(factsOf({ records: { [SHOP]: [noted(12)] }, kept, pulls: finished([13, 14], [13]) }));
  assert.deepEqual(lines.map((l) => [l.text, l.about, l.look]), [
    ["1 line changed in skill-rules.md", "shop-app, 20 December. Nobody noted why.", "unnoted"],
    ["The review checks stored values", "shop-app, 12 December, in skill-rules.md. Goal: Claude's review misses less about lost or wrong data. Too early to say, with 2 pull requests since then.", "open"],
  ]);
});

test("with enough pull requests it says whether it helped", () => {
  const about = (more: object, pulls: Pull[], choice?: Choice) => {
    const [line] = shiftLinesOf(factsOf({ records: { [SHOP]: [noted(12, more)] }, pulls, ...(choice ? { choices: { values: choice } } : {}) }));
    return [line!.look, line!.about.replace(/^shop-app, \d+ December\. /, "")];
  };
  const before = days(1, 11);
  const said = (now: number, chance = " With so few, that can be chance.") => `Claude's review missed something about lost or wrong data in ${now} of 9 pull requests since then, and in 4 of 11 in the month before.${chance}`;
  assert.deepEqual(about({}, finished([...before, ...days(13, 21)], [1, 2, 3, 4, 13])), ["open", said(1)]);
  const many = (now: number) => said(now, "").replace("of 9", "of 10");
  assert.deepEqual(about({}, finished([...before, ...days(13, 22)], [1, 2, 3, 4, 13])), ["better", many(1)]);
  assert.deepEqual(about({}, finished([...before, ...days(13, 22)], [1, 2, 3, 4, 13, 14, 15])), ["open", many(3)]);
  assert.deepEqual(about({}, finished([...before, ...days(13, 22)], [1, 2, 3, 4, 13, 14, 15, 16])), ["same", many(4)]);
  assert.match(about({}, finished(days(13, 20), []))[1]!, /There is nothing from the month before to compare it with\.$/);
  assert.deepEqual(about({ at: new Date(2026, 10, 2).toISOString(), size: "big" }, []), ["open", "shop-app, 2 November. Its trial is over, and you haven't decided yet."]);
  assert.deepEqual(about({ better: "one skill per step" }, []), ["open", "Goal: one skill per step. Collie can't count that."]);
  assert.deepEqual(about({ better: undefined }, []), ["open", "Nobody noted what should get better."]);
  assert.deepEqual(about({ size: "big" }, []), ["open", "On trial until 1 January."]);
  assert.deepEqual(shiftLinesOf(factsOf({ records: { [SHOP]: [noted(12, { size: "big" }), noted(14, { id: "second", size: "big" })] }, pulls: [] })).map((l) => l.about.split(". ")[1]), ["Its trial begins when another big change is decided.", "On trial until 1 January."]);
  assert.deepEqual(about({ became: "waits" }, []), ["open", "It isn't made yet. It waits until another big change is decided."]);
  assert.deepEqual(about({}, [], { decided: { how: "drop", at: at(20), result: "The old way found more." } }), ["undone", "You dropped it on 20 December. The old way found more."]);
});

test("one that is for all projects is there once, wherever it is written down", () => {
  const all = (more: object = {}) => [noted(12, { everywhere: true, ...more })];
  const records = { [SHOP]: all(), [PORTAL]: all() };
  const kept = Object.fromEntries([SHOP, PORTAL, "/p/docs-site"].map((root) => [root, over([at(1), read("CLAUDE.md", "a")], [at(12), read("CLAUDE.md", `b of ${root}`)])]));
  const facts = factsOf({ records, kept });
  const lines = shiftLinesOf(facts);
  assert.deepEqual(lines.map((l) => l.about), ["All projects, 12 December, in CLAUDE.md."]);
  assert.equal(pairsOf(shiftedOf(facts)[0]!, facts).pairs.length, 3);
  assert.equal(shiftLinesOf(factsOf({ records: { [SHOP]: [noted(12)], [PORTAL]: [noted(12)] } })).length, 2);
});

// The files from before

const BUILD = "claude.ai/build/SKILL.md";
const old = (text: string, id = BUILD, place = ACCOUNT): OldFile => ({ ...read(id, text), place, text });
const pairs = (facts: ShiftFacts, i = 0) => pairsOf(shiftedOf(facts).filter((s) => s.change)[i]!, facts);

test("a skill of the account belongs to the notes since its last version, also if it is saved much later", () => {
  const kept = { [ACCOUNT]: over([at(1), read(BUILD, "v1", at(1))], [at(13), read(BUILD, "v2", at(13))], [at(20), read(BUILD, "v3", at(20))]) };
  const records = { [SHOP]: [noted(12, { everywhere: true }), noted(12, { id: "other", what: "Break new checks" }), noted(18, { id: "later", what: "Read the ticket", old: "before/later" })] };
  const facts = factsOf({ records, kept, old: { [`${SHOP}/before/values`]: [old("v1")], [`${SHOP}/before/later`]: [old("v2")] } });
  assert.equal(shiftLinesOf(facts).length, 3);
  assert.deepEqual([0, 1, 2].map((i) => pairs(facts, i).pairs.map((p) => [p.before, p.after])), [[["v2", "v3"]], [["v1", "v2"]], [["v1", "v2"]]]);
  const all = shiftedOf(facts);
  assert.deepEqual(all.map((s) => sharedBy(s, all, facts)), [1, 2, 2]);
});

test("without having seen it, the next old copy or the file as it is now shows what a change did", () => {
  const records = { [SHOP]: [noted(12), noted(18, { id: "later", old: "before/later" })] };
  const olds = { [`${SHOP}/before/values`]: [old("v1")], [`${SHOP}/before/later`]: [old("v2")] };
  const facts = factsOf({ records, kept: { [ACCOUNT]: over([at(22), read(BUILD, "v3", at(19))]) }, old: olds });
  assert.deepEqual([pairs(facts, 1).pairs.map((p) => [p.before, p.after]), pairs(facts, 0).pairs.map((p) => [p.before, p.after])], [[["v1", "v2"]], [["v2", "v3"]]]);
  const notYet = factsOf({ records, kept: { [ACCOUNT]: over([at(22), read(BUILD, "v1", at(5))]) }, old: olds });
  assert.deepEqual(pairs(notYet, 0), { pairs: [], waiting: ["build"] });
  const elsewhere = factsOf({ records, old: { [`${SHOP}/before/values`]: [old("gone", ".claude/rules/a.md", SHOP), { ...old("m1", ".claude/memory/b.md", SHOP), now: "m2" }] } });
  assert.deepEqual(pairs(elsewhere, 1).pairs.map((p) => [p.before, p.after]), [["gone", undefined], ["m1", "m2"]]);
});

test("an old copy finds its file, whatever it is called", () => {
  const kept = new Map([
    [SHOP, over([at(1), read("CLAUDE.md", "a"), read(".claude/skill-rules.md", "a"), read(".claude/skills/review/SKILL.md", "a"), read(".claude/hooks/guard.py", "a"), read(".claude/skills/build/SKILL.md", "a")])],
    [ACCOUNT, over([at(1), read(BUILD, "a"), read("claude.ai/review-change/SKILL.md", "a")])],
    [ALL, over([at(1), read("skills/own/SKILL.md", "a")])],
  ]);
  const placeOf = (copy: string, isEverywhere = false) => {
    const found = fileOf(copy, SHOP, isEverywhere, kept);
    return found && `${found.place === SHOP ? "own" : "all"} ${found.id}`;
  };
  assert.deepEqual(["CLAUDE.md", "skill-rules.md", ".claude/skill-rules.md", "guard.py", ".claude/skills/review/SKILL.md"].map((c) => placeOf(c)), ["own CLAUDE.md", "own .claude/skill-rules.md", "own .claude/skill-rules.md", "own .claude/hooks/guard.py", "own .claude/skills/review/SKILL.md"]);
  assert.deepEqual(["review-change-SKILL.md", "skills/review-change/SKILL.md", "own/SKILL.md"].map((c) => placeOf(c)), ["all claude.ai/review-change/SKILL.md", "all claude.ai/review-change/SKILL.md", "all skills/own/SKILL.md"]);
  assert.deepEqual([placeOf("build-SKILL.md"), placeOf("build-SKILL.md", true)], ["own .claude/skills/build/SKILL.md", `all ${BUILD}`]);
  assert.deepEqual([placeOf(".claude/rules/gone.md"), placeOf("notes.txt")], ["own .claude/rules/gone.md", undefined]);
});

test("above the text of a file stands whose it is", () => {
  const paths = (place: string, ...ids: string[]) => ids.map((id) => shownPath({ ...read(id, ""), place }, (root) => root.slice(3)));
  assert.deepEqual(paths(SHOP, "CLAUDE.md", "api/.claude/rules/tests.md", ".claude/skills/deploy/bin/run.sh"), ["/shop-app/CLAUDE.md", "/shop-app/api/.claude/rules/tests.md", "/deploy in shop-app/bin/run.sh"]);
  assert.deepEqual([...paths(ALL, "CLAUDE.md", "skills/own/SKILL.md"), ...paths(ACCOUNT, BUILD)], ["/All projects/CLAUDE.md", "/own/SKILL.md", "/build/SKILL.md"]);
});
