// How much of the plan's limits is used. Claude Code knows it for /usage, and tells it to a program that runs it. That isn't
// documented (looked up in 2.1.358), so without an answer that fits, Collie shows tokens only.

import { spawn } from "node:child_process";
import { childEnv } from "./claude.ts";
import type { Limit, Limits } from "./usage.ts";

const PATIENCE_MS = 20_000;

/** Without the person's settings, so that none of their hooks and servers start for this. `cwd` is an empty folder. */
const ARGS = ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--setting-sources=", "--strict-mcp-config", "--no-session-persistence"];

/** Undefined if this Claude Code doesn't say, or the person has no plan of claude.ai. */
export function askLimits(claude: string, cwd: string): Promise<Limits | undefined> {
  return new Promise((resolve) => {
    const child = spawn(claude, ARGS, { cwd, env: childEnv(), stdio: ["pipe", "pipe", "ignore"] });
    const timer = setTimeout(() => done(undefined), PATIENCE_MS);
    const done = (limits: Limits | undefined) => {
      clearTimeout(timer);
      child.kill();
      resolve(limits);
    };
    let text = "";
    child.stdout.setEncoding("utf8").on("data", (part: string) => {
      const lines = (text += part).split("\n");
      text = lines.pop()!;
      const answer = lines.map(readAnswer).find((a) => a !== undefined);
      if (answer !== undefined) done(answer ?? undefined);
    });
    child.on("error", () => done(undefined));
    child.on("exit", () => done(undefined));
    child.stdin.on("error", () => {}); // it ended early
    const ask = (id: string, request: object) => child.stdin.write(`${JSON.stringify({ type: "control_request", request_id: id, request })}\n`);
    ask("collie-start", { subtype: "initialize" });
    ask(ID, { subtype: "get_usage", skip_behaviors: true });
  });
}

const ID = "collie-usage";

/** Undefined for a line that isn't the answer, null for an answer without limits. */
export function readAnswer(line: string): Limits | null | undefined {
  if (!line.includes(ID)) return undefined;
  try {
    const { type, response } = JSON.parse(line) as { type?: string; response?: { request_id?: string; response?: { rate_limits?: Record<string, unknown> | null } } };
    if (type !== "control_response" || response?.request_id !== ID) return undefined;
    const { five_hour, seven_day } = response.response?.rate_limits ?? {};
    const [fiveHours, week] = [limitIn(five_hour), limitIn(seven_day)];
    return fiveHours || week ? { ...(fiveHours ? { fiveHours } : {}), ...(week ? { week } : {}) } : null;
  } catch {
    return undefined;
  }
}

function limitIn(value: unknown): Limit | undefined {
  const { utilization, resets_at } = (value ?? {}) as { utilization?: unknown; resets_at?: unknown };
  if (typeof utilization !== "number" || !(utilization >= 0)) return undefined;
  const endsAt = Date.parse(String(resets_at));
  return { percent: Math.min(100, Math.round(utilization)), ...(endsAt ? { endsAt } : {}) };
}
