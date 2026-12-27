// Words and small parts that everything on the page about a month has in common.

import { startOf, type Point } from "./month.ts";
import type { Step } from "./record.ts";

/** What the person can do on the page. `root` is a project, and `id` one of the changes in how they work. */
export type MonthDo =
  | { do: "read" }
  | { do: "ask" }
  | { do: "own" }
  | { do: "writeDown"; root: string; repo: string }
  | { do: "try" | "notNow" | "takeBack" | "watch"; id: string }
  | { do: "unwatch"; says: string }
  | { do: "test" | "keep" | "drop" | "more" | "putBack" | "itsTurn" | "isSmall" | "isBig"; id: string }
  | { do: "runOld"; id: string; repo: string; number: number };
export type MonthButton = [what: MonthDo, label: string];

/** One line of a list that folds out. */
export interface PointRow {
  number: string;
  link?: string;
  what: string;
  about: string;
}

const inEnglish = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-GB", options);
const nameWith = inEnglish({ month: "long" });
const dayWith = inEnglish({ day: "numeric", month: "long" });

/** For example "December". */
export const nameOfMonth = (month: string) => nameWith.format(startOf(month));
export const dayOf = (at: number) => dayWith.format(at);

export const plural = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;
export const upper = (s: string) => s[0]!.toUpperCase() + s.slice(1);
export const listed = (all: string[]) => (all.length < 2 ? (all[0] ?? "") : `${all.slice(0, -1).join(", ")} and ${all.at(-1)}`);
export const isAre = (n: number) => (n === 1 ? "is" : "are");

export function pointRow(point: Point): PointRow {
  const { what, pull, isSerious } = point;
  const link = point.link ?? pull.page;
  return { number: `#${pull.number}`, what, about: upper([isSerious && "serious", ...toldOf(point)].filter(Boolean).join(", ")), ...(link ? { link } : {}) };
}

/** The steps of the work, in the middle of a sentence. */
export const THE_STEP: Record<Step, string> = { ticket: "the ticket", spec: "the spec", build: "the build", review: "the review", pr: "the pull request's text" };

const FINDING = { fixed: "found by Claude's review, and fixed", accepted: "found by Claude's review, and it can stay", dropped: "found by Claude's review, and dropped again", open: "found by Claude's review, and nobody noted that it was settled" };

function toldOf({ how, remark, finding }: Point): (string | false | undefined)[] {
  if (finding) return [FINDING[finding.became ?? "open"], finding.why];
  const { known, before, isFixed, isSeen, from, step } = remark!;
  const words = isFixed === undefined ? "nobody noted whether it led to a change" : how === undefined ? (step ? "right, but not fixed here" : "needed no change") : how === "late" ? (known === "yes" ? "on Claude's list before" : "partly on Claude's list before") : known === "no" ? "new to Claude" : "nobody noted whether Claude knew it";
  return [words, before, isSeen && "found by using the app", from === "CI" ? "found by CI" : from === "bot" && "found by a bot", step && `${THE_STEP[step]} should have caught it`];
}
