// What the page about a month says.

import { FEW_PULLS, hitsIn, kindsIn, mistakesIn, monthOf, startOf, type Hit, type How, type KindCount, type Point, type Pull } from "./month.ts";
import type { Change, Written } from "./monthText.ts";
import { KIND_IS, type Kind } from "./record.ts";

/** What the person can do on it. `root` is a project. */
export type MonthDo = { do: "read" | "ask" } | { do: "writeDown"; root: string; repo: string };
export type MonthButton = [what: MonthDo, label: string];

export interface MonthFacts {
  month: string;
  pulls: Pull[];
  /** Of the months before. */
  before: Pull[];
  /** When the person sent work back. */
  sentBack: number[];
  written?: Written | undefined;
  /** Lines in the records that nobody can read. */
  broken: number;
  /** Projects that have a record, but where git can't say what was finished. */
  unknown: string[];
  /** Repositories in which git hasn't asked for a while what is new. */
  stale: { repo: string; at: number }[];
  /** `near`: too much of the plan is used for Claude to read it now. */
  claude?: "reads" | "near" | undefined;
  /** Why Claude couldn't. */
  problem?: string | undefined;
  now: number;
}

/** One line of a list that folds out. */
export interface PointRow {
  number: string;
  link?: string;
  what: string;
  about: string;
}

export interface ChangeCard {
  id: string;
  says: string;
  /** The project. */
  where: string;
  about: string;
  /** Claude noticed it, and no rule looks for it. */
  isNew: boolean;
  points: PointRow[];
}

/** A kind of mistake. */
export interface KindRow {
  id: string;
  name: string;
  /** What belongs to it. */
  means: string;
  /** One for each pull request that had such a mistake. */
  dots: How[];
  about: string;
  points: PointRow[];
}

export interface MonthPage {
  /** Also that of the tab. */
  title: string;
  about: string;
  /** What keeps the page from being the whole truth. */
  gaps: { text: string; button?: MonthButton }[];
  changes: ChangeCard[];
  /** Instead of them. */
  noChange: string;
  missedMost: KindRow[];
  /** Only if they aren't among those. */
  madeMost: KindRow[];
  kindsNote: string;
  fine: { name: string; text: string }[];
  /** The projects that say nothing about how someone works. */
  tooFew: string;
  /** Whose words these are, and what one can do about it. */
  by: { text: string; button?: MonthButton };
  rules: { where: string; says: string; about: string }[];
  numbers: { head: string[]; rows: string[][] };
  foot: string;
  buttons: MonthButton[];
}

const inEnglish = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", options);
const nameWith = inEnglish({ month: "long" });
const dayWith = inEnglish({ day: "numeric", month: "long" });

/** For example "December". */
export const nameOfMonth = (month: string) => nameWith.format(startOf(month));
const dayOf = (at: number) => dayWith.format(at);

/** As a line in the Inbox, and above the page. The month that is still running has no result yet. */
export const titleOfMonth = (month: string, now: number) => (month === monthOf(now) ? `${nameOfMonth(month)} so far` : `How ${nameOfMonth(month)} went`);

/** For the list behind the gear. */
export function choiceOfMonth(month: string, now: number): string {
  const [year] = month.split("-");
  return `${nameOfMonth(month)}${month === monthOf(now) ? " so far" : year === monthOf(now).split("-")[0] ? "" : ` ${year}`}`;
}

const plural = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;
const upper = (s: string) => s[0]!.toUpperCase() + s.slice(1);
const listed = (all: string[]) => (all.length < 2 ? (all[0] ?? "") : `${all.slice(0, -1).join(", ")} and ${all.at(-1)}`);
const isAre = (n: number) => (n === 1 ? "is" : "are");

/** What the review should do about a kind of mistake. */
const LOOK: Record<Exclude<Kind, "other">, string> = {
  "access rights": "check access rights",
  "lost or wrong data": "look for lost or wrong data",
  "two places that contradict each other": "look for two places that contradict each other",
  "what's on show after a click": "check what's on show after each click",
  "release and start-up": "check release and start-up",
  speed: "check the speed",
  wording: "check the wording",
};

export function sayHit({ rule, kind }: Hit): string {
  if (rule === "settle") return "Settle what the review found before a pull request goes out";
  if (rule === "app") return "Let Claude use the app before a pull request goes out";
  return `Have the review ${LOOK[kind as keyof typeof LOOK]}`;
}

function whyHit({ rule, points, of, kind }: Hit): string {
  const n = points.length;
  if (rule === "settle") return `${n} of the ${of} points that others raised and that had to be fixed were on Claude's own list before.`;
  if (rule === "app") return `${n} of the ${of} points that slipped through ${isAre(n)} from someone who used the app.`;
  return `${n} of the ${of} points that slipped through ${isAre(n)} about ${kind}.`;
}

/** Without Claude, the strongest of the rules. */
const MOST = 2;
/** So many kinds of mistakes are worth a look. */
const MOST_KINDS = 3;

export function monthPageOf(facts: MonthFacts): MonthPage {
  const { month, pulls, written, now, broken, stale, unknown } = facts;
  const isRunning = month === monthOf(now);
  const name = nameOfMonth(month);
  const [hits, kinds, points] = [hitsIn(pulls), kindsIn(pulls), pulls.flatMap((p) => p.points)];
  const missed = kinds.filter((k) => k.missed).slice(0, MOST_KINDS);
  const made = madeMost(kinds);
  const projects = [...new Set(pulls.map((p) => p.root))].map((root) => pulls.filter((p) => p.root === root));
  const isNoted = pulls.some((p) => p.isNoted);
  const own = written?.changes.map((c) => changeCard(c, points)).filter((c) => c !== undefined);
  return {
    title: titleOfMonth(month, now),
    about: pulls.length ? `${plural(pulls.length, "pull request")} of yours finished${isRunning ? " so far" : ""}, in ${plural(projects.length, "project")}.` : `No pull request of yours has been finished${isRunning ? " yet" : ""}.`,
    gaps: [...missing(pulls, name, isRunning), ...(unknown.length ? [{ text: `Git couldn't say which pull requests were finished in ${listed(unknown)}.` }] : []), ...staleOf(stale), ...(broken ? [{ text: `${plural(broken, "line")} in the records can't be read, and ${isAre(broken)} left out.` }] : [])],
    changes: own ?? hits.slice(0, MOST).map(hitCard),
    noChange: noChange(pulls),
    missedMost: missed.map((k) => missedRow(k, made.includes(k))),
    madeMost: made.filter((k) => !missed.includes(k)).map(madeRow),
    kindsNote: mistakesIn(pulls).length && !points.some((p) => p.finding) ? "Nothing is written down yet about what Claude's own review found, so these are only the mistakes that others raised." : "",
    fine: projects.flatMap(fineLine),
    tooFew: listed(projects.filter((p) => notedIn(p) > 0 && notedIn(p) < FEW_PULLS).map((p) => p[0]!.project)),
    by: byWhom(facts, name),
    rules: written ? hits.map((h) => ({ where: h.project ?? "All projects", says: sayHit(h), about: verdictOf(h, written) })) : hits.slice(MOST).map((h) => ({ where: h.project ?? "All projects", says: sayHit(h), about: whyHit(h) })),
    numbers: numbersOf(facts),
    foot: points.length ? `${plural(points.length, "point")} in a month ${points.length === 1 ? "shows" : "show"} a direction. ${points.length === 1 ? "It doesn't" : "They don't"} prove anything.` : "",
    buttons: isNoted ? [[{ do: "ask" }, `Ask Claude about ${name}`]] : [],
  };
}

const notedIn = (pulls: Pull[]) => pulls.filter((p) => p.isNoted).length;

/** The kinds that were in the most pull requests, also when the review caught them. Once is no pattern. */
function madeMost(kinds: KindCount[]): KindCount[] {
  const most = Math.max(2, ...kinds.map((k) => k.pulls.length));
  return kinds.filter((k) => k.pulls.length === most).slice(0, 2);
}

function missing(pulls: Pull[], name: string, isRunning: boolean): MonthPage["gaps"] {
  const gaps = pulls.filter((p) => !p.isNoted);
  const byRepo = [...new Set(gaps.map((p) => `${p.root} ${p.repo}`))].map((key) => gaps.filter((p) => `${p.root} ${p.repo}` === key));
  return byRepo.map((all) => {
    const { root, repo } = all[0]!;
    const text = `${plural(all.length, "pull request")} in ${repo} ${all.length === 1 ? "has" : "have"} no record, so ${name} may ${isRunning ? "look better than it is" : "look better than it was"}: ${listed(all.map((p) => `#${p.number}`))}.`;
    return { text, button: [{ do: "writeDown", root, repo }, all.length === 1 ? "Write it down" : "Write them down"] };
  });
}

function staleOf(stale: MonthFacts["stale"]): MonthPage["gaps"] {
  return stale.map(({ repo, at }) => ({ text: `Git on this computer last asked for news of ${repo} on ${dayOf(at)}. What was finished after that is missing until the next fetch.` }));
}

function noChange(pulls: Pull[]): string {
  const noted = notedIn(pulls);
  if (!noted) return "";
  if (noted < FEW_PULLS) return `Too few to say. ${plural(noted, "pull request")} with a record.`;
  return mistakesIn(pulls).some((m) => m.how === "missed") ? "Nothing to change. What slipped through shows no pattern yet." : `Nothing to change. ${plural(noted, "pull request")} finished, and nothing new slipped through.`;
}

/** A project in which nothing slipped through, if there is enough to go by. */
function fineLine(own: Pull[]): MonthPage["fine"] {
  const noted = own.filter((p) => p.isNoted);
  if (noted.length < FEW_PULLS || mistakesIn(own).some((p) => p.remark)) return [];
  // Without comments, nobody can tell whether there were none.
  const open = noted.filter((p) => !p.isAnswered).length;
  const told = open ? ` Nobody wrote down whether there were comments on ${open === noted.length ? (open === 1 ? "it" : "them") : `${open} of them`}.` : "";
  return [{ name: own[0]!.project, text: `${plural(noted.length, "pull request")} finished, and nothing slipped through.${told}` }];
}

function byWhom({ written, claude, problem, pulls }: MonthFacts, name: string): MonthPage["by"] {
  const newest = Math.max(0, ...pulls.map((p) => p.at));
  if (!pulls.some((p) => p.points.length)) return { text: "" };
  if (claude === "reads") return { text: `Claude is reading ${name}. That takes a minute or two.` };
  const again = (label: string): MonthButton => [{ do: "read" }, label];
  if (problem) return { text: `Claude couldn't read ${name}. ${problem}`, button: again("Try again") };
  if (!written) return { text: `This is what Collie's own rules say. Claude hasn't read ${name} yet${claude === "near" ? ", because most of your plan is used" : ""}.`, button: again("Let Claude read it") };
  if (newest > written.at) return { text: `Claude read ${name} on ${dayOf(written.at)}, and more was finished since then.`, button: again("Let Claude read it again") };
  return { text: `Claude chose these on ${dayOf(written.at)}. Collie counted.` };
}

function verdictOf(hit: Hit, { verdicts, changes }: Written): string {
  if (changes.some((c) => c.hit === hit.id)) return "Claude took it up.";
  const { isTaken = false, why = "" } = verdicts.find((v) => v.hit === hit.id) ?? {};
  // It says yes, but what it made of it couldn't be shown.
  return isTaken || !why ? `Claude didn't take it up. ${whyHit(hit)}` : `Claude left it out: ${why}`;
}

// The lists that fold out

function changeCard({ says, root, points: ids, shared, hit }: Change, all: Point[]): ChangeCard | undefined {
  const among = root === undefined ? all : all.filter((p) => p.pull.root === root);
  const points = among.filter((p) => ids.includes(p.id));
  if (!points.length) return undefined;
  return { id: `${root} ${says}`, says: upper(says), where: root === undefined ? "All projects" : points[0]!.pull.project, about: `${points.length} of the ${among.length} points ${shared}.`, isNew: !hit, points: points.map(pointRow) };
}

const hitCard = (hit: Hit): ChangeCard => ({ id: hit.id, says: sayHit(hit), where: hit.project ?? "All projects", about: whyHit(hit), isNew: false, points: hit.points.map(pointRow) });

const rowOf = ({ kind, mistakes, pulls }: KindCount, about: string): KindRow => ({
  id: kind,
  name: upper(kind),
  means: KIND_IS[kind],
  dots: pulls,
  about,
  points: [...mistakes].sort((a, b) => ORDER.indexOf(a.how!) - ORDER.indexOf(b.how!)).map(pointRow),
});
/** What slipped through comes first. */
const ORDER: How[] = ["missed", "late", "caught"];

function missedRow(count: KindCount, isMadeMost: boolean): KindRow {
  const { missed, pulls } = count;
  const words = pulls.length === 1 ? "missed in the one that had it" : missed === pulls.length ? `missed in all ${missed} that had one` : `missed in ${missed} of the ${pulls.length} that had one`;
  return rowOf(count, `${words}${isMadeMost ? ", and made most" : ""}`);
}

function madeRow(count: KindCount): KindRow {
  const { missed, pulls } = count;
  return rowOf(count, `in ${plural(pulls.length, "pull request")}, ${missed ? `missed in ${missed}` : "never missed"}`);
}

function pointRow(point: Point): PointRow {
  const { what, pull, isSerious } = point;
  const link = point.link ?? pull.page;
  return { number: `#${pull.number}`, what, about: upper([isSerious && "serious", ...toldOf(point)].filter(Boolean).join(", ")), ...(link ? { link } : {}) };
}

const FINDING = { fixed: "found by Claude's review, and fixed", accepted: "found by Claude's review, and it can stay", dropped: "found by Claude's review, and dropped again", open: "found by Claude's review, and nobody noted that it was settled" };

function toldOf({ how, remark, finding }: Point): (string | false | undefined)[] {
  if (finding) return [FINDING[finding.became ?? "open"], finding.why];
  const { known, before, isFixed, isSeen, from } = remark!;
  const words = isFixed === undefined ? "nobody noted whether it led to a change" : how === undefined ? "needed no change" : how === "late" ? (known === "yes" ? "on Claude's list before" : "partly on Claude's list before") : known === "no" ? "new to Claude" : "nobody noted whether Claude knew it";
  return [words, before, isSeen && "found by using the app", from === "CI" ? "found by CI" : from === "bot" && "found by a bot"];
}

/** Month by month, for all projects together. */
function numbersOf({ month, pulls, before, sentBack }: MonthFacts): MonthPage["numbers"] {
  const all = [...before, ...pulls];
  const months = [...new Set([...all.map((p) => monthOf(p.at)), month])].sort().reverse();
  const rows = months.map((m) => {
    const own = all.filter((p) => monthOf(p.at) === m);
    const noted = notedIn(own);
    const mistakes = mistakesIn(own);
    // Without a record, a zero would look like good news.
    const n = (how: How) => (noted ? String(mistakes.filter((x) => x.how === how).length) : "");
    return [nameOfMonth(m), String(own.length), String(noted), n("missed"), n("late"), n("caught"), String(sentBack.filter((at) => monthOf(at) === m).length || "")];
  });
  return { head: ["", "Pull requests finished", "With a record", "Points that slipped through", "Known, but left open", "Caught by Claude's review", "Chats you sent back"], rows };
}
