// What the page about a month says about the changes in how the person works: the big one that is on trial, and all that was
// tried before.

import type { Pull } from "./month.ts";
import { dayOf, listed, plural, pointRow, type MonthButton, type PointRow } from "./monthWords.ts";
import { KINDS, type Test } from "./record.ts";
import { sayShare, type WorkIn } from "./share.ts";
import { sayBetter } from "./trialText.ts";
import { dateOf, ENOUGH, LEFT_OPEN, REVIEWING, sharesSince, sinceThen, suggestionOf, trialIn, type Change, type Shares, type Suggestion, type Trial } from "./trials.ts";

export interface TrialCard {
  /** "Decide today", if it is time for that. */
  heading: string;
  says: string;
  where: string;
  about: string;
  /** What should get better, and whether it did. */
  better: string;
  /** What slipped through. It folds out, with a part for each pull request. */
  slipped?: { text: string; button?: MonthButton; count: number; parts: SlippedPart[] } | undefined;
  suggestion: string;
  /** What a test takes. */
  cost: string;
  /** The first one is what Collie suggests, if it suggests something. */
  buttons: MonthButton[];
  isDue: boolean;
}

interface SlippedPart {
  points: PointRow[];
  text: string;
  button?: MonthButton;
}

export interface TriedRow {
  day: string;
  says: string;
  where: string;
  about: string;
  buttons: MonthButton[];
}

const whereOf = ({ project, isEverywhere }: Change) => (isEverywhere ? "All projects" : project);
const times = (n: number) => (n === 0 ? "never" : n === 1 ? "once" : n === 2 ? "twice" : n === 3 ? "three times" : `${n} times`);
const inSome = (n: number, of: number) => (of === 1 ? (n ? "in the only one" : "not in the only one") : n === 0 ? `in none of the ${of}` : n === of ? `in all ${of}` : `in ${n} of the ${of}`);

/** One review of a pull request takes so much of the five hours of a plan, in percent. Two or three of them, each way. */
const [LEAST, MOST] = [2 * 2 * 3, 3 * 2 * 5];
const COST = `A test takes roughly ${LEAST} to ${MOST}% of the five hours of your plan.`;
const ONLY_THEN = "It only starts when you send it.";

/** What Collie knows about what the chats took. */
export interface Effort {
  work: WorkIn;
  /** How many percent of five hours of the plan a chat took at most. */
  partOfPlan: (session: string) => number | undefined;
}

function costText(tests: Test[], { partOfPlan }: Effort): string {
  const last = [...tests].sort((a, b) => b.at - a.at).map((t) => t.chat && partOfPlan(t.chat)).find((p) => p !== undefined && p !== "");
  if (typeof last === "number") return `The last test took ${last < 1 ? "less than 1" : `at most ${Math.round(last)}`}% of the five hours of your plan. ${ONLY_THEN.replace("It", "Another one")}`;
  return tests.length ? "" : `${COST} ${ONLY_THEN}`;
}

const LABELS: Record<Suggestion, string> = { test: "Test it", keep: "Keep", drop: "Drop", more: "One more month" };
/** The end of "Suggestion:". */
const SUGGESTS: Record<Suggestion, string> = { test: "test it", keep: "keep it", drop: "drop it", more: "one more month" };

export function trialCard(changes: Change[], pulls: Pull[], effort: Effort, now: number): TrialCard | undefined {
  const { trial } = trialIn(changes, pulls, effort.work);
  if (!trial) return undefined;
  const { change, from, until, slipped } = trial;
  const isDue = now >= until;
  const suggestion = suggestionOf(trial);
  const finished = trial.pulls.length ? plural(trial.pulls.length, "pull request") : "No pull request";
  const all: Suggestion[] = isDue ? ["test", "keep", "drop", ...(change.choice.hasMore ? [] : ["more" as const])] : ["test", "drop"];
  const ordered = isDue ? [suggestion, ...all.filter((s) => s !== suggestion)] : all;
  return {
    heading: isDue ? "Decide today" : "On trial",
    says: change.what,
    where: whereOf(change),
    about: isDue ? `On trial since ${dayOf(from)}. ${finished} finished since then.` : `On trial since ${dayOf(from)}. ${finished} finished so far. You decide on ${dayOf(until)}.`,
    better: betterText(trial),
    slipped: slippedText(change, slipped),
    suggestion: isDue ? `${whyOf(trial, suggestion)} Suggestion: ${SUGGESTS[suggestion]}.` : testsText(change),
    cost: costText(change.tests, effort),
    buttons: ordered.map((s): MonthButton => [{ do: s, id: change.id }, LABELS[s]]),
    isDue,
  };
}

/** What should get better, and whether it did. */
export function betterText({ change: { better }, count, share, pulls, before, slipped }: Trial): string {
  if (!better) return "";
  // What it takes never stands alone.
  if (share) return `${sharesText(share)}${slipped.length || !pulls.length ? "" : " Nothing slipped through since then."}`;
  const goal = `It should see to it that ${sayBetter(better)}.`;
  if (!count) return pulls.length && !before.length && better !== REVIEWING ? `${goal} There is nothing from before to compare it with.` : goal;
  const what = better === LEFT_OPEN ? "Something that Claude knew about was left open" : `Claude's review missed something about ${better}`;
  const chance = better === LEFT_OPEN ? "" : " With so few, that can be chance.";
  return `${what} ${inSome(count.now, pulls.length)} since then, and ${inSome(count.then, before.length)} before.${chance}`;
}

export const sharesText = ({ now, then }: Shares) => `Reviewing took ${sayShare(now)} of the work since then, and ${sayShare(then)} in the month before.`;

function whyOf({ change, pulls }: Trial, suggestion: Suggestion): string {
  const tests = testsText(change);
  if (suggestion === "drop" && /^The old way/.test(tests)) return tests;
  if (suggestion === "more") return `Too early to tell: ${pulls.length ? `only ${pulls.length}` : "none"} of the ${ENOUGH} pull requests that it takes ${pulls.length === 1 || !pulls.length ? "is" : "are"} finished.`;
  if (suggestion === "test") return "Nobody has tested it yet.";
  return `${tests} ${suggestion === "keep" ? "What should get better did." : "What should get better didn't."}`;
}

/** What the tests said, those of a single pull request included. */
function testsText({ tests }: Change): string {
  const found = (which: string) => tests.filter((t) => t.foundMore === which).length;
  if (!tests.length) return "";
  const [olds, news] = [found("old"), found("new")];
  return olds > news ? "The old way found more when both were tried." : news > olds ? "The new way found more when both were tried." : "Neither way found more when both were tried.";
}

function slippedText({ id }: Change, slipped: Trial["slipped"]): TrialCard["slipped"] {
  if (!slipped.length) return undefined;
  const parts = slipped.map(({ pull, points, test }): SlippedPart => {
    const them = points.length === 1 ? "it" : "them";
    if (test) return { points: points.map(pointRow), text: test.foundMore === "old" ? `The old way finds ${them}.` : `The old way doesn't find ${them} either.` };
    return { points: points.map(pointRow), text: `Nobody has checked yet whether the old way finds ${them}.`, button: [{ do: "runOld", id, repo: pull.repo, number: pull.number }, "Run the old way on it"] };
  });
  const count = slipped.reduce((sum, { points }) => sum + points.length, 0);
  const [only] = parts;
  const numbers = (all: Trial["slipped"]) => listed(all.map(({ pull }) => `#${pull.number}`));
  const lead = `${count === 1 ? "One point" : `${count} points`} slipped through, in ${numbers(slipped)}.`;
  if (parts.length === 1) return { count, parts: [{ points: only!.points, text: "" }], text: `${lead} ${only!.text}`, ...(only!.button ? { button: only!.button } : {}) };
  const [open, olds] = [slipped.filter((s) => !s.test), slipped.filter((s) => s.test?.foundMore === "old")];
  const rest = [
    olds.length ? `The old way finds what did in ${numbers(olds)}.` : open.length < slipped.length && "The old way doesn't find more where it was tried.",
    open.length > 0 && (open.length === slipped.length ? "Nobody has checked yet whether the old way finds them." : `Nobody has checked ${numbers(open)} yet.`),
  ];
  return { count, parts, text: [lead, ...rest].filter(Boolean).join(" ") };
}

// All that was changed

/** What became of a change, for its line under a kind of mistake as well. */
export function sinceText(change: Change, pulls: Pull[], work?: WorkIn): string {
  const { madeAt, better, isEverywhere, project } = change;
  const share = work && madeAt && sharesSince(change, madeAt, Infinity, work);
  if (share) return sharesText(share);
  const since = sinceThen(change, pulls);
  if (!since || !madeAt) return "";
  const where = isEverywhere ? "" : ` in ${project}`;
  if (!since.finished) return `Nothing was finished${where} since then, so nobody can tell yet.`;
  const isKind = KINDS.some((k) => k === better);
  if (!since.now) return `${isKind ? "The review hasn't missed it" : "Nothing was left open"}${where} since then. In the month before, ${since.then ? `that happened ${times(since.then)}` : "it didn't happen either"}.`;
  return `${isKind ? "The review missed it" : "Something was left open"}${where} ${times(since.now)} since then, and ${times(since.then)} in the month before.`;
}

/** The change that goes after a kind of mistake, as one more sentence. */
export const lookedForText = (change: Change, pulls: Pull[]) => `The review has looked for this since ${dayOf(dateOf(change))}. ${sinceText(change, pulls).replace(/^The review/, "It")}`;

export function triedRows(changes: Change[], pulls: Pull[], work: WorkIn): TriedRow[] {
  const { trial, waiting } = trialIn(changes, pulls, work);
  return changes.map((change) => ({ day: dayOf(dateOf(change)), says: change.what, where: whereOf(change), ...triedText(change, pulls, work, trial, waiting) }));
}

function triedText(change: Change, pulls: Pull[], work: WorkIn, trial: Trial | undefined, waiting: Change[]): Pick<TriedRow, "about" | "buttons"> {
  const { id, size, madeAt, undoneAt, choice } = change;
  const say = (...parts: (string | false | undefined)[]) => parts.filter(Boolean).join(" ");
  const { decided } = choice;
  if (decided?.how === "keep") return { about: say("Big change.", decided.result, `You kept it on ${dayOf(decided.at)}.`), buttons: [] };
  if (decided) {
    const isBack = undoneAt || !madeAt;
    return { about: say("Big change.", decided.result, `You dropped it on ${dayOf(decided.at)}.`, !isBack && "The old version isn't back yet."), buttons: isBack ? [] : [[{ do: "putBack", id }, "Put it back"]] };
  }
  if (undoneAt) return { about: `Undone on ${dayOf(undoneAt)}.`, buttons: [] };
  if (size === "small") return { about: say("Small change.", sinceText(change, pulls, work)), buttons: [[{ do: "isBig", id }, "Put it on trial"]] };
  const isSmall: MonthButton = [{ do: "isSmall", id }, "It needs no trial"];
  if (trial?.change === change) return { about: `Big change, on trial until ${dayOf(trial.until)}.`, buttons: [isSmall] };
  if (!waiting.includes(change)) return { about: "Big change.", buttons: [] };
  if (madeAt) return { about: "Big change. Its own trial begins when the other one is decided, because with two at once nobody can tell which one helped.", buttons: [isSmall] };
  return trial ? { about: `Big change. It waits until you have decided about “${trial.change.what}”.`, buttons: [] } : { about: "Big change. It has waited, and now it is its turn.", buttons: [[{ do: "itsTurn", id }, "Try it now"]] };
}

/** One line for Claude, so that it doesn't suggest what is there already. */
export const changedText = (change: Change) => `${dayOf(dateOf(change))}, for ${change.isEverywhere ? "all projects" : change.project}: ${change.what}`;
