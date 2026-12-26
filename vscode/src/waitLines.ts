// What Collie says about who waited for whom, in the Lines tab.

import { projectOf } from "./projects.ts";
import { dayOf, hoursOf, lasting, leadOf, reasonsOf, type Asked, type Day, type Reason, type Stretch } from "./waits.ts";

export interface DayLines {
  lead: string;
  /** When the day began, for example "9:12". */
  since: string;
  worked: string;
  waited: string;
  /** The hours above the bars. `at` is in percent. */
  hours: { text: string; at: number }[];
}

/** One thing that chats waited for. */
export interface ReasonLine {
  id: string;
  root?: string;
  text: string;
  /** What comes after the text, as code. */
  object?: string;
  about: string;
  /** What would help: to allow it for good, to be reminded, or to write down an answer. */
  help?: "allow" | "remind";
  questions?: QuestionLine[];
}

export interface QuestionLine {
  root: string;
  question: string;
  about: string;
  /** What to ask of Claude so that nobody has to answer this again. */
  task?: string;
}

const clock = (hour: number, minute: number) => `${hour}:${String(minute).padStart(2, "0")}`;

export function dayLines(day: Day): DayLines {
  const at = new Date(day.from);
  return {
    lead: leadOf(day),
    since: clock(at.getHours(), at.getMinutes()),
    worked: lasting(day.worked),
    waited: lasting(day.waited),
    hours: hoursOf(day).map(({ hour, at }) => ({ text: clock(hour, 0), at })),
  };
}

/** Time goes on, but the page is only drawn again once a minute for that. */
export function today(stretches: Stretch[], now: number): Day | undefined {
  return dayOf(stretches, now - (now % 60_000));
}

const times = (n: number) => (n === 1 ? "once" : n === 2 ? "twice" : `${n} times`);
const upper = (s: string) => s[0]!.toUpperCase() + s.slice(1);

/** `isAllowed` says whether nobody asks that any more. */
export function reasonLines(stretches: Stretch[], now: number, isAllowed: (root: string, rules: string[]) => boolean, reminds: boolean): ReasonLine[] {
  return reasonsOf(stretches, now).filter((r) => !(r.root && r.allRules && isAllowed(r.root, r.allRules))).map((r) => {
    const { what, root, n, ms, longest, questions } = r;
    const often = `${upper(times(n))}, ${lasting(ms)} in all`;
    if (what === "allow") {
      const { verb = "", object, yes, no, rules } = r;
      const said = no ? ` You said no ${times(no)}.` : yes >= n ? " You said yes every time." : "";
      const isFiles = verb === "Change" || verb === "Write";
      const text = object || !isFiles ? `To ${verb.toLowerCase()}` : "To change files";
      return { id: idOf(r), ...(root ? { root } : {}), text, ...(object ? { object } : {}), about: `${root ? `${projectOf(root).name} · ` : ""}${often}.${said}`, ...(rules ? { help: "allow" as const } : {}) };
    }
    const about = `${often}${n > 1 && longest < ms ? `, the longest ${lasting(longest)}` : ""}.`;
    if (what === "answer") return { id: what, text: "For an answer", about, questions: (questions ?? []).slice(0, MOST_QUESTIONS).map(questionLine) };
    if (what === "plan") return { id: what, text: "For you to read a plan", about };
    return { id: what, text: "For you to look at finished work", about: reminds ? `${about} You get a reminder.` : about, ...(reminds ? {} : { help: "remind" as const }) };
  });
}

const MOST_QUESTIONS = 10;

export const idOf = ({ root, verb, object, allRules }: Pick<Reason, "root" | "verb" | "object" | "allRules">) => [root, allRules?.join() ?? `${verb} ${object}`].join(" ");

/** How the task begins that Collie writes for it. */
export const WRITE_ANSWER = "Write an answer of mine";

function questionLine({ root, question, answer, n }: Asked): QuestionLine {
  const about = `${projectOf(root).name} · asked ${times(n)}${answer ? `. You said “${answer}”.` : ""}`;
  const task = `${WRITE_ANSWER} into this project's CLAUDE.md, as a short rule where it fits, so that nobody has to ask again. Change nothing else. The question was “${question}”, and I said “${answer}”.`;
  return { root, question, about, ...(answer ? { task } : {}) };
}
