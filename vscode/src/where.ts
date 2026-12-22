// Where an agent is running, which decides what a click does.

import { execFile } from "node:child_process";
import type { Agent } from "./agents.ts";
import type { Win } from "./shared.ts";

export type Where =
  | { in: "background"; id: string }
  | { in: "terminal"; shell: number }
  | { in: "chat" }
  | { in: "window"; window: Win }
  | { in: "outside" };

export function whereIs(agent: Agent, ancestors: number[], me: Win, windows: Win[]): Where {
  if (agent.kind === "background" && agent.id) return { in: "background", id: agent.id };
  const shell = me.shells.find((s) => ancestors.includes(s));
  if (shell !== undefined) return { in: "terminal", shell };
  if (ancestors.includes(me.pid)) return { in: "chat" };
  const window = windows.find(
    (w) => w.pid !== me.pid && (ancestors.includes(w.pid) || w.shells.some((s) => ancestors.includes(s))),
  );
  return window ? { in: "window", window } : { in: "outside" };
}

/** The process itself, its parent, and so on up. Empty where there is no `ps`. */
export function ancestorsOf(pid: number | undefined): Promise<number[]> {
  if (pid === undefined) return Promise.resolve([]);
  return new Promise((resolve) => {
    execFile("ps", ["-axo", "pid=,ppid="], { maxBuffer: 16 * 1024 * 1024 }, (error, stdout) => {
      resolve(error ? [] : chain(pid, stdout));
    });
  });
}

export function chain(pid: number, psOutput: string): number[] {
  const parent = new Map<number, number>();
  for (const line of psOutput.split("\n")) {
    const [p, pp] = line.trim().split(/\s+/).map(Number);
    if (p !== undefined && pp !== undefined) parent.set(p, pp);
  }
  const found: number[] = [];
  for (let p: number | undefined = pid; p && !found.includes(p); p = parent.get(p)) found.push(p);
  return found;
}
