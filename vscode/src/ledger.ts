// Turns one reading after another into "needs you", "finished", "working" and "quiet".
// Claude Code says what an agent is doing now. That it has just finished only shows by comparing readings.

import { activityOf, EXTENSION, interrupted, isInterrupted, keyOf, OWN, waitsForTasks, type Agent } from "./agents.ts";
import type { Ending } from "./transcripts.ts";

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
  /** Set for a chat that was at work and then wasn't on Claude Code's list any more. */
  goneSince?: number;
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
/** After VS Code has restarted its extensions, the chat on show is back within seconds and goes on by itself. */
const BACK_MS = 15_000;

/** `endings` are those of the chats in `toLookUp`, by key. What went when the window opened, at `openedAt`, is no news. */
export function step(prev: State | undefined, agents: Agent[], now: number, endings: Map<string, Ending> = new Map(), openedAt = 0): State {
  const fresh = prev !== undefined && now - prev.polledAt < GAP_MS;
  const entries: Record<string, Entry> = {};
  for (const agent of onePerChat(agents, prev)) {
    const key = keyOf(agent);
    const next = advance(prev, prev?.entries[key], agent, now, fresh, endings.get(key));
    const old = now - (next.since ?? agent.startedAt) > FORGET_MS;
    if (next.bucket === "quiet" && old && agent.pid === undefined) continue;
    entries[key] = next;
  }
  for (const [key, was] of goneFrom(agents, prev)) {
    const next = afterItsEnd(was, now, endings.get(key));
    if (!next) continue;
    const isNews = fresh && isInterrupted(next.agent) && !isInterrupted(was.agent) && next.goneSince! > openedAt + BACK_MS;
    entries[key] = isNews ? { ...next, event: { kind: "needs", at: now } } : next;
  }
  return { version: 1, polledAt: now, entries };
}

/** Claude Code's list says that a chat rests or is gone, but not how its last turn ended. Those are the chats where it matters. */
export function toLookUp(prev: State | undefined, agents: Agent[]): Agent[] {
  const resting = onePerChat(agents, prev).filter((agent) => {
    const was = prev?.entries[keyOf(agent)];
    return was && agent.kind === "interactive" && activityOf(agent) === "resting" && (isActive(was) || hasMoved(was.agent, agent));
  });
  const gone = goneFrom(agents, prev).map(([, was]) => was.agent);
  return [...resting, ...gone.filter((agent) => !isInterrupted(agent))];
}

/** Two programs can have the same chat open. The one that has something to say counts, or else the one that a click can show. */
function onePerChat(agents: Agent[], prev: State | undefined): Agent[] {
  const worth = (a: Agent) => {
    const activity = activityOf(a);
    return [activity === "needs", activity === "working", a.entrypoint === EXTENSION, a.pid === prev?.entries[keyOf(a)]?.agent.pid].map(Number).join("");
  };
  const best = new Map<string, Agent>();
  for (const a of agents) {
    const other = best.get(keyOf(a));
    if (!other || worth(a) > worth(other)) best.set(keyOf(a), a);
  }
  return [...best.values()];
}

/** Chats of Claude Code's extension and of Collie that were at work. Whoever ends one in a terminal knows that. */
function goneFrom(agents: Agent[], prev: State | undefined): [string, Entry][] {
  const there = new Set(agents.map(keyOf));
  // Collie 0.9.2 didn't write down which program runs them.
  const isOurs = ({ entrypoint = EXTENSION }: Agent) => entrypoint === EXTENSION || entrypoint === OWN;
  return Object.entries(prev?.entries ?? {}).filter(([key, was]) => !there.has(key) && isActive(was) && isOurs(was.agent));
}

const isActive = (e: Entry) => e.bucket === "needs" || e.bucket === "working";

/** Its status changed since, even if it is the same again. */
const hasMoved = (was: Agent, is: Agent) => was.statusAt !== undefined && is.statusAt !== undefined && was.statusAt !== is.statusAt;

/** Undefined if there is nothing left to say about the chat. */
function afterItsEnd(was: Entry, now: number, ending: Ending | undefined): Entry | undefined {
  const goneSince = was.goneSince ?? now;
  if (isInterrupted(was.agent)) return now - goneSince < FORGET_MS ? was : undefined;
  if (now - goneSince < BACK_MS || ending?.outcome === "unknown") return { ...was, agent: { ...was.agent, pid: undefined }, goneSince };
  // When Claude Code quits while a question is open, it writes down that the person said no, or that it failed. So that says nothing.
  // What a chat waited for in the background ends with its program, and then nobody tells Claude to go on.
  if (!ending || (was.bucket === "working" && ending.outcome !== "open" && !waitsForTasks(was.agent))) return undefined;
  return { agent: interrupted(was.agent), bucket: "needs", since: ending.at, goneSince };
}

function advance(
  prev: State | undefined,
  was: Entry | undefined,
  agent: Agent,
  now: number,
  fresh: boolean,
  found: Ending | undefined,
): Entry {
  const ending = found?.outcome === "unknown" ? undefined : found;
  const activity = activityOf(agent);
  const enter = (bucket: Bucket, kind?: EventKind): Entry => ({
    agent,
    bucket,
    ...(kind === "failed" ? { failed: true } : {}),
    ...(prev ? { since: now } : {}),
    ...(kind && fresh ? { event: { kind, at: now } } : {}),
  });
  const stay = (): Entry => ({ ...was!, agent, goneSince: undefined });
  const wasActive = was !== undefined && isActive(was);
  // Started and ended between two readings.
  const missedIt = !was && prev !== undefined && agent.startedAt > prev.polledAt;

  switch (activity) {
    case "needs":
      return was?.bucket === "needs" && isSameQuestion(was.agent, agent) ? stay() : enter("needs", "needs");
    case "working":
      return was?.bucket === "working" ? stay() : enter("working");
    case "stopped":
      return was?.bucket === "quiet" ? stay() : enter("quiet");
    case "failed":
      if (was?.failed) return stay();
      return wasActive || missedIt ? enter("finished", "failed") : was ? stay() : enter("quiet");
    case "resting": {
      // An interactive session that has only just been opened is idle too, and has finished nothing.
      if (!wasActive && !(missedIt && agent.state === "done") && !(was && hadTurn(was, agent, ending))) return was ? stay() : enter("quiet");
      if (ending?.outcome === "failed") return enter("finished", "failed");
      // Someone stopped it, or has opened it again after it was cut off.
      const isCutOff = was?.agent.pid !== agent.pid && (ending?.outcome === "open" || (ending?.at ?? now) < (was?.goneSince ?? 0));
      return ending?.outcome === "stopped" || isCutOff ? enter("quiet") : enter("finished", "finished");
    }
  }
}

/** Someone can have answered the last one, and the next one came right after. */
function isSameQuestion(was: Agent, is: Agent): boolean {
  return was.waitingFor === is.waitingFor && !(is.status === "waiting" && hasMoved(was, is));
}

/** Whether Claude did something that began and ended between two readings. */
function hadTurn({ agent: was, since = 0 }: Entry, is: Agent, ending: Ending | undefined): boolean {
  // The last status of a program that quit can be from before its last turn ended. Its chat isn't news again when someone opens it.
  return hasMoved(was, is) && ending !== undefined && ending.outcome !== "open" && ending.at > Math.max(was.statusAt!, since);
}

/** That the person looked at a chat, and whether they are done with it. */
export interface Seen {
  at: number;
  isDone: boolean;
}

/** For so long, a finished chat that someone has opened stays in the Inbox, unless they are done with it before. */
const OPENED_MS = 24 * 60 * 60_000;

/** Finished work counts as quiet once the person has looked at it. */
export function shownBucket(e: Entry, seen: Seen | undefined): Bucket {
  return e.bucket === "finished" && seen !== undefined && seen.at >= (e.since ?? 0) ? "quiet" : e.bucket;
}

/** Whether it only counts as quiet because someone has opened it. */
export function isOpened(e: Entry, seen: Seen | undefined, now: number): boolean {
  return e.bucket === "finished" && shownBucket(e, seen) === "quiet" && !seen!.isDone && now - seen!.at < OPENED_MS;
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
