// What the Lessons tab says: what the person keeps saying, and whether the rules they made of it hold.

import { dayOfMonth, type Lesson, type Message } from "./repeated.ts";

/** Something that the person said more than once. */
export interface LessonLine {
  id: string;
  /** In their words. */
  said: string;
  often: string;
  where: string;
  becomes: string;
  /** What to do about it. The one that fits comes first. */
  ways: ("rule" | "check")[];
  times: SaidLine[];
}

/** One time that they said it. */
export interface SaidLine {
  root: string;
  session: string;
  text: string;
  about: string;
}

/** A rule, and whether it holds. */
export interface HeldLine {
  id: string;
  rule: string;
  about: string;
  /** `waits`: nobody can say yet. */
  look: "holds" | "broken" | "waits";
  /** Words alone don't hold it, or the check misses something. */
  help?: "check" | "fix";
  /** Nobody can find it where it should be. */
  isGone?: boolean;
  times: SaidLine[];
}

export interface LessonsPage {
  lead: string;
  about: string;
  isReading: boolean;
  said: LessonLine[];
  held: HeldLine[];
  /** What the person said is no rule. */
  refused: { id: string; said: string }[];
}

/** What Collie knows about a rule that isn't in `lessons.json`. */
export interface RuleNow {
  /** The projects in which a chat is still writing it. */
  writing: string[];
  /** The projects in which it isn't, or not any more. */
  missing: string[];
}

export interface LessonFacts {
  /** Those of projects on the list. */
  lessons: [string, Lesson][];
  /** When Claude read the messages last, and how many there were. */
  read?: { at: number; count: number } | undefined;
  isReading: boolean;
  /** Whether Claude reads them by itself. */
  isOn: boolean;
  nameOf: (root: string) => string;
  ruleNow: (id: string, lesson: Lesson) => RuleNow;
  now: number;
}

const DAY_MS = 24 * 60 * 60_000;

export function lessonsPageOf(facts: LessonFacts): LessonsPage {
  const { lessons, read, isReading, isOn, now } = facts;
  const said = lessons.filter(([, l]) => !l.made && !l.noAt && !l.there).sort(([, a], [, b]) => b.times.length - a.times.length);
  const held = lessons.filter(([, l]) => !l.noAt && (l.made || l.there)).map(([id, l]) => heldLine(id, l, facts));
  const weight = { broken: 0, waits: 1, holds: 2 };
  return {
    lead: said.length ? "You have said these more than once." : !read ? "What you keep saying to Claude turns up here." : held.length ? "There is nothing new that you keep saying." : "You haven't had to say anything twice.",
    about: aboutOf(read, isReading, isOn, now),
    isReading,
    said: said.map(([id, l]) => ({ id, said: l.said, often: often(l.times.length), where: whereOf(l.times, facts), becomes: l.becomes, ways: l.fits === "check" ? ["check", "rule"] : ["rule", "check"], times: linesOf(l.times, facts) })),
    held: held.sort((a, b) => weight[a.look] - weight[b.look]),
    refused: lessons.filter(([, l]) => l.noAt).map(([id, { said }]) => ({ id, said })),
  };
}

function aboutOf(read: LessonFacts["read"], isReading: boolean, isOn: boolean, now: number): string {
  if (isReading) return "Claude is reading what you wrote in the last 30 days…";
  const next = isOn ? "Claude reads them once a week." : "Claude only reads them when you ask for it.";
  if (!read) return `So that you only have to say it once. For that, Claude reads your own messages of the last 30 days.${isOn ? "" : " It only does so when you ask for it."}`;
  return `From ${count(read.count, "message")} of yours in the last 30 days, read ${when(read.at, now)}. ${next}`;
}

function heldLine(id: string, lesson: Lesson, facts: LessonFacts): HeldLine {
  const { made, there, rule, times } = lesson;
  const { nameOf, now, read } = facts;
  if (!made) {
    const about = `In ${there!.file} of ${nameOf(there!.root)}, and you had to say it ${often(times.length)} in the last 30 days. Words alone don't hold it.`;
    return { id, rule: there!.line, about, look: "broken", help: "check", times: linesOf(times, facts) };
  }
  const { how, at, again, stops } = made;
  const { writing, missing } = facts.ruleNow(id, lesson);
  const base = { id, rule, times: linesOf(again, facts) };
  if (writing.length) return { ...base, look: "waits", about: `Claude is writing ${how === "check" ? "the check" : "it down"} in ${list(writing.map(nameOf))}.` };
  if (missing.length) return { ...base, look: "waits", isGone: true, about: how === "check" ? `There is no such check in ${list(missing.map(nameOf))}.` : `It isn't in the rules of ${list(missing.map(nameOf))} with these words.` };
  const since = `A ${how} ${sinceDay(at, now)}`;
  const stopped = how === "check" && stops.length ? ` It stopped Claude ${often(stops.length)}.` : "";
  if (again.length) {
    const why = how === "check" ? "The check misses something." : "Words alone don't hold it.";
    return { ...base, look: "broken", about: `${since}, and you had to say it again ${often(again.length)}.${stopped} ${why}`, help: how === "check" ? "fix" : "check" };
  }
  if (!read || read.at < at) return { ...base, look: "waits", about: `${since}.${stopped} Whether it holds shows after Claude has read your messages again.` };
  return { ...base, look: "holds", about: `${since}.${stopped || " You haven't had to say it again."}` };
}

const whereOf = (times: Message[], { nameOf }: LessonFacts) => list([...new Set(times.map((m) => m.root))].map(nameOf));

const linesOf = (times: Message[], { nameOf }: LessonFacts): SaidLine[] =>
  times.toReversed().map(({ root, session, at, text }) => ({ root, session, text: text.length > 160 ? `${text.slice(0, 160)}…` : text, about: `${nameOf(root)} · ${dayOfMonth(at)}` }));

const count = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;
const often = (n: number) => (n === 1 ? "once" : n === 2 ? "twice" : `${n} times`);
const list = (names: string[]) => (names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

const midnight = (at: number) => new Date(at).setHours(0, 0, 0, 0);
/** Whole days, by the calendar. Rounded, because some days have 23 or 25 hours. */
const daysSince = (at: number, now: number) => Math.round((midnight(now) - midnight(at)) / DAY_MS);

const when = (at: number, now: number) => ["today", "yesterday"][daysSince(at, now)] ?? `on ${dayOfMonth(at)}`;

function sinceDay(at: number, now: number): string {
  const days = daysSince(at, now);
  return ["since today", "since yesterday"][days] ?? `for ${days < 14 ? count(days, "day") : count(Math.floor(days / 7), "week")}`;
}
