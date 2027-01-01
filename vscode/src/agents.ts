// What `claude agents --json --all` prints, and what it means for the person.
// https://code.claude.com/docs/en/agent-view.md#list-sessions-as-json

import type { Container } from "./containers.ts";
import type { Task } from "./tasks.ts";

export interface Agent {
  cwd: string;
  kind: string;
  startedAt: number;
  /** Background sessions only: the short id `claude attach` takes. */
  id?: string;
  /** Background sessions only: working, blocked, done, failed or stopped. */
  state?: string;
  pid?: number;
  /** While the process is alive: busy, waiting or idle. */
  status?: string;
  waitingFor?: string;
  sessionId?: string;
  name?: string;
  /** Set by Collie when the agent runs in a dev container. Its pid then only means something in there. */
  container?: Container;
  /** Set by Collie, see host.ts: which program runs it, and when its status last changed. Missing where Collie can't tell. */
  entrypoint?: string;
  statusAt?: number;
  /** Set by Collie, see tasks.ts: what still runs in the background after Claude's answer. */
  tasks?: Task[];
  /** Set by Collie, see helpers.ts: who works for it while it is at work itself. */
  helpers?: Task[];
}

/** What Claude Code calls its extension for VS Code, as the program that runs a chat. */
export const EXTENSION = "claude-vscode";
/** What Collie calls itself as the program that runs a chat, see runs.ts. */
export const OWN = "collie";
/** Collie's own reason to wait: the chat was at work when its program ended. */
const INTERRUPTED = "interrupted";

export type Activity = "needs" | "working" | "resting" | "failed" | "stopped";

/** Warnings may come first. */
export function parseAgents(output: string): Agent[] {
  const data: unknown = JSON.parse(output.slice(Math.max(0, output.search(/^\[\s*[{\]]/m))));
  if (!Array.isArray(data)) throw new Error("expected a JSON array");
  return data.filter(
    (a): a is Agent => typeof a === "object" && a !== null && typeof (a as Agent).cwd === "string",
  );
}

/** Stays the same for as long as the conversation does. */
export function keyOf(a: Agent): string {
  const raw = (a.kind === "background" ? a.id : undefined) ?? a.sessionId ?? a.id ?? `pid-${a.pid}`;
  // Short ids can repeat from one container to the next.
  return `${a.container ? `${a.container.id}-` : ""}${raw}`.replace(/[^\w-]/g, "_"); // it becomes a file name
}

/** What a chat is called in the archive. That stays the same when the chat has ended, and when its container is a new one. */
export function nameOf(a: Agent): string {
  return a.sessionId?.replace(/[^\w-]/g, "_") ?? keyOf(a);
}

/** A chat that isn't running any more, and hadn't come to an end. Someone has to open it, and tell Claude to go on. */
export function interrupted(a: Agent): Agent {
  return { ...a, pid: undefined, tasks: undefined, helpers: undefined, status: "waiting", waitingFor: INTERRUPTED };
}

export function isInterrupted(a: Agent): boolean {
  return a.waitingFor === INTERRUPTED;
}

/** Whether it runs in Claude Code's chat, and not in the background, in a terminal or in another program. Where Collie can't tell which program it is, it may be in there. */
export function isInExtension({ kind, entrypoint = EXTENSION }: Agent): boolean {
  return kind === "interactive" && entrypoint === EXTENSION;
}

/** Whether Collie can't tell it anything, because another program has it. With one that isn't running any more, Collie goes on itself. */
export function isOutOfReach(a: Agent): boolean {
  return a.pid !== undefined && a.entrypoint !== OWN && !isInExtension(a);
}

export function activityOf(a: Agent): Activity {
  // An open prompt wins: a background session can be "working" and still ask for something.
  if (a.status === "waiting" || a.state === "blocked") return "needs";
  if (a.state === "failed") return "failed";
  if (a.state === "stopped") return "stopped";
  if (a.state === "working" || a.status === "busy" || a.tasks?.length) return "working";
  return "resting";
}

/** Claude Code's reason, short for the list and as part of a sentence. */
const WAITING: Record<string, { short: string; sentence: string }> = {
  "permission prompt": { short: "permission", sentence: "asks for permission" },
  "input needed": { short: "question", sentence: "has a question" },
  "sandbox request": { short: "sandbox", sentence: "asks to leave the sandbox" },
  "worker request": { short: "helper", sentence: "has a helper asking for something" },
  "dialog open": { short: "dialog", sentence: "has a dialog open" },
  [INTERRUPTED]: { short: "interrupted", sentence: "was interrupted" },
};

/** Whether Claude has answered, and goes on by itself once a command or a helper is done. */
export function waitsForTasks(a: Agent): boolean {
  return activityOf(a) === "working" && Boolean(a.tasks?.length);
}

/** What of that still runs, by name. What has just ended only keeps the chat from counting as done. */
export function stillRuns(a: Agent): string[] {
  return waitsForTasks(a) ? a.tasks!.filter((t) => !t.isOver).map((t) => t.says) : [];
}

export function waitingText(a: Agent): string {
  if (!a.waitingFor) return "is waiting for you";
  return WAITING[a.waitingFor]?.sentence ?? `is waiting: ${a.waitingFor}`;
}

export function waitingShort(a: Agent): string {
  return a.waitingFor ? (WAITING[a.waitingFor]?.short ?? a.waitingFor) : "";
}
