// What the person and Claude have changed in how they work, and whether it helped. A small change only gets a date. A big one
// is on trial until the next page about a month, one at a time in all projects, because with two nobody can tell which one helped.

import { monthOf, startOf, type Hit, type Point, type Pull } from "./month.ts";
import { KINDS, type Book, type Kind, type Shift, type Size, type Test } from "./record.ts";
import { shareOf, type WorkIn } from "./share.ts";

/** What the person has said about a change on the page. Everything else is in the record. */
export interface Choice {
  /** Instead of what Claude said. */
  size?: Size;
  /** The trial goes on for another month. */
  hasMore?: boolean;
  decided?: { how: "keep" | "drop"; at: number; /** What the trial had shown. */ result: string };
}

export interface Change extends Omit<Shift, "size" | "pull" | "branch"> {
  root: string;
  /** Every project that has it in its record, and where the old files are there. */
  records: { root: string; old?: string }[];
  project: string;
  size: Size;
  tests: Test[];
  choice: Choice;
}

/** What should get better, if it can be counted. */
export const LEFT_OPEN = "left open";
export const REVIEWING = "reviewing";
export const USING_THE_APP = "using the app";

/** So many pull requests have to be finished before one can tell anything, and as many from before stand beside them. */
export const ENOUGH = 5;

/** All that is written down, the newest first. */
export function changesIn(sources: { root: string; name: string; book: Book }[], choiceOf: (id: string) => Choice | undefined): Change[] {
  const all = sources.flatMap(({ root, name: project, book }) =>
    book.shifts.map(({ size = "small", ...shift }): Change => {
      const choice = choiceOf(shift.id) ?? {};
      return { ...shift, root, records: [{ root, ...(shift.old ? { old: shift.old } : {}) }], project, size: choice.size ?? size, tests: book.tests.filter((t) => t.change === shift.id), choice };
    }),
  );
  return inOne(all).sort((a, b) => dateOf(b) - dateOf(a));
}

/** One that is for all projects can be in the record of each of them. The first one counts. */
function inOne(all: Change[]): Change[] {
  const whole = new Map<string, Change>();
  for (const change of [...all].sort((a, b) => dateOf(a) - dateOf(b))) {
    const key = change.isEverywhere ? change.id : `${change.root}\n${change.id}`;
    const was = whole.get(key);
    const [madeAt, undoneAt] = [was?.madeAt ?? change.madeAt, was?.undoneAt ?? change.undoneAt];
    const times = { ...(madeAt ? { madeAt } : {}), ...(undoneAt ? { undoneAt } : {}) };
    const tests = was?.tests.filter((t) => !change.tests.some((other) => other.id === t.id)) ?? [];
    whole.set(key, was ? { ...was, ...times, records: [...was.records, ...change.records], tests: [...tests, ...change.tests] } : change);
  }
  return [...whole.values()];
}

/** The day that stands beside it. */
export const dateOf = ({ madeAt, at }: Change) => madeAt ?? at;

const isFor = ({ root, isEverywhere }: Pick<Change, "root" | "isEverywhere">, pull: { root: string }) => isEverywhere || pull.root === root;

// A big change on trial

export interface Trial {
  change: Change;
  from: number;
  until: number;
  /** Those with a record that were finished since then, and the last ones before. */
  pulls: Pull[];
  before: Pull[];
  /** In how many of them it went wrong. Missing if nobody can count that. */
  count?: { now: number; then: number };
  /** If reviewing should take less of the work: what it took since then, and in the month before. */
  share?: Shares;
  /** What slipped through since then, one entry for each pull request, and what a test of it said. */
  slipped: { pull: Pull; points: Point[]; test?: Test }[];
}

export interface Shares {
  now: number;
  then: number;
}

const NOTHING_KNOWN: WorkIn = () => undefined;

/** The change that is on trial, and those that wait for their turn. */
export function trialIn(changes: Change[], pulls: Pull[], work = NOTHING_KNOWN): { trial?: Trial; waiting: Change[] } {
  const big = changes.filter((c) => c.size === "big" && !c.undoneAt && !c.choice.decided).sort((a, b) => dateOf(a) - dateOf(b));
  const change = big.find((c) => c.madeAt);
  const waiting = big.filter((c) => c !== change);
  if (!change) return { waiting };
  // If it was made while another one was on trial, its own trial begins after that.
  const from = Math.max(change.madeAt!, ...changes.map((c) => c.choice.decided?.at ?? 0).filter((at) => at > change.madeAt!));
  const until = startOf(monthOf(from), change.choice.hasMore ? 2 : 1);
  const own = pulls.filter((p) => p.isNoted && isFor(change, p)).sort((a, b) => a.at - b.at);
  const [since, before] = [own.filter((p) => p.at >= from), own.filter((p) => p.at < from).slice(-ENOUGH)];
  const goesWrong = howItGoesWrong(change.better);
  const share = sharesSince(change, from, until, work);
  const slipped = since.map((pull) => ({ pull, points: pull.points.filter((p) => p.how === "missed") })).filter(({ points }) => points.length);
  return {
    waiting,
    trial: {
      change, from, until, pulls: since, before,
      ...(goesWrong && since.length && before.length ? { count: { now: since.filter(goesWrong).length, then: before.filter(goesWrong).length } } : {}),
      ...(share ? { share } : {}),
      slipped: slipped.map((s) => {
        const test = change.tests.find((t) => t.pull === s.pull.number && (t.repo ?? s.pull.repo) === s.pull.repo);
        return { ...s, ...(test ? { test } : {}) };
      }),
    },
  }; // prettier-ignore
}

/** What reviewing took since a change that should make it less, and in the month before. Undefined for any other change. */
export function sharesSince({ better, root, isEverywhere }: Change, from: number, to: number, work: WorkIn): Shares | undefined {
  if (better !== REVIEWING) return undefined;
  const [now, then] = [work(from, to, isEverywhere ? undefined : root), work(monthBefore(from), from, isEverywhere ? undefined : root)].map(shareOf);
  return now === undefined || then === undefined ? undefined : { now, then };
}

function monthBefore(at: number): number {
  const date = new Date(at);
  return date.setMonth(date.getMonth() - 1);
}

/** Whether what should get better has gone wrong in a pull request. */
function howItGoesWrong(better: string | undefined): ((pull: Pull) => boolean) | undefined {
  if (better === LEFT_OPEN) return (pull) => pull.points.some((p) => p.how === "late");
  const kind = KINDS.find((k) => k === better);
  return kind && kind !== "other" ? (pull) => pull.points.some((p) => p.kind === kind && p.how === "missed") : undefined;
}

export type Suggestion = "more" | "test" | "keep" | "drop";

/** A share that is only a little smaller can be chance. */
const CLEARLY = 0.9;

/** What fits first. */
export function suggestionOf({ change, pulls, before, count, share }: Trial): Suggestion {
  const { tests, choice, better } = change;
  const found = (which: Test["foundMore"]) => tests.filter((t) => t.foundMore === which).length;
  if (found("old") > found("new")) return "drop";
  if (pulls.length < ENOUGH && !choice.hasMore) return "more";
  if (!tests.length) return "test";
  // Of what can be counted, only these two can be told from chance with so few.
  const isLess = better === LEFT_OPEN ? count && count.now / pulls.length < count.then / before.length : share && share.now < share.then * CLEARLY;
  const isBetter = isLess ?? found("new") > found("old");
  return isBetter ? "keep" : "drop";
}

// What became of a small one

/** In how many of the finished ones it still happened since a change, and in how many of the month before. */
export function sinceThen({ madeAt, better, root, isEverywhere }: Change, pulls: Pull[]): { finished: number; now: number; before: number; then: number } | undefined {
  const goesWrong = howItGoesWrong(better);
  if (!goesWrong || !madeAt) return undefined;
  const own = pulls.filter((p) => p.isNoted && isFor({ root, isEverywhere: isEverywhere ?? false }, p));
  const [since, before] = [own.filter((p) => p.at >= madeAt), own.filter((p) => p.at < madeAt && p.at >= monthBefore(madeAt))];
  return { finished: since.length, now: since.filter(goesWrong).length, before: before.length, then: before.filter(goesWrong).length };
}

export const isInPlace = ({ madeAt, undoneAt, choice }: Change) => Boolean(madeAt) && !undoneAt && choice.decided?.how !== "drop";

// Which change goes with what the page suggests

/** What should get better with one of the rules. */
export const betterOf = ({ rule, kind }: Hit): string => (rule === "settle" ? LEFT_OPEN : rule === "app" ? USING_THE_APP : rule === "smaller" ? REVIEWING : kind!);

/** What these points have in common, if they do. Claude may have noticed something else in them. */
export function betterOfPoints(points: Point[]): string | undefined {
  if (points.every((p) => p.how === "late")) return LEFT_OPEN;
  const [kind] = [...new Set(points.map((p) => p.kind))] as [Kind];
  return points.every((p) => p.kind === kind) && kind !== "other" ? kind : undefined;
}

/** The newest change that goes after the same thing in the same project. */
export const changeFor = (changes: Change[], better: string | undefined, root: string | undefined): Change | undefined =>
  changes.find((c) => isInPlace(c) && c.better !== undefined && c.better === better && (c.isEverywhere || c.root === root));

/** Every point is from before it. */
export const isAllBefore = ({ madeAt = 0 }: Change, points: Point[]) => points.every((p) => p.pull.at < madeAt);

/** For the record, and the same each time that the page of that month is drawn. It ends with a whole word. */
export function idOfChange(says: string, month: string): string {
  const words = says.toLowerCase().normalize("NFKD").match(/[a-z0-9]+/g) ?? ["change"];
  const short = words.filter((_, i) => i === 0 || words.slice(0, i + 1).join("-").length <= 48);
  return `${short.join("-")}-${month}`;
}

/** Old pull requests in which something slipped through, for a test: the last ones before the change, those with a serious one first. */
export function casesFor(change: Change, pulls: Pull[]): Pull[] {
  const missed = (p: Pull) => p.points.filter((x) => x.how === "missed");
  const worth = (p: Pull) => missed(p).reduce((sum, x) => sum + (x.isSerious ? 3 : 1), 0);
  return pulls.filter((p) => isFor(change, p) && p.at < dateOf(change) && missed(p).length).sort((a, b) => worth(b) - worth(a) || b.at - a.at).slice(0, 3);
}
