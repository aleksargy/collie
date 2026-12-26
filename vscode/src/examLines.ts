// The exam of a skill: what is left to do in it, and what its page says.

import { WEIGHTS, type Case, type Known, type Weight } from "./examSet.ts";
import type { Finding, Mark, Marks, Named, Why } from "./judging.ts";
import { dayOfMonth } from "./repeated.ts";

export type Side = "old" | "new";
const SIDES: Side[] = ["old", "new"];

/** A skill, and the name of Collie's copy of it. */
export interface Tried {
  name: string;
  copy: string;
}

/** One old pull request, and the skills that look at it. */
export interface Entry {
  case: string;
  project: string;
  /** Missing if the project isn't on the list. */
  root?: string;
  old: Tried;
  new: Tried;
}

export interface Exam {
  /** Where the old pull requests are. */
  folder: string;
  /** The new skill, and the project that it belongs to. */
  skill: { name: string; dir: string; root?: string };
  entries: Entry[];
  /** How often each skill looks at each pull request. */
  tries: number;
  startedAt: number;
  /** The window that runs it, as long as it does. */
  window?: number;
  now?: Now;
  /** Why it stopped. */
  problem?: string;
  /** For each project, once both skills are done there. */
  reasons: Record<string, { told: string[]; lost: Record<string, Why> }>;
  /** The pull requests that the new skill looked at once more after it was changed. */
  again?: string[];
  /** What the person made of it. */
  decided?: { side: Side; at: number };
}

/** What a chat does right now. */
export interface Now {
  what: Step["what"] | "change";
  since: number;
  case?: string;
  side?: Side;
}

/** One review by one of the skills. */
export interface Look {
  at: number;
  tookMs: number;
  model?: string;
  tokens?: number;
  findings: Finding[];
  /** Missing until they have been compared with the known mistakes. */
  judged?: Marks;
}

export type Looks = (entry: Entry, side: Side, nth: number) => Look | undefined;

export type Step = { what: "review" | "marks"; entry: Entry; side: Side; nth: number } | { what: "why"; project: string };

const times = (n: number) => Array.from({ length: n }, (_, i) => i);
const allLooks = ({ entries, tries }: Exam) => times(tries).flatMap((nth) => entries.flatMap((entry) => SIDES.map((side) => ({ entry, side, nth }))));
const projectsIn = ({ entries }: Exam) => [...new Set(entries.map((e) => e.project))];

/** What comes next. First each skill looks at everything once. Undefined when all is done. */
export function nextStep(exam: Exam, looks: Looks): Step | undefined {
  for (const { entry, side, nth } of allLooks(exam)) {
    const look = looks(entry, side, nth);
    if (!look?.judged) return { what: look ? "marks" : "review", entry, side, nth };
  }
  const project = projectsIn(exam).find((p) => !exam.reasons[p]);
  return project === undefined ? undefined : { what: "why", project };
}

export function progressOf(exam: Exam, looks: Looks): { done: number; all: number } {
  const all = allLooks(exam);
  return { done: all.filter(({ entry, side, nth }) => looks(entry, side, nth)?.judged).length, all: all.length };
}

// How the two compare

/** A known mistake, and how often each skill found it. */
export interface Result extends Named {
  entry: Entry;
  /** One for each try. Undefined for one that is still to come. */
  marks: Record<Side, (Mark | undefined)[]>;
  /** The old skill finds it and the new one doesn't. */
  isLost: boolean;
}

const WORTH: Record<Mark, number> = { found: 1, partly: 0.5, missed: 0 };
const points = (marks: (Mark | undefined)[]) => marks.reduce((sum, m) => sum + (m ? WORTH[m] : 0), 0);
const gain = ({ marks }: Result) => points(marks.new) - points(marks.old);

export function resultsOf(exam: Exam, cases: Case[], looks: Looks): Result[] {
  return exam.entries.flatMap((entry) => {
    const { known = [] } = cases.find((c) => c.name === entry.case) ?? {};
    return known.map((k: Known): Result => {
      const of = (side: Side) => times(exam.tries).map((nth) => looks(entry, side, nth)?.judged?.marks[k.n]);
      const marks = { old: of("old"), new: of("new") };
      const isDone = [...marks.old, ...marks.new].every(Boolean);
      return { ...k, id: `${entry.case}/${k.n}`, entry, marks, isLost: isDone && points(marks.old) > 0 && points(marks.new) === 0 };
    });
  });
}

const count = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;
const WORDS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
const inWords = (n: number, what: string) => `${WORDS[n] ?? n} ${what}${n === 1 ? "" : "s"}`;
const list = (names: string[]) => (names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

/** Which one is better, in a sentence. Details don't decide. */
function verdictOf(results: Result[]): string {
  const real = results.filter((r) => r.weight === "big" || r.weight === "small");
  const [more, less] = [real.filter((r) => gain(r) > 0), real.filter((r) => gain(r) < 0)];
  const lost = less.filter((r) => r.isLost);
  const big = lost.filter((r) => r.weight === "big").length;
const which = lost.length === 1 ? `a${big ? " big" : ""} mistake` : inWords(lost.length, "mistake");
  const missed = `it misses ${which} that the old one finds${big && lost.length > 1 ? `, ${WORDS[big] ?? big} of them big` : ""}`;
  if (!more.length && !less.length) return results.some(gain) ? "The new skill finds the same as the old one, apart from details." : "The new skill finds the same as the old one.";
  if (!less.length) return "The new skill finds more, and it loses nothing.";
  const all = real.reduce((sum, r) => sum + gain(r), 0);
  if (all > 0) return lost.length ? `The new skill finds more, but ${missed}.` : "The new skill finds more, but some mistakes less often than the old one.";
  if (all === 0) return "Each of the two finds mistakes that the other one misses.";
  return lost.length ? `The new skill finds less: ${missed}.` : "The new skill finds the same mistakes less often than the old one.";
}

// The page

export interface ExamRow {
  id: string;
  what: string;
  where: string;
  case: string;
  marks: Record<Side, (Mark | undefined)[]>;
  note: string;
  isLost: boolean;
}

export type ExamDo = "goOn" | "stop" | "putBack" | "use" | "keep" | "results";

export interface ExamPage {
  title: string;
  lead: string;
  about: string;
  problem?: string;
  groups: { name: string; rows: ExamRow[] }[];
  /** For one pull request. */
  took: Record<Side, string>;
  why: string[];
  /** What nobody has looked at yet. */
  others?: string;
  /** There is something to read in the folder with the results. */
  hasResults?: boolean;
  decided?: string;
  /** The first one is what Collie would do. */
  buttons: [ExamDo, string][];
}

export interface ExamFacts {
  exam: Exam;
  cases: Case[];
  looks: Looks;
  isRunning: boolean;
  /** Most of the plan is used, so it waits. */
  isWaiting: boolean;
  now: number;
}

const GROUPS: Record<Weight, string> = { big: "Big", small: "Small", nit: "Details", question: "Questions" };

export function examPageOf(facts: ExamFacts): ExamPage {
  const { exam, looks, cases } = facts;
  if (!cases.length) return { title: `Exam: ${exam.skill.name}`, lead: "The old pull requests aren't there any more.", about: `They were in ${exam.folder}.`, groups: [], took: { old: "", new: "" }, why: [], buttons: [] };
  const results = resultsOf(exam, cases, looks);
  const isDone = isFinished(facts);
  const reasons = Object.values(exam.reasons);
  const lost = results.filter((r) => r.isLost);
  const why = lost.flatMap((r) => reasons.flatMap((x) => x.lost[r.id] ?? []));
  const told = new Set(reasons.flatMap((x) => x.told));
  const all = allLooks(exam).flatMap(({ entry, side, nth }) => ({ side, look: looks(entry, side, nth) }));
  const took = (side: Side) => {
    const own = all.flatMap((l) => (l.side === side && l.look ? [l.look.tookMs] : []));
    return own.length ? minutes(own.reduce((a, b) => a + b, 0) / own.length) : "";
  };
  const others = all.reduce((sum, { look }) => sum + (look?.judged?.others.length ?? 0), 0);
  return {
    title: `Exam: ${exam.skill.name}`,
    lead: leadOf(facts, results),
    about: aboutOf(facts, results, all.flatMap(({ side, look }) => (look?.model ? [{ side, model: look.model }] : []))),
    ...(exam.problem && !facts.isRunning ? { problem: exam.problem } : {}),
    groups: WEIGHTS.flatMap((weight) => {
      const rows = results.filter((r) => r.weight === weight).map((r): ExamRow => ({ id: r.id, what: r.what, where: r.where, case: r.entry.case, marks: r.marks, isLost: r.isLost, note: noteOf(r, told) }));
      return rows.length ? [{ name: GROUPS[weight], rows }] : [];
    }),
    took: { old: took("old"), new: took("new") },
    why: [...new Set(why.map((w) => w.why))],
    ...(isDone && others ? { others: "They also reported things that aren't on the list. Nobody has checked yet whether those are true, so they don't count." } : {}),
    ...(progressOf(exam, looks).done ? { hasResults: true } : {}),
    ...(exam.decided ? { decided: decisionOf(exam) } : {}),
    buttons: buttonsOf(facts, lost.length > 0, why.some((w) => w.line)),
  };
}

const isFinished = ({ exam, looks }: ExamFacts) => !nextStep(exam, looks) && exam.now?.what !== "change";

function leadOf(facts: ExamFacts, results: Result[]): string {
  const { exam, looks, isRunning, isWaiting } = facts;
  if (isFinished(facts)) return verdictOf(results);
  const { done, all } = progressOf(exam, looks);
  if (!isRunning) return `The exam stopped after ${done} of ${count(all, "review")}.`;
  if (exam.now?.what === "change") return "Claude puts the question back into the new skill.";
  if (isWaiting) return "The exam waits until there is more room in your plan.";
  return done === all ? "Both skills are done. Now Claude compares them." : `${done} of ${count(all, "review")} ${done === 1 ? "is" : "are"} done.`;
}

function aboutOf(facts: ExamFacts, results: Result[], models: { side: Side; model: string }[]): string {
  const { exam, isRunning, isWaiting, now } = facts;
  if (!isFinished(facts)) {
    if (!isRunning) return "What is there already stays, and it goes on from there.";
    if (isWaiting) return "It goes on by itself. What is there already stays.";
    const { what, since, side, case: name } = exam.now ?? {};
    const long = since === undefined || now - since < 60_000 ? "" : `, for ${minutes(now - since)}`;
    if (what === "review") return `Now the ${side} skill looks at ${name}${long}. One review comes after the other, and you can go on working.`;
    if (what === "change") return "Then the new skill looks again where it had lost something.";
    return what === "marks" ? `Now Claude compares what the ${side} skill found in ${name} with what is known.` : "One review comes after the other, and you can go on working.";
  }
  const tries = exam.tries === 1 ? "Each looked once, so a small difference can be luck." : `Each looked ${WORDS[exam.tries] ?? exam.tries} times, because one try can be luck.`;
  const [old, own] = SIDES.map((s) => [...new Set(models.filter((m) => m.side === s).map((m) => m.model))].sort()) as [string[], string[]];
  const differ = old.join() === own.join() ? "" : ` The old skill ran on ${list(old)} and the new one on ${list(own)}, so part of the difference can come from that.`;
  const again = exam.again ? ` After the change, the new one looked again at ${list(exam.again)}.` : "";
  return `Both looked at ${inWords(exam.entries.length, "old pull request")} with ${inWords(results.length, "mistake")} that you know of. ${tries}${again}${differ}`;
}

function noteOf(result: Result, told: Set<string>): string {
  const { marks, isLost, id } = result;
  if (![...marks.old, ...marks.new].every(Boolean)) return "";
  if (isLost) return "Lost";
  if (gain(result) < 0) return marks.new.length > 1 ? "Less often" : "Only partly now";
  if (!points(marks.new)) return "Neither finds it";
  // It finds this because it was told, and not because it reviews well.
  if (told.has(id)) return "The new skill names it";
  return marks.new.some((m) => m === "missed") ? "Not every time" : "";
}

function buttonsOf(facts: ExamFacts, isLost: boolean, canPutBack: boolean): [ExamDo, string][] {
  if (facts.isRunning) return [["stop", "Stop"]];
  if (!isFinished(facts)) return [["goOn", "Go on"]];
  if (facts.exam.decided) return [];
  return [...(canPutBack ? [["putBack", "Put that question back, and try again"] as [ExamDo, string]] : []), ["use", isLost ? "Use the new one as it is" : "Use the new one"], ["keep", "Keep the old one"]];
}

export function decisionOf({ decided }: Exam): string {
  return decided ? `You chose the ${decided.side} one on ${dayOfMonth(decided.at)}.` : "";
}

function minutes(ms: number): string {
  const n = Math.max(1, Math.round(ms / 60_000));
  return n < 60 ? `${n} min` : `${Math.floor(n / 60)} h ${n % 60} min`;
}

/** What the Lessons tab says about it. */
export interface ExamLine {
  text: string;
  isThere: boolean;
}

export function examLineOf(facts: ExamFacts | undefined): ExamLine {
  if (!facts?.cases.length) return { text: "Before a new skill takes the place of an old one, let both look at old pull requests with mistakes that you know of.", isThere: false };
  const { exam } = facts;
  const lead = leadOf(facts, resultsOf(exam, facts.cases, facts.looks));
  return { text: [`${exam.skill.name}: ${lead}`, decisionOf(exam)].filter(Boolean).join(" "), isThere: true };
}

// What is kept in the folder with the old pull requests

const MARKS: Record<Mark, string> = { found: "found", partly: "partly", missed: "missed" };

/** The results of one pull request, for people. */
export function resultsText(exam: Exam, entry: Entry, { known }: Case, looks: Looks): string {
  const head = SIDES.flatMap((side) => times(exam.tries).map((nth) => ({ side, nth, look: looks(entry, side, nth), name: `${side === "old" ? "Old" : "New"}${exam.tries > 1 ? ` ${nth + 1}` : ""}` })));
  const cell = (text: string) => text.replaceAll("|", "\\|").replace(/\s+/g, " ");
  const table = [
    ["#", "Weight", "What is wrong", ...head.map((h) => h.name)],
    ["---", "---", "---", ...head.map(() => "---")],
    ...known.map((k) => [k.n, k.weight, k.what, ...head.map(({ look }) => (look?.judged ? MARKS[look.judged.marks[k.n] ?? "missed"] : ""))]),
  ];
  const reports = head.flatMap(({ name, side, look }) => {
    if (!look) return [];
    const others = new Set(look.judged?.others);
    const about = [entry[side].name, look.model, minutes(look.tookMs), look.tokens ? `${Math.round(look.tokens / 1000).toLocaleString("en")}k tokens` : ""].filter(Boolean).join(", ");
    return [`## ${name}: ${about}`, "", ...look.findings.map((f, i) => `${i + 1}. [${f.weight}] ${f.what}${f.where ? ` (${f.where})` : ""}${others.has(i) ? " **Not on the list.**" : ""}`), ""];
  });
  return `# ${entry.case}: ${entry.old.name} and ${exam.skill.name}

By Collie, on ${new Date(exam.startedAt).toISOString().slice(0, 10)}. “Not on the list” means that nobody has checked whether it is true.

${table.map((row) => `| ${row.map(cell).join(" | ")} |`).join("\n")}

${reports.join("\n")}`.trimEnd() + "\n";
}
