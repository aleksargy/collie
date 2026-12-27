// "What changed in how you work", in the Lessons tab: each change that is in a project's record, and each one that Collie has
// only noticed. What was in the files before and after comes from the old copies that belong to a record, and from Collie's own.

import * as path from "node:path";
import { countLines } from "./count.ts";
import { ACCOUNT, ALL, type Guide } from "./guides.ts";
import type { Pull } from "./month.ts";
import { dayOf, listed, plural, upper } from "./monthWords.ts";
import type { WorkIn } from "./share.ts";
import { sharesText } from "./trialLines.ts";
import { sayBetter } from "./trialText.ts";
import { dateOf, ENOUGH, LEFT_OPEN, REVIEWING, sharesSince, sinceThen, trialIn, type Change } from "./trials.ts";
import type { Kept, Seen } from "./versions.ts";

const HOUR_MS = 60 * 60_000;
/** A new version of a skill of the account can wait on a card for so long until the person saves it. */
const PATIENCE_MS = 14 * 24 * HOUR_MS;

/** A file, and the project that it belongs to. That is `ALL` or `ACCOUNT` for one that counts everywhere. */
interface Placed extends Guide {
  place: string;
}

/** A file as it was before a change that is in the record. `text` is only the name of what was in it. */
export interface OldFile extends Placed {
  text: string;
  /** What is in it now, if it is none of those that Collie looks at. */
  now?: string | undefined;
}

export interface Pair extends Placed {
  before?: string | undefined;
  after?: string | undefined;
}

export interface Shifts {
  /** The newest first. */
  changes: Change[];
  oldOf: (change: Change) => OldFile[];
  /** By project. */
  kept: Map<string, Kept>;
}

/** One line of the list. */
export interface Shifted {
  id: string;
  at: number;
  /** Missing if nobody noted it. */
  change?: Change;
  /** What Collie noticed of it, by project. */
  seen: { place: string; seen: Seen }[];
}

export interface ShiftLine {
  id: string;
  text: string;
  about: string;
  /** Whether it has helped. `open`: nobody can say yet. */
  look: "better" | "same" | "open" | "undone" | "unnoted";
  /** The one that did it. */
  chat?: Seen["chat"];
}

const isProject = (place: string) => place !== ALL && place !== ACCOUNT;

// Which file an old copy is of

const RULES = /^(CLAUDE(\.local)?|AGENTS)\.md$/;

/** Nobody says how the files are named in the folder with the old ones. Most have the path that they had. */
export function fileOf(copy: string, root: string, isEverywhere: boolean, kept: Shifts["kept"]): Placed | undefined {
  const find = (place: string, id: string): Placed | undefined => {
    const { text: _, at: __, ...guide } = kept.get(place)?.known[id] ?? { id: "", file: "", text: "", at: 0 };
    return guide.id ? { ...guide, place } : undefined;
  };
  const own = find(root, copy) ?? find(root, `.claude/${copy}`);
  const [, skill, rest] = /(?:^|\/)skills\/([^/]+)\/(.+)$/.exec(copy) ?? /(?:^|\/)([\w-]+)[/-](SKILL\.md)$/.exec(copy) ?? [];
  if (skill) {
    const all = [own ?? find(root, `.claude/skills/${skill}/${rest}`), find(ALL, `skills/${skill}/${rest}`), find(ACCOUNT, `${ACCOUNT}/${skill}/${rest}`)];
    const found = (isEverywhere ? all.reverse() : all).find((f) => f !== undefined);
    if (found) return found;
  }
  if (own) return own;
  const alike = Object.keys(kept.get(root)?.known ?? {}).filter((id) => id.endsWith(`/${path.posix.basename(copy)}`));
  if (alike.length === 1 && !skill) return find(root, alike[0]!);
  // It is gone since then, or Collie doesn't look at it.
  return copy.startsWith(".claude/") || RULES.test(copy) ? { id: copy, file: path.join(root, copy), place: root, ...(skill ? { skill } : {}) } : undefined;
}

// Which of them belong together

export function shiftedOf(shifts: Shifts): Shifted[] {
  const { changes, kept } = shifts;
  const seen = [...kept].flatMap(([place, { seen }]) => seen.map((s) => ({ place, seen: s })));
  const taken = new Set<Seen>();
  const noted = changes.map((change): Shifted => {
    for (const s of seen) if (isAt(change, change.undoneAt, s)) taken.add(s.seen);
    const own = seen.filter((s) => isAt(change, change.madeAt, s) || isSavedAfter(change, shifts, s, seen));
    for (const s of own) taken.add(s.seen);
    return { id: `${change.root}\n${change.id}`, at: dateOf(change), change, seen: own };
  });
  const others = seen.filter((s) => !taken.has(s.seen)).map((s): Shifted => ({ id: `${s.place}\n${s.seen.at}`, at: s.seen.last, seen: [s] }));
  return [...noted, ...others].sort((a, b) => b.at - a.at);
}

/** Whoever makes a change writes it down right after that, or right before. */
function isAt({ isEverywhere, records }: Change, at: number | undefined, { place, seen }: Shifted["seen"][number]): boolean {
  return at !== undefined && at > seen.at - HOUR_MS && at < seen.last + HOUR_MS && (isEverywhere || !isProject(place) || records.some((r) => r.root === place));
}

/** The person saves a new version of a skill of the account later. All that was noted since the version before is in it. */
function isSavedAfter(change: Change, { oldOf }: Shifts, { place, seen }: Shifted["seen"][number], all: Shifted["seen"]): boolean {
  const { madeAt } = change;
  if (place !== ACCOUNT || !madeAt || madeAt > seen.last || seen.last - madeAt > PATIENCE_MS) return false;
  const ids = new Set(oldOf(change).map((o) => o.id));
  const isNext = (id: string) => !all.some((s) => s.place === ACCOUNT && s.seen !== seen && s.seen.last > madeAt && s.seen.last < seen.last && s.seen.steps.some((x) => x.id === id));
  return seen.steps.some(({ id }) => ids.has(id) && isNext(id));
}

const keyOf = ({ place, id }: Placed) => `${place}\n${id}`;

/** What was in the files before and after. `waiting` are skills of the account that are still as they were. */
export function pairsOf({ change, seen }: Shifted, shifts: Shifts): { pairs: Pair[]; waiting: string[] } {
  const pairs = new Map<string, Pair>();
  const waiting = new Set<string>();
  const { changes, kept, oldOf } = shifts;
  const steps = (s: Shifted["seen"][number]) => s.seen.steps.map((step): Pair => ({ ...step, place: s.place }));
  for (const old of change ? oldOf(change) : []) {
    const { text: before, now: other, ...file } = old;
    const isSame = (one: Placed) => keyOf(one) === keyOf(old);
    // As it was before the next change to the same file, or else as it is now.
    const later = [
      ...changes.filter((c) => dateOf(c) > dateOf(change!)).flatMap((c) => oldOf(c).filter((o) => isSame(o) && o.text !== before).map((o) => ({ at: dateOf(c), text: o.text }))),
      ...[...kept].flatMap(([place, k]) => k.seen.filter((s) => s.at > dateOf(change!) + HOUR_MS).flatMap((s) => steps({ place, seen: s }).filter((x) => isSame(x) && x.before !== undefined && x.before !== before).map((x) => ({ at: s.at, text: x.before! })))),
    ].sort((a, b) => a.at - b.at); // prettier-ignore
    const now = kept.get(old.place)?.known[old.id];
    if (!later.length && now && old.place === ACCOUNT && now.at < dateOf(change!) - HOUR_MS) waiting.add(old.skill!);
    else pairs.set(keyOf(old), { ...file, before, after: later[0]?.text ?? now?.text ?? other });
  }
  for (const step of seen.flatMap(steps)) pairs.set(keyOf(step), step);
  return { pairs: [...pairs.values()].filter((p) => p.before !== p.after), waiting: [...waiting] };
}

/** How many changes have the same files from before, this one included. Nobody can tell apart what each of them did. */
export function sharedBy({ change, seen }: Shifted, all: Shifted[], { oldOf }: Shifts): number {
  if (!change) return 1;
  const own = new Set(oldOf(change).map((o) => `${keyOf(o)}\n${o.text}`));
  return all.filter((s) => s.change && (s.change === change || s.seen.some((x) => seen.some((y) => x.seen === y.seen)) || oldOf(s.change).some((o) => own.has(`${keyOf(o)}\n${o.text}`)))).length;
}

// What the list says

export interface ShiftFacts extends Shifts {
  /** Undefined as long as Collie is still looking. */
  results: { pulls: Pull[]; work: WorkIn } | undefined;
  now: number;
  nameOf: (root: string) => string;
  textOf: (name: string) => string;
}

export function shiftLinesOf(facts: ShiftFacts): ShiftLine[] {
  return shiftedOf(facts).map((shifted): ShiftLine => {
    const { id, at, change, seen } = shifted;
    const chat = seen.find((s) => s.seen.chat)?.seen.chat;
    const { pairs } = pairsOf(shifted, facts);
    const where = change ? (change.isEverywhere ? EVERYWHERE : change.project) : placeName(seen[0]!.place, facts);
    const base = { id, ...(chat ? { chat } : {}) };
    if (!change) return { ...base, look: "unnoted", text: noticed(pairs, facts.textOf), about: `${where}, ${dayOf(at)}. Nobody noted why.${chat ? ` It was the chat “${chat.title}”.` : ""}` };
    const names = namesOf(pairs.length ? pairs : facts.oldOf(change));
    const files = names.length > 3 ? plural(names.length, "file") : listed(names);
    const { look, text } = resultOf(change, facts);
    return { ...base, look, text: change.what.replace(/\.$/, ""), about: [`${where}, ${dayOf(at)}${files && `, in ${files}`}.`, text].filter(Boolean).join(" ") };
  });
}

const EVERYWHERE = "All projects";

const placeName = (place: string, { nameOf }: ShiftFacts) => (place === ALL ? EVERYWHERE : place === ACCOUNT ? "Your skills on claude.ai" : nameOf(place));

/** A path that says which file it is in the little room above it. Many skills have a SKILL.md. */
export function shownPath({ id, place, skill }: Pair, nameOf: ShiftFacts["nameOf"]): string {
  const where = isProject(place) ? nameOf(place) : "";
  if (!skill) return `/${where || EVERYWHERE}/${id}`;
  return `/${skill}${where && ` in ${where}`}/${id.slice(id.indexOf(`/${skill}/`) + skill.length + 2)}`;
}

const nameOfFile = ({ file, skill }: Guide) => skill ?? path.basename(file);
const namesOf = (files: Guide[]) => [...new Set(files.map(nameOfFile))];

/** In a few words, from the files alone. */
function noticed(pairs: Pair[], textOf: ShiftFacts["textOf"]): string {
  const names = namesOf(pairs);
  const [name = ""] = names;
  if (names.length > 3) return `Changed: ${name} and ${names.length - 1} others`;
  if (names.length > 1) return `Changed: ${listed(names)}`;
  const what = pairs[0]?.skill ? `the skill ${name}` : name;
  // Of a skill, the main file says whether it is new.
  const main = pairs.find((p) => p.file.endsWith("SKILL.md")) ?? (pairs[0]?.skill ? undefined : pairs[0]);
  if (main && main.before === undefined) return `New: ${what}`;
  if (main && main.after === undefined) return `${upper(what)} is gone`;
  const counts = pairs.map((p) => countLines(p.before === undefined ? "" : textOf(p.before), p.after === undefined ? "" : textOf(p.after)));
  const [added, removed] = [counts.reduce((n, c) => n + c.added, 0), counts.reduce((n, c) => n + c.removed, 0)];
  if (!removed) return `${plural(added, "more line")} in ${what}`;
  return added ? `${plural(Math.max(added, removed), "line")} changed in ${what}` : `${plural(removed, "line")} fewer in ${what}`;
}

/** With fewer than this, one more or less can be chance. */
const MANY = 10;

/** What it was for, and whether that came true. */
function resultOf(change: Change, { changes, results, now }: ShiftFacts): { look: ShiftLine["look"]; text: string } {
  const { better, choice, madeAt, undoneAt } = change;
  const open = (text: string) => ({ look: "open" as const, text });
  const { decided } = choice;
  if (undoneAt) return { look: "undone", text: `Undone on ${dayOf(undoneAt)}.` };
  if (decided) return { look: decided.how === "keep" ? "better" : "undone", text: `You ${decided.how === "keep" ? "kept" : "dropped"} it on ${dayOf(decided.at)}.${decided.result ? ` ${decided.result}` : ""}` };
  if (!madeAt) return open("It isn't made yet. It waits until another big change is decided.");
  if (!results) return open("");
  const { pulls, work } = results;
  const { trial, waiting } = trialIn(changes, pulls, work);
  if (trial?.change === change) return open(now < trial.until ? `On trial until ${dayOf(trial.until)}.` : "Its trial is over, and you haven't decided yet.");
  if (waiting.includes(change)) return open("Its trial begins when another big change is decided.");
  if (!better) return open("Nobody noted what should get better.");
  const share = sharesSince(change, madeAt, Infinity, work);
  if (share) return { look: lookOf(share.now, share.then), text: sharesText(share) };
  const since = sinceThen(change, pulls);
  const goal = `Goal: ${sayBetter(better)}.`;
  if (!since) return open(`${goal} Collie can't count that${better === REVIEWING ? " yet" : ""}.`);
  const { finished, before, then } = since;
  if (finished < ENOUGH) return open(`${goal} Too early to say${finished ? `, with ${plural(finished, "pull request")} since then` : ""}.`);
  const what = better === LEFT_OPEN ? "Something that Claude knew about was left open" : `Claude's review missed something about ${better}`;
  if (!before) return open(`${what} in ${since.now} of ${finished} pull requests since then. There is nothing from the month before to compare it with.`);
  const isFew = Math.min(finished, before) < MANY;
  return { look: isFew ? "open" : lookOf(since.now / finished, then / before), text: `${what} in ${since.now} of ${finished} pull requests since then, and in ${then} of ${before} in the month before.${isFew ? " With so few, that can be chance." : ""}` };
}

/** A little less can always be chance. */
const lookOf = (now: number, then: number): ShiftLine["look"] => (now < then * 0.7 ? "better" : now >= then && now > 0 ? "same" : "open");
