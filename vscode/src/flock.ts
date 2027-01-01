// How a chat looks as one of Collie's flock. One meaning for each trait: the pose is how it is doing, the hat is the kind
// of work, and the paint is its project.

import type { Work } from "./course.ts";
import { stateIn } from "./inbox.ts";
import type { Chat } from "./pane.ts";
import type { Look, Pose } from "./sprites.ts";

export type Seen = Pick<Chat, "state" | "opened" | "waitsFor" | "isInterrupted" | "work" | "mark">;

export function poseOf(chat: Seen): Pose {
  const state = stateIn(chat);
  // It can't get up alone.
  if (state === "failed" || (state === "needs" && chat.isInterrupted)) return "cast";
  if (state === "needs") return "ask";
  if (state === "working") return chat.waitsFor ? "wait" : "graze";
  return state === "finished" ? "pen" : "sleep";
}

export function lookFor(chat: Seen): Look {
  const pose = poseOf(chat);
  // Whoever lies down has no hat on.
  const hasHat = chat.work !== undefined && pose !== "sleep" && pose !== "cast";
  return { pose, ...(chat.mark === undefined ? {} : { mark: chat.mark }), ...(hasHat ? { hat: chat.work } : {}) };
}

const POSES: Record<Pose, string> = { ask: "Needs you", graze: "Working", wait: "Waiting for its helpers", cast: "Stuck", pen: "Finished", sleep: "Quiet", stand: "", walk: "" };
export const HATS: Record<Work, string> = { spec: "spec", build: "build", review: "review", pr: "pull request" };

/** The same in words, for whoever can't see the figure or doesn't know it yet. */
export function sayLook(chat: Seen): string {
  const { pose, hat } = lookFor(chat);
  return [POSES[pose], hat && HATS[hat]].filter(Boolean).join(", ");
}

/** No more lambs than this stand beside a sheep. */
export const MOST_LAMBS = 6;

/** How many lambs each sheep has beside it at most, when there is room for so many in the field. `has` is how many each has. */
export function lambsThatFit(has: number[], room: number): number {
  let most = MOST_LAMBS;
  while (most > 0 && has.reduce((sum, n) => sum + Math.min(n, most), 0) > room) most--;
  return most;
}
