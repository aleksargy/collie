// What the skills write down about a project's pull requests: what Claude's own review found, and what colleagues and CI
// found after that. Also what was changed in how the person and Claude work, and what a test of that said. The format is in
// docs/record.md.

import * as path from "node:path";

export const RECORD = path.join(".claude", "audit", "record.jsonl");

/** What belongs to each kind of mistake. If two fit, the upper one counts. */
export const KIND_IS = {
  "access rights": "Someone, or a program, may see or do too much or too little",
  "lost or wrong data": "What's stored or worked out is wrong, missing or out of order",
  "two places that contradict each other": "Code, texts or settings say different things about the same",
  "what's on show after a click": "The data is right, but the screen shows something old, wrong or nothing",
  "release and start-up": "It only breaks when it's built, released, migrated or started",
  speed: "It takes too long, or loads far more than it needs",
  wording: "A text is unclear, misleading or missing",
  other: "Nothing above fits",
};
export type Kind = keyof typeof KIND_IS;
export const KINDS = Object.keys(KIND_IS) as Kind[];

/** What every line has. */
interface Line {
  /** When it was written first. */
  at: number;
  repo?: string;
  branch?: string;
  /** The pull request's number. */
  pull?: number;
}

/** A skill has begun. */
export interface Start extends Line {
  skill: string;
  /** That of the pull request. */
  title?: string;
}

const ENDS = ["fixed", "accepted", "dropped", "open"] as const;

/** What Claude's own review found. */
export interface Finding extends Line {
  id: string;
  what: string;
  isSerious?: boolean;
  kind: Kind;
  became?: (typeof ENDS)[number];
  why?: string;
}

const KNOWN = ["yes", "in part", "no"] as const;
const SOURCES = ["colleague", "CI", "bot"] as const;
/** The steps of the work, in this order. `pr`: the pull request's own text, its title and its commits. */
export const STEPS = ["ticket", "spec", "build", "review", "pr"] as const;
export type Step = (typeof STEPS)[number];

/** What a colleague, CI or a review bot found. What nobody noted is missing. */
export interface Remark extends Line {
  id: string;
  from?: (typeof SOURCES)[number];
  what: string;
  /** Whether it was on Claude's own list before. */
  known?: (typeof KNOWN)[number];
  finding?: string;
  /** What had become of it until then. */
  before?: string;
  /** Whether it led to a change. */
  isFixed?: boolean;
  isSerious?: boolean;
  /** Someone saw it in the app, and not in the code. */
  isSeen?: boolean;
  /** The first step that should have caught it. */
  step?: Step;
  kind: Kind;
  link?: string;
}

const SIZES = ["small", "big"] as const;
export type Size = (typeof SIZES)[number];

/** Something in how the person and Claude work has changed, for example a skill. */
export interface Shift extends Line {
  id: string;
  /** What is different now. */
  what: string;
  /** Claude says it when it makes the change. */
  size?: Size;
  /** What should get better: "left open", "reviewing", a kind of mistake, or something in other words. */
  better?: string;
  /** Where the files are as they were before. */
  old?: string;
  /** It counts for all projects, and not only for this one. */
  isEverywhere?: boolean;
  /** Missing as long as it only waits for its turn. */
  madeAt?: number;
  undoneAt?: number;
}

const FOUND_MORE = ["old", "new", "same"] as const;

/** The old way and the new way have looked at the same pull requests. */
export interface Test extends Line {
  id: string;
  /** The change that was tested. */
  change: string;
  foundMore?: (typeof FOUND_MORE)[number];
  what?: string;
  /** The id of the chat that did it. */
  chat?: string;
}

export interface Book {
  starts: Start[];
  findings: Finding[];
  remarks: Remark[];
  shifts: Shift[];
  tests: Test[];
  /** How many lines nobody can read. */
  broken: number;
}

const LINES = ["start", "finding", "point", "change", "test"];

/** Lines are only ever added. Of those with the same id, the later ones say what has changed. */
export function readRecord(text: string): Book {
  const whole = new Map<string, Record<string, unknown>>();
  let broken = 0;
  for (const [i, line] of text.split("\n").entries()) {
    if (!line.trim()) continue;
    const said = parse(line);
    const { line: what, id, repo, at } = said ?? {};
    if (!said || !LINES.includes(what as string) || (what !== "start" && !textOf(id))) {
      broken++;
      continue;
    }
    const key = what === "start" ? String(i) : `${what} ${repo} ${id}`;
    const before = whole.get(key);
    // When it was made isn't when it was written down first.
    const { became = before ? undefined : "made" } = said;
    const times: object = what === "change" ? timesOf(before, became, at) : {};
    whole.set(key, { ...before, ...said, at: before?.at ?? at, ...times });
  }
  const of = <T>(what: string, read: (said: Record<string, unknown>) => T) => [...whole.values()].filter((s) => s.line === what).map(read);
  return { starts: of("start", startOf), findings: of("finding", findingOf), remarks: of("point", remarkOf), shifts: of("change", shiftOf), tests: of("test", testOf), broken };
}

/** When a change was made, and when it was undone. It can be made again. */
function timesOf({ madeAt, undoneAt }: Record<string, unknown> = {}, became: unknown, at: unknown): object {
  if (became === "made" && (!madeAt || undoneAt)) return { madeAt: at, undoneAt: undefined };
  return { madeAt, undoneAt: became === "undone" ? at : undoneAt };
}

function parse(line: string): Record<string, unknown> | undefined {
  try {
    const said: unknown = JSON.parse(line);
    return typeof said === "object" && said !== null && !Array.isArray(said) ? (said as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

const textOf = (value: unknown) => (typeof value === "string" ? value.trim() : "");
/** Only one of the words that it can be. */
const oneOf = <T extends string>(words: readonly T[], value: unknown) => words.find((w) => w.toLowerCase() === textOf(value).toLowerCase());
/** Without what isn't there. */
const some = <T extends object>(all: T) => Object.fromEntries(Object.entries(all).filter(([, v]) => v !== undefined && v !== "")) as { [K in keyof T]?: Exclude<T[K], undefined> };
const yesOrNo = (value: unknown) => (typeof value === "boolean" ? value : undefined);

const timeOf = (value: unknown) => Date.parse(textOf(value)) || undefined;

function lineOf({ at, repo, branch, pull_request }: Record<string, unknown>): Line {
  const pull = Number(pull_request);
  return { at: timeOf(at) ?? 0, ...some({ repo: textOf(repo), branch: textOf(branch), pull: Number.isInteger(pull) && pull > 0 ? pull : undefined }) };
}

const startOf = (said: Record<string, unknown>): Start => ({ ...lineOf(said), skill: textOf(said.skill), ...some({ title: textOf(said.title) }) });

function findingOf(said: Record<string, unknown>): Finding {
  const { id, what, serious, kind, became, why } = said;
  return { ...lineOf(said), id: textOf(id), what: textOf(what), kind: oneOf(KINDS, kind) ?? "other", ...some({ isSerious: yesOrNo(serious), became: oneOf(ENDS, became), why: textOf(why) }) };
}

function remarkOf(said: Record<string, unknown>): Remark {
  const { id, from, what, known, finding, before, fixed, serious, how, kind, step, link } = said;
  const seen = oneOf(["reading", "using the app"], how);
  return {
    ...lineOf(said), id: textOf(id), what: textOf(what), kind: oneOf(KINDS, kind) ?? "other",
    ...some({ from: oneOf(SOURCES, from), known: oneOf(KNOWN, known), finding: textOf(finding), before: textOf(before), isFixed: yesOrNo(fixed), isSerious: yesOrNo(serious), isSeen: seen && seen === "using the app", step: oneOf(STEPS, step), link: httpOf(link) }),
  }; // prettier-ignore
}

function shiftOf(said: Record<string, unknown>): Shift {
  const { id, what, size, better, old, everywhere, madeAt, undoneAt } = said;
  return { ...lineOf(said), id: textOf(id), what: textOf(what), ...some({ size: oneOf(SIZES, size), better: textOf(better), old: textOf(old), isEverywhere: yesOrNo(everywhere), madeAt: timeOf(madeAt), undoneAt: timeOf(undoneAt) }) };
}

function testOf(said: Record<string, unknown>): Test {
  const { id, change, found_more, what, chat } = said;
  return { ...lineOf(said), id: textOf(id), change: textOf(change), ...some({ foundMore: oneOf(FOUND_MORE, found_more), what: textOf(what), chat: textOf(chat) }) };
}

/** Whoever wrote the line, a click on it opens a page and nothing else. */
export function httpOf(link: unknown): string | undefined {
  const text = textOf(link);
  return /^https:\/\/[^\s"<>\\]+$/.test(text) && URL.canParse(text) ? text : undefined;
}
