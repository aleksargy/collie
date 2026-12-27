// Notices what is different in the files that tell Claude how to work, by comparing one look at them with the next.

import type { Guide, Read } from "./guides.ts";

/** A file in which something changed. `before` and `after` name the texts. One is missing if there was no file then. */
export interface Step extends Guide {
  before?: string;
  after?: string;
}

/** What changed in one go. */
export interface Seen {
  at: number;
  /** When it went on for the last time. */
  last: number;
  steps: Step[];
  /** The chat that did it. */
  chat?: { root: string; name: string; title: string };
}

/** What Collie keeps about a project, or about what is for all of them. */
export interface Kept {
  /** Each file, the name of its text, and when it was saved, as it was at the last look. */
  known: Record<string, Guide & { text: string; at: number }>;
  seen: Seen[];
  /** When something was different for the last time. */
  at: number;
  /** The branches that its repositories were on. */
  branch: string;
}

/** What comes sooner after another change than this belongs to it. */
const ONE_GO_MS = 30 * 60_000;
const FORGET_MS = 365 * 24 * 60 * 60_000;
const MOST = 300;

/** The files that are different from the last look, the oldest change first. `text` is only the name of it here. */
export function differences({ known, at }: Kept, found: Read[], now: number): (Step & { at: number })[] {
  // A file that someone put there can be older than that.
  const timeOf = (saved: number) => (saved > at && saved <= now ? saved : now);
  const changed = found.filter((f) => f.text !== undefined && known[f.id]?.text !== f.text).map(({ text, at: saved, ...guide }) => {
    const before = known[guide.id]?.text;
    return { ...guide, at: timeOf(saved), after: text!, ...(before === undefined ? {} : { before }) };
  }); // prettier-ignore
  const there = new Set(found.map((f) => f.id));
  const gone = Object.values(known).filter((k) => !there.has(k.id)).map(({ text, ...guide }) => ({ ...guide, at: now, before: text }));
  return [...changed, ...gone].sort((a, b) => a.at - b.at);
}

/** The first look only says what there is. `isOther` are those that differ because someone went to another branch. */
export function lookedAt(kept: Kept | undefined, found: Read[], branch: string, now: number, isOther: (id: string) => boolean = () => false): Kept {
  const known: Kept["known"] = {};
  for (const guide of found) {
    const text = guide.text ?? kept?.known[guide.id]?.text;
    if (text !== undefined) known[guide.id] = { ...guide, text };
  }
  const steps = kept ? differences(kept, found, now).filter((s) => !isOther(s.id)) : [];
  const seen = steps.reduce((all, { at, ...step }) => withStep(all, step, at), kept?.seen ?? []);
  return { known, at: now, branch, seen: seen.filter((s) => now - s.last < FORGET_MS).slice(-MOST) };
}

function withStep(all: Seen[], step: Step, at: number): Seen[] {
  const last = all.at(-1);
  if (!last || Math.abs(at - last.last) > ONE_GO_MS) return [...all, { at, last: at, steps: [step] }].sort((a, b) => a.last - b.last);
  const was = last.steps.find((s) => s.id === step.id);
  const { before: _, ...rest } = step;
  const whole: Step = !was ? step : was.before === undefined ? rest : { ...rest, before: was.before };
  const steps = [...last.steps.filter((s) => s !== was), ...(whole.before === whole.after ? [] : [whole])];
  // Without any, someone has taken it back right away.
  return [...all.slice(0, -1), ...(steps.length ? [{ ...last, last: Math.max(at, last.last), steps }] : [])];
}

/** The names of all texts that someone may still want to see. */
export const textsIn = ({ known, seen }: Kept): string[] => [...Object.values(known).map((k) => k.text), ...seen.flatMap((s) => s.steps.flatMap(({ before, after }) => [before, after].filter((t) => t !== undefined)))];
