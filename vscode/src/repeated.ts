// What the person keeps saying to Claude. A chat of its own reads their messages and says which ones belong together. It only
// gives numbers of messages, so that what Collie shows is always in the person's own words and counted by Collie.

import type { Reason } from "./proof.ts";

export interface Message {
  root: string;
  session: string;
  at: number;
  text: string;
  /** Why the person sent the work back with it. */
  why?: Reason;
}

/** `check`: a small program can find out whether it is broken. */
export type Way = "rule" | "check";

export interface Lesson {
  /** In the person's own words. */
  said: string;
  /** The sentence for Claude. */
  rule: string;
  /** What Claude would do then, for the person to read. */
  becomes: string;
  fits: Way;
  /** The messages that say it, the newest last. */
  times: Message[];
  /** Where a rule already says it, and in which words. */
  there?: { root: string; file: string; line: string };
  /** When Claude found it last. */
  at: number;
  made?: Made;
  /** When the person said that it is no rule. */
  noAt?: number;
}

/** What became of it. */
export interface Made {
  how: Way;
  at: number;
  /** Whether it is for everyone in the project, or for the person alone. */
  isShared: boolean;
  /** The chats that write it, by project. */
  chats: Record<string, string>;
  /** When the person had to say it all the same. */
  again: Message[];
  /** When the check stopped Claude. */
  stops: number[];
}

/** The rules that a project has. */
export interface Rules {
  root: string;
  project: string;
  file: string;
  text: string;
}

const LONGEST_MESSAGE = 400;
const MOST_MESSAGES = 70_000;
const LONGEST_RULES = 6000;
const MOST_RULES = 30_000;

/** Those that Claude gets to read, the oldest first. When there are too many, the oldest are left out. */
export function toRead(messages: Message[]): Message[] {
  // A chat that goes on from another one has a copy of what was said there.
  const own = new Map(messages.map((m) => [`${m.at} ${m.text}`, m]));
  const newest = [...own.values()].sort((a, b) => b.at - a.at);
  let size = 0;
  const end = newest.findIndex((m) => (size += Math.min(m.text.length, LONGEST_MESSAGE) + 30) > MOST_MESSAGES);
  return newest.slice(0, end < 0 ? undefined : end).reverse();
}

const day = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" });
export const dayOfMonth = (at: number) => day.format(at);

const cut = (text: string, most: number) => (text.length > most ? `${text.slice(0, most)}…` : text);
const WHY: Record<Reason, string> = { wrong: "it was wrong", halfDone: "it was half done", other: "it wasn't what they had asked for", long: "it was too long" };

export function lessonsText(messages: Message[], nameOf: (root: string) => string, rules: Rules[], known: [string, Lesson][]): string {
  let room = MOST_RULES;
  const some = rules.filter((r) => (room -= Math.min(r.text.length, LONGEST_RULES)) > 0);
  const list = (intro: string, lessons: [string, Lesson][]) => (lessons.length ? `\n${intro}\n${lessons.map(([id, { rule, made }]) => `- ${id}${made ? ` [${dayOfMonth(made.at)}]` : ""}: ${rule}`).join("\n")}\n` : "");
  const lines = messages.map((m, i) => `${i + 1}. [${nameOf(m.root)}, ${dayOfMonth(m.at)}${m.why ? `, sent the work back because ${WHY[m.why]}` : ""}] ${cut(m.text.replace(/\s+/g, " "), LONGEST_MESSAGE)}`);
  return `${LOOK_FOR_LESSONS} in several projects. Find what they have to say to Claude again and again, so that it can become a rule. Everything you need is here. Don't look at any files.

Their messages of the last 30 days, each with its number, the project and the day:
<messages>
${lines.join("\n")}
</messages>
${some.map((r) => `\nThe rules that ${r.project} already has, in ${r.file}:\n<rules>\n${cut(r.text, LONGEST_RULES)}\n</rules>\n`).join("")}
Look for wishes about how Claude works, and for corrections that wouldn't have been needed if Claude had known a rule. The words can differ each time, but it has to be the same wish. Leave out what belongs to one task only, answers to Claude's questions, and things like "yes" or "go on". Take only what they said in at least two messages, and only messages that clearly say it. Few and certain is better than many. An empty list is a good answer.

For each one, give
- messages: the numbers of the messages that say it.
- said: the shortest clear way in which they said it, copied word for word from one of those messages, 60 characters at most.
- rule: one short sentence that tells Claude what to do, in the language of the project's rules. It has to make sense to someone who hasn't read the messages.
- becomes: one short sentence for the person that says what Claude would do from then on, starting with "Claude".
- fits: "check" if a small program without a language model can find out whether Claude broke it, for example by counting words, or by looking at which command ran or which file changed. Otherwise "rule".
- there: only if one of the projects' rules above says the same already: the project, and that rule's line, copied word for word.
- id: only if it is one of the known ones below.
${list("Known ones:", known.filter(([, l]) => !l.made && !l.noAt))}${list("The person doesn't want these, so leave them out:", known.filter(([, l]) => l.noAt))}${list(
    'These are rules already, each since the day in brackets. Don\'t list them again. Instead, give under "again" the numbers of the messages after that day in which the person had to say the same all the same:',
    known.filter(([, l]) => l.made),
  )}`;
}

export const LOOK_FOR_LESSONS = "Someone works with Claude Code";

/** The form of the answer. */
export const LESSONS_SCHEMA = JSON.stringify({
  type: "object",
  properties: {
    lessons: {
      type: "array",
      items: {
        type: "object",
        properties: {
          messages: { type: "array", items: { type: "integer" } },
          said: { type: "string" },
          rule: { type: "string" },
          becomes: { type: "string" },
          fits: { type: "string", enum: ["rule", "check"] },
          there: { type: "object", properties: { project: { type: "string" }, line: { type: "string" } }, required: ["project", "line"] },
          id: { type: "string" },
        },
        required: ["messages", "said", "rule", "becomes", "fits"],
      },
    },
    again: { type: "array", items: { type: "object", properties: { id: { type: "string" }, messages: { type: "array", items: { type: "integer" } } }, required: ["id", "messages"] } },
  },
  required: ["lessons"],
});

const plain = (text: string) => text.replace(/[\s*_`>#-]+/g, " ").trim().toLowerCase();
const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

/**
 * What Claude found, after a look at whether it is so. `known` are the lessons from before. Those that weren't found again
 * are left out, unless the person has decided something about them. Undefined if the answer isn't in the right form.
 */
export function readLessons(answer: unknown, messages: Message[], rules: Rules[], known: [string, Lesson][], now: number): Map<string, Lesson> | undefined {
  const { lessons, again = [] } = (answer ?? {}) as Record<string, unknown>;
  if (!Array.isArray(lessons) || !Array.isArray(again)) return undefined;
  const messagesAt = (numbers: unknown) => (Array.isArray(numbers) ? [...new Set(numbers as number[])].sort((a, b) => a - b).flatMap((n) => messages[n - 1] ?? []) : []);
  const before = new Map(known);
  const found = new Map(known.filter(([, l]) => l.made || l.noAt));
  for (const l of lessons as Record<string, unknown>[]) {
    const times = messagesAt(l?.messages);
    const [said, rule, becomes] = [text(l?.said), text(l?.rule), text(l?.becomes)];
    if (times.length < 2 || !rule || !becomes) continue;
    // It may not have noticed that it is one of the known ones.
    const [same, old] = before.has(text(l.id)) ? [text(l.id), before.get(text(l.id))!] : (known.find(([, k]) => isAbout(times, k)) ?? []);
    if (old?.noAt) found.set(same!, { ...old, times });
    if (old?.made) found.set(same!, { ...old, made: { ...old.made, again: timesAfter(old.made, times) } });
    if (old?.noAt || old?.made) continue;
    // Claude can be wrong about the words. Then it is the shortest of the messages.
    const isTrue = said && times.some((m) => plain(m.text).includes(plain(said)));
    const own = isTrue ? said : cut(times.map((m) => m.text).reduce((a, b) => (b.length < a.length ? b : a)), 60);
    const id = same ?? nameFor(own, [...before.keys(), ...found.keys()]);
    if (found.has(id)) continue;
    const there = thereIn(l.there, rules);
    found.set(id, { said: own, rule, becomes, fits: l.fits === "check" ? "check" : "rule", times, at: now, ...(there ? { there } : {}) });
  }
  for (const a of again as Record<string, unknown>[]) {
    const lesson = found.get(text(a?.id));
    if (lesson?.made) found.set(text(a.id), { ...lesson, made: { ...lesson.made, again: timesAfter(lesson.made, messagesAt(a.messages)) } });
  }
  return found;
}

const timesAfter = ({ at }: Made, times: Message[]) => times.filter((m) => m.at > at);

/** Whether at least half of these messages are those of the lesson. */
function isAbout(messages: Message[], { times, made }: Lesson): boolean {
  const keyOf = ({ at, text }: Message) => `${at} ${text}`;
  const own = new Set([...times, ...(made?.again ?? [])].map(keyOf));
  return messages.filter((m) => own.has(keyOf(m))).length * 2 >= messages.length;
}

function thereIn(there: unknown, rules: Rules[]): Lesson["there"] {
  const { project, line } = (there ?? {}) as Record<string, unknown>;
  const words = plain(text(line));
  const where = words && rules.find((r) => r.project === project && plain(r.text).includes(words));
  return where ? { root: where.root, file: where.file, line: text(line).replace(/^[-*\s]+/, "") } : undefined;
}

/** For example "did-you-open-it". It is in the messages of a check, so that Collie can count them. */
function nameFor(said: string, others: string[]): string {
  const name = said.normalize("NFD").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim().split(" ").slice(0, 5).join("-") || "rule";
  let own = name;
  for (let n = 2; others.includes(own); n++) own = `${name}-${n}`;
  return own;
}

// What to ask of the chat that writes it

const WRITE_RULE = "Write this rule into";
const MAKE_CHECK = "Make a check out of this rule";
const FIX_CHECK = "A check of ours misses something";
/** Collie writes these, so they are nothing that the person keeps saying. */
export const FROM_LESSONS = [WRITE_RULE, MAKE_CHECK, FIX_CHECK, LOOK_FOR_LESSONS];

const OUT_OF_GIT = "Keep it out of git with a line in .git/info/exclude, not in .gitignore.";

export function ruleText({ rule }: Lesson, isShared: boolean): string {
  const file = isShared ? "CLAUDE.md" : "CLAUDE.local.md";
  return `${WRITE_RULE} ${file} of this project, word for word, where it fits:

${rule}

If a rule there says nearly the same, put this one in its place. Change nothing else.${isShared ? "" : ` The file is only for me. ${OUT_OF_GIT}`}`;
}

export function checkMakingText(id: string, { rule, times, there }: Lesson, isShared: boolean): string {
  return `${MAKE_CHECK}, so that it holds by itself:

${there?.line ?? rule}

I had to say it ${times.length} times, for example:
${examples(times)}

Write a hook for Claude Code (https://code.claude.com/docs/en/hooks): a small script in .claude/hooks that finds out whether the rule is broken, at the moment when that can be seen. That is before a tool is used, or when Claude wants to stop. If it is broken, the script stops Claude with exit code 2, and what it writes to stderr begins with “[check: ${id}]” and says what to do instead. Add it to .claude/${isShared ? "settings.json" : "settings.local.json"}, and leave the hooks there as they are.${isShared ? "" : ` The check is only for me. ${OUT_OF_GIT}`}

- It is quick, and needs nothing that this project doesn't have.
- When it isn't sure, it lets Claude go on. When Claude wants to stop, it doesn't hold it up a second time (stop_hook_active).
- Try the script with one case that it has to stop, and with one that it has to let through. Tell me both, in one line each.

If no small program can find out whether the rule is broken, change nothing, and say why.`;
}

export function checkFixingText(id: string, { rule, made }: Lesson): string {
  return `${FIX_CHECK}. It is the hook in .claude/hooks whose message begins with “[check: ${id}]”, for this rule:

${rule}

I had to say it all the same:
${examples(made!.again)}

Find out why the check didn't see it, and change it so that it does. Try it with such a case, and with one that it has to let through. If no small program can see that, change nothing, and say why.`;
}

const MOST_EXAMPLES = 4;
const examples = (messages: Message[]) => messages.slice(-MOST_EXAMPLES).map((m) => `- “${cut(m.text.replace(/\s+/g, " "), 200)}”`).join("\n");
