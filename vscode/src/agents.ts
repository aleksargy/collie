// What `claude agents --json --all` prints, and what it means for the person.
// https://code.claude.com/docs/en/agent-view.md#list-sessions-as-json

import type { Container } from "./containers.ts";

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
}

export type Activity = "needs" | "working" | "resting" | "failed" | "stopped";

export function parseAgents(output: string): Agent[] {
  const data: unknown = JSON.parse(output);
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

export function activityOf(a: Agent): Activity {
  // An open prompt wins: a background session can be "working" and still ask for something.
  if (a.status === "waiting" || a.state === "blocked") return "needs";
  if (a.state === "failed") return "failed";
  if (a.state === "stopped") return "stopped";
  if (a.state === "working" || a.status === "busy") return "working";
  return "resting";
}

/** Claude Code's reason, short for the list and as part of a sentence. */
const WAITING: Record<string, { short: string; sentence: string }> = {
  "permission prompt": { short: "permission", sentence: "asks for permission" },
  "input needed": { short: "question", sentence: "has a question" },
  "sandbox request": { short: "sandbox", sentence: "asks to leave the sandbox" },
  "worker request": { short: "helper", sentence: "has a helper asking for something" },
  "dialog open": { short: "dialog", sentence: "has a dialog open" },
};

export function waitingText(a: Agent): string {
  if (!a.waitingFor) return "is waiting for you";
  return WAITING[a.waitingFor]?.sentence ?? `is waiting: ${a.waitingFor}`;
}

export function waitingShort(a: Agent): string {
  return a.waitingFor ? (WAITING[a.waitingFor]?.short ?? a.waitingFor) : "";
}
