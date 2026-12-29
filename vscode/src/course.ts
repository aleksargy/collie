// The course that a piece of work takes: a spec, the build, a review, the pull request. A chat stands at the step whose skill
// it ran last, and one button sends it on to the next.

import type { Handoff } from "./steps.ts";

export type Work = "spec" | "build" | "review" | "pr";

export const COURSE: Work[] = ["spec", "build", "review", "pr"];

/** The names of skills that count for each step, the later steps first: "code-review" is a review, not code. */
const NAMES: [Work, RegExp][] = [
  ["pr", /^(pr|pull-request|commit|ship)(-|$)/],
  ["review", /review|^verify(-|$)/],
  ["spec", /^(spec|plan|design)(-|$)|-(spec|plan)$/],
  ["build", /^(build|implement|fix)(-|$)/],
];

/** A skill that comes with a plugin, or from the person's account, has that in front of its name. */
const ownName = (skill: string) => skill.slice(skill.lastIndexOf(":") + 1).toLowerCase();

/** Which step a skill is for. Undefined for one that has nothing to do with the course, like one for meeting notes. */
export function workOf(skill: string | undefined): Work | undefined {
  if (!skill) return undefined;
  const name = ownName(skill);
  return NAMES.find(([, names]) => names.test(name))?.[0];
}

/** The same for a chat that Collie has reviewed by a fresh one. What it fixes after that, it builds. */
export function workIn({ now, past }: Handoff): Work | undefined {
  if (now === "done") return past.some((p) => p.what === "reviewed") ? "review" : undefined;
  return now === "review" ? "review" : "build";
}

/** Whichever is newer. `skill` is the one the chat ran last, and when. */
export function stepOfChat(skill: { name: string; at: number } | undefined, handoff: Handoff | undefined): Work | undefined {
  const [ran, handed] = [workOf(skill?.name), handoff && workIn(handoff)];
  return handed && (!ran || handoff!.since > skill!.at) ? handed : (ran ?? handed);
}

export const nextWork = (work: Work): Work | undefined => COURSE[COURSE.indexOf(work) + 1];

export const STEP_NAMES: Record<Work, string> = { spec: "Spec", build: "Build", review: "Review", pr: "PR" };

/** What the button says that sends a chat on from `work`, and the letter for it. Undefined at the end of the course. */
export function onwardFrom(work: Work): { label: string; key: string } | undefined {
  return { spec: { label: "Build it", key: "B" }, build: { label: "Review it", key: "R" }, review: { label: "Draft the PR", key: "P" }, pr: undefined }[work];
}

/** Collie writes these to a chat when the person has no skill for the step. A fresh chat does the review. */
export const BUILD_IT = "Build what you have planned.";
export const DRAFT_PR = "Write the commit message and the description of a pull request for this change, for me to read. Don't commit, and don't push.";
/** The step that Collie's own words sent a chat on to. It stands there then, although no skill ran. */
export const sentTo = (text: string): Work | undefined => (text.startsWith(BUILD_IT) ? "build" : text.startsWith(DRAFT_PR) ? "pr" : undefined);
/** For a chat that was cut off at work. */
export const CARRY_ON = "Carry on where you were interrupted.";

/**
 * What to write to a chat to send it on to `to`. A skill of the person's own for that step comes first: the one they used
 * last, then one that is only there. Undefined for a review without one, which a fresh chat does.
 */
export function sendOnText(to: Work, used: string[], there: string[]): string | undefined {
  const own = [...used, ...there].find((skill) => workOf(skill) === to);
  if (own) return `/${own}`;
  return { spec: undefined, build: BUILD_IT, review: undefined, pr: DRAFT_PR }[to];
}
