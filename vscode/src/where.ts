// Where an agent is running, which decides what a click does.

import { execFile } from "node:child_process";
import type { Agent } from "./agents.ts";
import { containerProcesses, findDocker } from "./containers.ts";
import type { Win } from "./shared.ts";

export type Where =
  | { in: "background"; id: string }
  | { in: "terminal"; shell: number }
  | { in: "chat" }
  | { in: "window"; window: Win }
  /** In a dev container that no window has open. */
  | { in: "container" }
  | { in: "outside" };

/** `ancestors` are process ids on the agent's own side: in its container, or on this computer. */
export function whereIs(agent: Agent, ancestors: number[], me: Win, windows: Win[]): Where {
  const all = [me, ...windows.filter((w) => w.pid !== me.pid)];
  const side = all.filter((w) => w.place === agent.container?.folder);
  const go = (w: Win, there: Where): Where => (w === me ? there : { in: "window", window: w });

  // Any window in the same place can open a background session.
  if (agent.kind === "background" && agent.id) {
    if (side[0]) return go(side[0], { in: "background", id: agent.id });
    return { in: agent.container ? "container" : "outside" };
  }
  for (const w of side) {
    const shell = w.shells.find((s) => ancestors.includes(s));
    if (shell !== undefined) return go(w, { in: "terminal", shell });
    // In a container, chats run under VS Code's server there, not under the window's own process.
    if (agent.container || ancestors.includes(w.pid)) return go(w, { in: "chat" });
  }
  return { in: agent.container ? "container" : "outside" };
}

/** The process itself, its parent, and so on up. Empty where there is no `ps`. */
export async function ancestorsOf(agent: Agent): Promise<number[]> {
  const { pid, container } = agent;
  if (pid === undefined) return [];
  if (container) {
    const docker = findDocker();
    return docker ? containerProcesses(docker, container).then((list) => chain(pid, list), () => []) : [];
  }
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
