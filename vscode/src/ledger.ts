// Turns one reading after another into "needs you", "finished", "working" and "quiet".
// Claude Code says what an agent is doing now. That it has just finished only shows by comparing readings.

import { activityOf, keyOf, type Agent } from "./agents.ts";

export type Bucket = "needs" | "finished" | "working" | "quiet";
export type EventKind = "needs" | "finished" | "failed";

export interface Entry {
  agent: Agent;
  bucket: Bucket;
  failed?: boolean;
  /** When it entered this bucket. Missing when it was already there at the first look. */
  since?: number;
  /** Set when the change is news worth a notification. */
  event?: { kind: EventKind; at: number };
}

export interface State {
  version: 1;
  polledAt: number;
  entries: Record<string, Entry>;
}

/** After a longer gap, VS Code was closed or the Mac asleep. Mark what changed, but don't fire old news. */
export const GAP_MS = 2 * 60_000;
/** Background sessions stay in Claude Code's list long after they finish. */
const FORGET_MS = 48 * 60 * 60_000;

export function step(prev: State | undefined, agents: Agent[], now: number): State {
  const fresh = prev !== undefined && now - prev.polledAt < GAP_MS;
  const entries: Record<string, Entry> = {};
  for (const agent of agents) {
    const key = keyOf(agent);
    const next = advance(prev, prev?.entries[key], agent, now, fresh);
    const old = now - (next.since ?? agent.startedAt) > FORGET_MS;
    if (next.bucket === "quiet" && old && agent.pid === undefined) continue;
    entries[key] = next;
  }
  return { version: 1, polledAt: now, entries };
}

function advance(
  prev: State | undefined,
  was: Entry | undefined,
  agent: Agent,
  now: number,
  fresh: boolean,
): Entry {
  const activity = activityOf(agent);
  const enter = (bucket: Bucket, kind?: EventKind): Entry => ({
    agent,
    bucket,
    ...(kind === "failed" ? { failed: true } : {}),
    ...(prev ? { since: now } : {}),
    ...(kind && fresh ? { event: { kind, at: now } } : {}),
  });
  const stay = (): Entry => ({ ...was!, agent });
  const wasActive = was?.bucket === "needs" || was?.bucket === "working";
  // Started and ended between two readings.
  const missedIt = !was && prev !== undefined && agent.startedAt > prev.polledAt;

  switch (activity) {
    case "needs":
      return was?.bucket === "needs" ? stay() : enter("needs", "needs");
    case "working":
      return was?.bucket === "working" ? stay() : enter("working");
    case "stopped":
      return was?.bucket === "quiet" ? stay() : enter("quiet");
    case "failed":
      if (was?.failed) return stay();
      return wasActive || missedIt ? enter("finished", "failed") : was ? stay() : enter("quiet");
    case "resting":
      // An interactive session that has only just been opened is idle too, and has finished nothing.
      if (wasActive || (missedIt && agent.state === "done")) return enter("finished", "finished");
      return was ? stay() : enter("quiet");
  }
}

/** Finished work counts as quiet once the person has looked at it. */
export function shownBucket(e: Entry, seenAt: number | undefined): Bucket {
  return e.bucket === "finished" && seenAt !== undefined && seenAt >= (e.since ?? 0) ? "quiet" : e.bucket;
}

/** A chat can only be in the archive while it rests. */
export function canArchive(e: Entry): boolean {
  return e.bucket === "finished" || e.bucket === "quiet";
}

/** Someone put a chat into the archive, or took it out. */
export interface Move {
  into: boolean;
  at: number;
}

/** When something last happened in a chat. To take it out of the archive counts too, so that it doesn't go back at once. */
export function lastOf(at: number, move: Move | undefined): number {
  return move && !move.into ? Math.max(at, move.at) : at;
}

/** Whether a resting chat is in the archive. It is back as soon as something happens in it. */
export function isArchived(last: number, move: Move | undefined, oldest: number): boolean {
  return last < oldest || (move?.into === true && move.at >= last);
}
