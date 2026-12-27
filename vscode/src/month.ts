// What a month of finished pull requests says about how the person and Claude work: what went wrong, what of it slipped
// through, and what to change. All of it is counted from what the skills wrote down.

import type { Repository } from "./finished.ts";
import { KINDS, STEPS, type Book, type Finding, type Kind, type Remark, type Start, type Step } from "./record.ts";

/** What Collie knows about a project. */
export interface Source {
  root: string;
  name: string;
  book: Book;
  repositories: Repository[];
}

/** A finished pull request. */
export interface Pull {
  root: string;
  project: string;
  repo: string;
  number: number;
  title: string;
  at: number;
  page?: string;
  points: Point[];
  /** A skill has written something about it. */
  isNoted: boolean;
  /** What others said about it was gone through. */
  isAnswered: boolean;
}

/**
 * `caught`: Claude's own review found it first. `late`: it did, but it was still open when somebody else raised it.
 * `missed`: somebody else had to find it.
 */
export type How = "caught" | "late" | "missed";

/** One thing that Claude's review, a colleague, a bot or CI said about a pull request. */
export interface Point {
  /** Its name in all projects. */
  id: string;
  pull: Omit<Pull, "points">;
  what: string;
  kind: Kind;
  isSerious: boolean;
  /** Missing if nothing was wrong, or if it was left as it is on purpose. */
  how?: How;
  link?: string;
  remark?: Remark;
  finding?: Finding;
}

/** With fewer pull requests, a project says nothing about how someone works. */
export const FEW_PULLS = 3;
const FEW_POINTS = 3;

/** "2026-12" for a time in that month, where the person is. */
export function monthOf(at: number): string {
  const date = new Date(at);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

/** When a month begins, or one that comes `later`. */
export function startOf(month: string, later = 0): number {
  const [year, number] = month.split("-").map(Number) as [number, number];
  return new Date(year, number - 1 + later, 1).getTime();
}

export const monthAfter = (month: string, later: number) => monthOf(startOf(month, later));

function groupBy<T, K>(all: T[], keyOf: (one: T) => K): Map<K, T[]> {
  const groups = new Map<K, T[]>();
  for (const one of all) groups.set(keyOf(one), [...(groups.get(keyOf(one)) ?? []), one]);
  return groups;
}

// Which line belongs to which pull request

const same = (a: string | undefined, b: string | undefined) => a !== undefined && b !== undefined && a.toLowerCase() === b.toLowerCase();

/** The person's own pull requests that were finished then, the oldest first. */
export function pullsIn({ root, name: project, book, repositories }: Source, from: number, to: number): Pull[] {
  const only = repositories.length === 1 ? repositories[0]!.name : undefined;
  return repositories.flatMap((repository) => {
    const { name, page, finished, me } = repository;
    const isHere = (line: { repo?: string }) => same(line.repo ?? only, name);
    const all = { starts: book.starts.filter(isHere), findings: book.findings.filter(isHere), remarks: book.remarks.filter(isHere) };
    const numberOf = numbersIn(all.starts, [...all.starts, ...all.findings, ...all.remarks], repository);
    const of = <T extends Start | Finding | Remark>(lines: T[]) => groupBy(lines, numberOf);
    const [starts, findings, remarks] = [of(all.starts), of(all.findings), of(all.remarks)];
    const isNoted = (n: number) => starts.has(n) || findings.has(n) || remarks.has(n);
    // GitHub may write another address into the commits than git does here. The pull requests in the record show which one.
    const own = [me, mostOften(finished.filter((f) => f.branch === undefined && isNoted(f.pull)).map((f) => f.by))];
    return finished
      .filter((f) => f.at >= from && f.at < to && (isNoted(f.pull) || own.includes(f.by)))
      .map(({ pull: number, title, at }): Pull => {
        const isAnswered = remarks.has(number) || (starts.get(number) ?? []).some((s) => /comment/.test(s.skill));
        const about = { root, project, repo: name, number, title, at, ...(page ? { page: `${page}/pull/${number}` } : {}), isNoted: isNoted(number), isAnswered };
        return { ...about, points: pointsOf(about, findings.get(number) ?? [], remarks.get(number) ?? []) };
      })
      .sort((a, b) => a.at - b.at);
  });
}

const mostOften = (all: string[]) => [...groupBy(all, (one) => one)].sort(([, a], [, b]) => b.length - a.length)[0]?.[0];

/**
 * Before there is a pull request, a line only has the branch. Another line can have both, git may know it, or the commit has
 * the title that was written down.
 */
function numbersIn(starts: Start[], lines: { branch?: string; pull?: number }[], { finished }: Repository): (line: Start | Finding | Remark) => number | undefined {
  const known = new Map<string, Set<number>>();
  const learn = (branch: string | undefined, pull: number | undefined) => branch && pull && known.set(branch, (known.get(branch) ?? new Set()).add(pull));
  for (const { branch, pull } of lines) learn(branch, pull);
  for (const { branch, pull } of finished) learn(branch, pull);
  for (const { branch, title, at } of starts) if (title) learn(branch, finished.findLast((f) => same(f.title, title) && f.at >= at)?.pull);
  const doneAt = new Map(finished.map((f) => [f.pull, f.at]));
  return ({ pull, branch, at }) => {
    if (pull !== undefined || !branch) return pull;
    // Branches get their names again and again. A line is about the next pull request that was finished after it.
    const all = [...(known.get(branch) ?? [])].sort((a, b) => (doneAt.get(a) ?? Infinity) - (doneAt.get(b) ?? Infinity));
    return all.find((n) => (doneAt.get(n) ?? Infinity) >= at) ?? all.at(-1);
  };
}

function pointsOf(pull: Point["pull"], findings: Finding[], remarks: Remark[]): Point[] {
  const about = (id: string) => ({ id: `${pull.repo} ${id}`, pull });
  // What was found twice is one mistake.
  const raised = new Set(remarks.filter((r) => r.isFixed).map((r) => r.finding));
  return [
    ...remarks.map((remark): Point => {
      const { id, what, kind, isSerious = false, link, isFixed, known } = remark;
      return { ...about(id), what, kind, isSerious, remark, ...(isFixed ? { how: known === "yes" || known === "in part" ? "late" : "missed" } : {}), ...(link ? { link } : {}) };
    }),
    ...findings.filter((f) => !raised.has(f.id)).map((finding): Point => {
      const { id, what, kind, isSerious = false, became } = finding;
      return { ...about(id), what, kind, isSerious, finding, ...(became === "accepted" || became === "dropped" ? {} : { how: "caught" }) };
    }),
  ]; // prettier-ignore
}

// What went wrong

export const mistakesIn = (pulls: Pull[]) => pulls.flatMap((p) => p.points).filter((p) => p.how !== undefined);

/** A kind of mistake. It is counted by pull requests, because otherwise a single big one would decide which kind comes first. */
export interface KindCount {
  kind: Kind;
  mistakes: Point[];
  /** How the pull requests that had one did, the worst that happened in each. The caught ones come first. */
  pulls: How[];
  /** Of these, how many had one that slipped through. */
  missed: number;
}

const ORDER: How[] = ["caught", "late", "missed"];
export const keyOfPull = ({ repo, number }: Pick<Pull, "repo" | "number">) => `${repo} ${number}`;

/** The kind that slipped through in the most pull requests comes first, and of two such the one that did so more often than not. "Other" is no kind to look for. */
export function kindsIn(pulls: Pull[]): KindCount[] {
  const shareOf = ({ missed, pulls }: KindCount) => missed / pulls.length;
  return [...groupBy(mistakesIn(pulls).filter((m) => m.kind !== "other"), (m) => m.kind)]
    .map(([kind, mistakes]): KindCount => {
      const worst = [...groupBy(mistakes, (m) => keyOfPull(m.pull)).values()].map((own) => Math.max(...own.map((m) => ORDER.indexOf(m.how!)))).sort();
      return { kind, mistakes, pulls: worst.map((i) => ORDER[i]!), missed: worst.filter((i) => ORDER[i] === "missed").length };
    })
    .sort((a, b) => b.missed - a.missed || shareOf(b) - shareOf(a) || KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind));
}

/** Which steps should have caught what somebody else had to raise, those with the most first. `unclear`: how many have no step. */
export function stepsIn(pulls: Pull[]): { steps: [step: Step, count: number][]; unclear: number } | undefined {
  const raised = pulls.flatMap((p) => p.points).filter((p) => p.remark && (p.remark.step || p.how));
  const noted = raised.filter((p) => p.remark!.step);
  if (noted.length < FEW_POINTS || new Set(noted.map((p) => keyOfPull(p.pull))).size < 2) return undefined;
  const steps = STEPS.map((step): [Step, number] => [step, noted.filter((p) => p.remark!.step === step).length]).filter(([, count]) => count);
  return { steps: steps.sort(([, a], [, b]) => b - a), unclear: raised.length - noted.length };
}

// What to change

export type Rule = "settle" | "app" | "kind" | "smaller";

/** One of Collie's own rules has found something. */
export interface Hit {
  /** The same in each month. */
  id: string;
  rule: Rule;
  /** Missing if it is only true for all projects together. */
  root?: string;
  project?: string;
  kind?: Kind;
  /** What shows it, and out of how many. For "smaller" there are no points, and it is the number of pull requests. */
  points: Point[];
  of: number;
}

/**
 * What Collie's own rules say, the strongest first. `isMostlyReviewing` tells whether reviewing took more than building, in one
 * project or in all.
 */
export function hitsIn(pulls: Pull[], isMostlyReviewing: (root?: string) => boolean = () => false): Hit[] {
  const projects = [...groupBy(pulls, (p) => p.root).values()].filter((own) => own.filter((p) => p.isNoted).length >= FEW_PULLS);
  const single = projects.flatMap((own) => hitsOf(own, { root: own[0]!.root, project: own[0]!.project }, isMostlyReviewing));
  const keyOf = ({ rule, kind }: Hit) => `${rule} ${kind}`;
  const all = projects.length > 1 ? hitsOf(projects.flat(), {}, isMostlyReviewing).filter((h) => !single.some((s) => keyOf(s) === keyOf(h))) : [];
  return [...single, ...all].sort((a, b) => strengthOf(b.points) - strengthOf(a.points));
}

/** A serious one counts three times. */
const strengthOf = (points: Point[]) => points.reduce((sum, p) => sum + (p.isSerious ? 3 : 1), 0);

function hitsOf(pulls: Pull[], where: Pick<Hit, "root" | "project">, isMostlyReviewing: (root?: string) => boolean): Hit[] {
  const raised = mistakesIn(pulls).filter((p) => p.remark);
  const late = raised.filter((p) => p.how === "late");
  // If nobody noted whether Claude knew it, no rule goes by it.
  const fresh = raised.filter((p) => p.remark!.known === "no");
  const seen = fresh.filter((p) => p.remark!.isSeen);
  const hit = (rule: Rule, points: Point[], of: number, kind?: Kind): Hit => ({ id: [rule, kind, where.root].filter(Boolean).join(" "), rule, ...where, points, of, ...(kind ? { kind } : {}) });
  const kinds = [...groupBy(fresh, (p) => p.kind)].filter(([kind, points]) => kind !== "other" && points.length >= FEW_POINTS && new Set(points.map((p) => keyOfPull(p.pull))).size > 1);
  return [
    ...(late.length >= FEW_POINTS ? [hit("settle", late, raised.length)] : []),
    ...(fresh.length >= FEW_POINTS && seen.length * 2 >= fresh.length ? [hit("app", seen, fresh.length)] : []),
    ...kinds.map(([kind, points]) => hit("kind", points, fresh.length, kind)),
    // Less work only counts where nothing slips through, and without a record nobody can tell.
    ...(pulls.every((p) => p.isNoted) && !raised.some((p) => p.how === "missed") && isMostlyReviewing(where.root) ? [hit("smaller", [], pulls.length)] : []),
  ];
}
