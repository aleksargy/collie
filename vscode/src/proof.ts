// What is known for certain about work that a chat says is done, for its card in the Inbox. Each line says one thing, and
// a line with a button also says what to do about it.

import type { Asked } from "./check.ts";
import type { Kind, Ran } from "./ran.ts";
import type { Handoff } from "./steps.ts";

export interface Proof {
  /** `yes`: that is certain. `no`: it went wrong. `gap`: something is missing. `open`: nobody can tell, or not yet. */
  sign: "yes" | "no" | "gap" | "open";
  text: string;
  /** What is there, for one line that sums up several of them. */
  short?: string;
  /** What to show below it when someone wants to know more, like the end of what the tests printed. */
  more?: string;
  /** Tells the chat to run the tests. */
  canRunTests?: boolean;
}

export interface Known {
  /** When the chat last changed code. Undefined if it only changed texts. */
  changedAt: number | undefined;
  /** Undefined if Collie couldn't read that, for example because the container is stopped. */
  ran: Ran[] | undefined;
  /** Whether the project has any tests. */
  hasTests: boolean;
  handoff: Handoff | undefined;
  /** What a fresh chat says about it. `checking` while it is at it. */
  asked: Asked[] | "checking" | undefined;
}

const NAMES: Record<Kind, string> = { tests: "tests", checks: "checks", types: "type check", lint: "lint", build: "build" };

export function proofsOf(known: Known): Proof[] {
  const { asked, handoff, changedAt } = known;
  return [...(changedAt === undefined || !known.ran ? [] : aboutChecks(known.ran, known.hasTests, changedAt)), ...aboutReview(handoff, changedAt), ...aboutAsked(asked)];
}

/** When nothing is left to say but that all is well, one line is enough. */
export function summed(proofs: Proof[]): Proof[] {
  if (proofs.length < 2 || proofs.some((p) => p.sign !== "yes")) return proofs;
  return [{ sign: "yes", text: upper(listOf(proofs.map((p) => p.short ?? p.text))), more: proofs.map((p) => [p.text, p.more].filter(Boolean).join("\n")).join("\n\n") }];
}

function aboutChecks(ran: Ran[], hasTests: boolean, changedAt: number): Proof[] {
  const after = new Map<Kind, Ran>();
  for (const r of ran) if (r.at >= changedAt) after.set(r.kind, r);
  const all = [...after.values()].sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind));
  const [good, bad, unclear] = [true, false, undefined].map((isOk) => all.filter((r) => r.isOk === isOk)) as [Ran[], Ran[], Ran[]];
  const lines: Proof[] = bad.map((r) => ({ sign: "no", text: `${upper(sayRan([r]))} after the last change, and failed`, more: moreOf([r]) }));
  if (good.length) lines.push({ sign: "yes", text: `${upper(sayRan(good))} after the last change, and passed`, short: listOf(good.map((r) => NAMES[r.kind])), more: moreOf(good) });
  if (unclear.length) lines.push({ sign: "open", text: `${upper(sayRan(unclear))} after the last change, but nobody can tell from here how that went`, more: moreOf(unclear) });
  // A script that runs all checks nearly always runs the tests too.
  if (after.has("tests") || after.has("checks")) return lines;
  const last = ran.findLast((r) => r.kind === "tests" || r.kind === "checks");
  if (last) lines.push({ sign: "gap", text: `No test ran after the last change. The last run was ${changedAt - last.at < 60_000 ? "just" : span(changedAt - last.at)} before it`, more: moreOf([last]), canRunTests: true });
  else if (hasTests) lines.push({ sign: "gap", text: "No test ran in this chat", canRunTests: true });
  return lines;
}

const KINDS: Kind[] = ["tests", "checks", "types", "lint", "build"];
/** How a check went is at the end. Where one failed, more of it helps. */
const moreOf = (ran: Ran[]) => ran.map(({ command, isOk, output }) => [`$ ${command}`, ...output.split("\n").filter((l) => !/^npm (notice|warn)/.test(l)).slice(isOk === false ? -30 : -8)].join("\n").trim()).join("\n\n");
const upper = (s: string) => s[0]!.toUpperCase() + s.slice(1);

/** For example "tests, type check and lint ran". */
function sayRan(ran: Ran[]): string {
  return `${listOf(ran.map((r) => NAMES[r.kind]))} ran`;
}

function listOf(names: string[]): string {
  const last = names.at(-1) ?? "";
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${last}` : last;
}

function span(ms: number): string {
  const min = Math.round(ms / 60_000);
  if (min < 60) return `${min} minute${min === 1 ? "" : "s"}`;
  const h = Math.round(min / 60);
  return h < 48 ? `${h} hour${h === 1 ? "" : "s"}` : `${Math.round(h / 24)} days`;
}

function aboutReview(handoff: Handoff | undefined, changedAt: number | undefined): Proof[] {
  const reviewed = handoff?.past.findLast((p) => p.what === "reviewed");
  if (!handoff || !reviewed || handoff.now === "review") return [];
  const { notes = 0 } = reviewed;
  if (handoff.notes) return [{ sign: "gap", text: `A fresh chat reviewed it, and Claude hasn't seen its ${notes === 1 ? "note" : `${notes} notes`} yet`, more: handoff.notes.map((n) => `• ${n.file ? `${n.file}${n.line ? `:${n.line}` : ""}: ` : ""}${n.text}`).join("\n") }];
  const fixed = handoff.past.findLast((p) => p.what === "fixed" && p.at > reviewed.at);
  if (notes && !fixed && handoff.now === "done") return [{ sign: "gap", text: `A fresh chat reviewed it, and nobody has settled its ${notes === 1 ? "note" : `${notes} notes`}` }];
  const end = fixed?.at ?? reviewed.at;
  if (changedAt !== undefined && handoff.now !== "fix" && changedAt > end) return [{ sign: "gap", text: "It changed again after a fresh chat had reviewed it" }];
  return [{ sign: "yes", short: "review", text: `A fresh chat reviewed it${!notes ? " and has no notes" : `, and Claude went through ${notes === 1 ? "its note" : notes === 2 ? "both notes" : `all ${notes} notes`}`}` }];
}

const NUMBERS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"];
const number = (n: number) => NUMBERS[n] ?? String(n);

function aboutAsked(asked: Known["asked"]): Proof[] {
  if (asked === "checking") return [{ sign: "open", text: "A fresh chat is comparing it with what you asked for" }];
  if (!asked?.length) return [];
  const missing = asked.filter((a) => !a.isThere);
  const more = asked.map((a) => `${a.isThere ? "✓" : "–"} ${a.what}`).join("\n");
  const [all, there] = [asked.length, asked.length - missing.length];
  if (!missing.length) return [{ sign: "yes", short: "all that you asked for", text: all === 1 ? "What you asked for is there" : all === 2 ? "Both things that you asked for are there" : `All ${number(all)} things that you asked for are there`, more }];
  const what = missing.map((m) => m.what).join("; ");
  if (all === 1) return [{ sign: "gap", text: `What you asked for isn't there: ${what}`, more }];
  return [{ sign: "gap", text: `You asked for ${number(all)} things, and ${there === 0 ? "none is" : there === 1 ? "one is" : `${number(there)} are`} there. Missing: ${what}`, more }];
}

/** A project has tests if there is a command for them or a folder of them. `names` are those in its folder. */
export function hasTests(names: string[], packageJson: string | undefined): boolean {
  if (names.some((n) => /^(tests?|spec|__tests__|e2e|pytest\.ini|tox\.ini|conftest\.py|jest\.config\.\w+|vitest\.config\.\w+|playwright\.config\.\w+)$/.test(n))) return true;
  try {
    const { test } = (JSON.parse(packageJson ?? "{}") as { scripts?: { test?: unknown } }).scripts ?? {};
    return typeof test === "string" && !test.includes("no test specified");
  } catch {
    return false;
  }
}

/** Whether a change to this file can break a test. */
export const isCode = (file: string) => !/\.(md|mdx|txt|rst|adoc|svg|png|jpe?g|gif|webp|ico|pdf|csv)$|(^|\/)(LICENSE|CHANGELOG|\.gitignore)$/i.test(file);

export const NO_TEST = "No test has run since your last change.";
export const RUN_TESTS = `${NO_TEST} Run the tests now. If one fails, fix the cause and run them again. Tell me in one line how it went.`;

/** Why the person sends work back, and what Collie asks them then. */
export interface Why {
  label: string;
  prompt: string;
  /** What the chat gets when they write nothing. */
  instead?: string;
}

export const REASONS = {
  wrong: { label: "Wrong", prompt: "What is wrong?" },
  halfDone: { label: "Half done", prompt: "What is missing?" },
  other: { label: "Not what I asked", prompt: "What did you want instead?" },
  long: { label: "Too long", prompt: "What should be shorter? Leave it empty for all of it.", instead: "That is too long. Make it shorter, and leave out what I don't need to know." },
} satisfies Record<string, Why>;
export type Reason = keyof typeof REASONS;
export const ANY_REASON: Why = { label: "Something else", prompt: "What should be different?" };
