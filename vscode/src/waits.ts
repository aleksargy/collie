// When the chats work, and when they wait for the person. Collie writes that down as it goes, see times.ts. This adds it
// up: who waited for whom today, and what the chats waited for lately.

/** `look`: it is done, and nobody has looked yet. `away` is about the person: they did nothing in VS Code. */
export type What = "work" | "allow" | "answer" | "plan" | "look" | "away";

export interface Stretch {
  what: What;
  from: number;
  to: number;
  /** The chat's id. Only `away` has none. */
  session?: string;
  root?: string;
  /** What it wanted to do, for example "Run" and `npm test`. For a question, only what it asked. */
  verb?: string;
  object?: string;
  /** What to write into the settings so that Claude Code doesn't ask this again. It suggests that itself. */
  rules?: string[];
  /** Whether the person allowed it. Undefined if Collie couldn't find out. */
  isYes?: boolean;
  /** What the person answered. */
  answer?: string;
  /** It goes on with one that was cut off, because VS Code was closed. */
  isRest?: boolean;
}

const MIN_MS = 60_000;
const HOUR_MS = 60 * MIN_MS;
const DAY_MS = 24 * HOUR_MS;
/** Whoever did nothing for so long isn't there. A chat that waits then waits for nobody. */
export const AWAY_MS = 2 * HOUR_MS;
/** After so long away, a new day begins, whatever the clock says. */
const NIGHT_MS = 4 * HOUR_MS;
/** What the chats waited for is about so many days. */
export const LATELY_MS = 7 * DAY_MS;
/** With less than this, there is nothing to say. */
const ENOUGH_MS = 10 * MIN_MS;

export const isWait = ({ what }: Stretch) => what !== "work" && what !== "away";
const long = ({ from, to }: { from: number; to: number }) => Math.max(0, to - from);
const sum = (all: Stretch[]) => all.reduce((ms, s) => ms + long(s), 0);

/** What is left of each wait without the time in which the person was away. */
function whileThere(stretches: Stretch[]): Stretch[] {
  const away = stretches.filter((s) => s.what === "away");
  return stretches.filter((s) => s.what !== "away").flatMap((s) => {
    if (!isWait(s)) return [s];
    let rest = [s];
    for (const a of away) rest = rest.flatMap((r) => (a.to <= r.from || a.from >= r.to ? [r] : [{ ...r, to: a.from }, { ...r, from: a.to, ...(r.from < a.from ? { isRest: true } : {}) }])).filter((r) => r.to > r.from);
    return rest;
  });
}

export interface Day {
  from: number;
  to: number;
  worked: number;
  waited: number;
  /** By the chat's id, one after the other. */
  chats: Map<string, Stretch[]>;
}

/** Since the person came to work. Undefined as long as there is little to say. */
export function dayOf(stretches: Stretch[], now: number): Day | undefined {
  const lately = stretches.filter((s) => s.to > now - DAY_MS);
  const night = lately.filter((s) => s.what === "away" && long(s) >= NIGHT_MS).reduce((at, s) => Math.max(at, s.to), now - DAY_MS);
  const all = whileThere(lately).map((s) => ({ ...s, from: Math.max(s.from, night), to: Math.min(s.to, now) })).filter((s) => s.to > s.from);
  const [worked, waited] = [sum(all.filter((s) => s.what === "work")), sum(all.filter(isWait))];
  if (worked + waited < ENOUGH_MS) return undefined;
  const chats = new Map<string, Stretch[]>();
  for (const s of all.sort((a, b) => a.from - b.from)) if (s.session) chats.set(s.session, [...(chats.get(s.session) ?? []), s]);
  return { from: all[0]!.from, to: now, worked, waited, chats };
}

export function leadOf({ worked, waited }: Pick<Day, "worked" | "waited">): string {
  if (waited < worked / 5) return "Your chats hardly waited for you.";
  if (waited * 1.2 < worked) return "Your chats worked longer than they waited for you.";
  return worked * 1.2 < waited ? "Your chats waited for you longer than they worked." : "Your chats waited for you about as long as they worked.";
}

/** For example "3 h 20 min". */
export function lasting(ms: number): string {
  const min = Math.round(ms / MIN_MS);
  if (min < 1) return "under a minute";
  const [h, rest] = [Math.floor(min / 60), min % 60];
  return [h && `${h} h`, (rest || !h) && `${rest} min`].filter(Boolean).join(" ");
}

// The bar of a chat

export interface Bar {
  isWait: boolean;
  /** Where it begins and how long it is, in percent of the day. */
  left: number;
  width: number;
}

/** Nobody can see a shorter one. */
const THINNEST = 0.4;

export function barsOf(day: Day, session: string | undefined): Bar[] {
  const all = day.to - day.from;
  const share = (ms: number) => Math.round((ms / all) * 10_000) / 100;
  const bars: Bar[] = [];
  for (const s of day.chats.get(session ?? "") ?? []) {
    const [left, right] = [share(s.from - day.from), share(s.to - day.from)];
    const before = bars.at(-1);
    if (before && before.isWait === isWait(s) && left - before.left - before.width < THINNEST) before.width = right - before.left;
    // Between two that are the same, one that nobody can see is left out.
    else if (right - left >= THINNEST) bars.push({ isWait: isWait(s), left, width: right - left });
  }
  return bars.map((b) => ({ ...b, width: Math.round(b.width * 100) / 100 }));
}

/** The full hours to write above the bars, at most four of them. `at` is in percent. */
export function hoursOf({ from, to }: Pick<Day, "from" | "to">): { hour: number; at: number }[] {
  const step = [1, 2, 3, 4, 6, 8].find((h) => (to - from) / (h * HOUR_MS) <= 4) ?? 12;
  const first = new Date(from);
  first.setMinutes(0, 0, 0);
  const hours: { hour: number; at: number }[] = [];
  for (let t = first.getTime(); t < to; t += HOUR_MS) {
    const hour = new Date(t).getHours();
    const at = ((t - from) / (to - from)) * 100;
    if (hour % step === 0 && at >= 0 && at <= 90) hours.push({ hour, at: Math.round(at * 10) / 10 });
  }
  return hours;
}

// What they waited for

export interface Reason {
  what: Exclude<What, "work" | "away">;
  /** How often, how long in all, and how long the longest time was. */
  n: number;
  ms: number;
  longest: number;
  /** For a permission: in which project, and what it is for. `object` is missing for several things at once. */
  root?: string;
  verb?: string;
  object?: string;
  /** What Claude Code suggests to allow for good. */
  allRules?: string[];
  /** The same, but missing where that would be a bad idea. */
  rules?: string[];
  /** How often the person said yes and no, as far as Collie knows. */
  yes: number;
  no: number;
  /** The questions, the one that was asked most often first. */
  questions?: Asked[];
}

export interface Asked {
  root: string;
  question: string;
  /** What the person said the last time. */
  answer?: string;
  n: number;
}

/** What nobody should allow for good with one click, even if they always say yes: it can't be undone, or it leaves the computer. */
const RISKY = /^Bash\(\s*(sudo|rm|dd|mkfs|chmod|chown|kill|pkill|killall|git (push|reset|clean|checkout|restore|rebase)|gh|glab|curl|wget|ssh|scp|rsync|docker|podman|kubectl|helm|terraform|psql|mysql|mongosh?|redis-cli|aws|az|gcloud|npm (publish|login)|find|xargs|eval|exec|sh|bash|zsh|python\d*|node|\*)\b|^Bash(\(\*?\))?$/;
/** So often, someone has to have said yes. */
const OFTEN = 3;
const MOST_ALLOWED = 4;

export function reasonsOf(stretches: Stretch[], now: number): Reason[] {
  const waits = whileThere(stretches.filter((s) => s.to > now - LATELY_MS)).filter(isWait);
  const of = (what: What) => waits.filter((s) => s.what === what);
  const groups = new Map<string, Stretch[]>();
  for (const s of of("allow")) if (s.verb) groups.set(groupOf(s), [...(groups.get(groupOf(s)) ?? []), s]);
  const allowed = [...groups.values()].map(permission).filter((r) => r.n > 1).sort((a, b) => b.ms - a.ms).slice(0, MOST_ALLOWED);
  const others = [reasonFrom("answer", of("answer")), reasonFrom("plan", of("plan")), reasonFrom("look", of("look"))].filter((r) => r.n > 0 && r.ms >= MIN_MS);
  for (const r of others) if (r.what === "answer") r.questions = questionsIn(of("answer"));
  return [...allowed, ...others].sort((a, b) => b.ms - a.ms);
}

/** Two that a single rule would settle are the same. All changes of files are, too. */
function groupOf({ root, verb, object, rules }: Stretch): string {
  const what = rules?.length ? rules.join() : verb === "Change" || verb === "Write" ? "files" : `${verb} ${object}`;
  return `${root} ${what}`;
}

function reasonFrom(what: Reason["what"], all: Stretch[]): Reason {
  return {
    what,
    n: all.filter((s) => !s.isRest).length,
    ms: sum(all),
    longest: Math.max(0, ...all.map(long)),
    yes: all.filter((s) => s.isYes === true).length,
    no: all.filter((s) => s.isYes === false).length,
  };
}

function permission(all: Stretch[]): Reason {
  const reason = reasonFrom("allow", all);
  const { root, verb, object, rules } = all.at(-1)!;
  const isSame = all.every((s) => s.object === object);
  const isFine = rules?.length && !rules.some((r) => RISKY.test(r)) && reason.yes >= OFTEN && !reason.no;
  return { ...reason, ...(root ? { root } : {}), ...(verb ? { verb } : {}), ...(isSame && object ? { object } : rules?.length ? { object: rules.map(plainRule).join(", ") } : {}), ...(rules?.length ? { allRules: rules } : {}), ...(isFine ? { rules } : {}) };
}

/** `Bash(npm run *)` is "npm run …" for a person. */
export function plainRule(rule: string): string {
  const inside = /^\w+\((.*)\)$/.exec(rule)?.[1] ?? rule;
  return inside.replace(/^domain:/, "").replace(/(:| )?\*$/, " …");
}

function questionsIn(all: Stretch[]): Asked[] {
  const questions = new Map<string, Asked>();
  for (const { root = "", object, answer, isRest } of all) {
    if (!object) continue;
    const key = `${root} ${object.toLowerCase()}`;
    const { n = 0, answer: before } = questions.get(key) ?? {};
    const last = answer ?? before;
    questions.set(key, { root, question: object, n: n + (isRest ? 0 : 1), ...(last ? { answer: last } : {}) });
  }
  return [...questions.values()].filter((q) => q.n > 0).sort((a, b) => b.n - a.n);
}
