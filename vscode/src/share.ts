// How much of the work with Claude went into reviewing it, and how much of the plan a test took. Both are shares: what
// Claude Code counts says nothing by itself.

import type { Limit } from "./limits.ts";
import type { Took } from "./tallies.ts";
import { SPAN_MS } from "./tally.ts";

/** What building took, reviewing one's own work, and reviewing that of others. */
export interface Split {
  building: number;
  own: number;
  others: number;
}

/** What is known about whose pull requests these are, for each project. */
export type Whose = (root: string, pull: number) => "own" | "others" | undefined;

/** What a chat took between two times. A span at the edge counts with the part that is inside. */
const between = ({ spans }: Took, from: number, to: number) => spans.reduce((sum, [span, weight]) => sum + (weight * Math.max(0, Math.min(to, (span + 1) * SPAN_MS) - Math.max(from, span * SPAN_MS))) / SPAN_MS, 0);

/** `root` is for one project. Without it, it is for all in `took`. */
export function splitOf(took: Took[], whose: Whose, from: number, to: number, root?: string): Split {
  const split: Split = { building: 0, own: 0, others: 0 };
  for (const one of took) {
    if (root !== undefined && one.root !== root) continue;
    // A task names the pull request first that it is about. If it names none that is known, it is about what is being built.
    const { numbers = [], isPull } = one.reviews ?? {};
    // Git only knows those that are finished. The person's own are in the record long before that.
    const isOthers = (numbers.map((n) => whose(one.root, n)).find(Boolean) ?? (isPull && "others")) === "others";
    split[one.reviews ? (isOthers ? "others" : "own") : "building"] += between(one, from, to);
  }
  return split;
}

/** What the chats took between two times, of one project or of all. Undefined if Collie doesn't know all of it. */
export type WorkIn = (from: number, to: number, root?: string) => Split | undefined;

/** How much of it was reviewing one's own work. Undefined if there was no work at all. */
export function shareOf(split: Split | undefined): number | undefined {
  const all = split ? split.building + split.own + split.others : 0;
  return all ? split!.own / all : undefined;
}

export const isMostlyReviewing = (split: Split | undefined) => split !== undefined && split.own > split.building;

const WORDS: [share: number, words: string][] = [
  [0, "hardly any"],
  [0.1, "about a tenth"],
  [0.2, "about a fifth"],
  [0.25, "about a quarter"],
  [1 / 3, "about a third"],
  [0.43, "less than half"],
  [0.5, "about half"],
  [0.57, "more than half"],
  [2 / 3, "about two thirds"],
  [0.75, "about three quarters"],
  [1, "nearly all"],
];

/** As the middle of "Reviewing took … of the work". */
export const sayShare = (share: number) => WORDS.reduce((best, one) => (Math.abs(one[0] - share) < Math.abs(best[0] - share) ? one : best))[1];

/** Five hours of the plan: when they end, how much was used, and when Claude Code said so. */
export interface Window extends Limit {
  endsAt: number;
  at: number;
}

/** The rest can be from a moment before the five hours began. */
const MOST_OF_IT = 0.9;

export const FIVE_HOURS_MS = 5 * 60 * 60_000;

/**
 * How many percent of five hours a chat took, with its helpers. The plan's own number also counts what isn't on this computer,
 * so it is that at most. Undefined if nobody knows.
 */
export function partOfPlan(session: string, took: Took[], windows: Window[]): number | undefined {
  const own = took.filter((t) => t.session === session);
  const sum = (all: Took[], from: number, to: number) => all.reduce((n, one) => n + between(one, from, to), 0);
  let [percent, seen] = [0, 0];
  for (const { endsAt, at, percent: used } of windows) {
    const from = endsAt - FIVE_HOURS_MS;
    const [mine, all] = [sum(own, from, endsAt), sum(took, from, at)];
    if (!mine || !all || !used) continue;
    percent += (mine / all) * used;
    seen += mine;
  }
  return seen && seen > MOST_OF_IT * sum(own, 0, Infinity) ? percent : undefined;
}
