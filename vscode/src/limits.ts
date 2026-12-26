// How much of the plan's limits is used. Claude Code knows it for /usage, and tells it to a program that runs it. That isn't
// documented (looked up in 2.1.358), so without an answer that fits, Collie says nothing about it.

import { spawn } from "node:child_process";
import { childEnv } from "./claude.ts";

/** How much is used, in percent, and when it starts anew. */
export interface Limit {
  percent: number;
  /** Missing before the first message. */
  endsAt?: number;
}

export interface Limits {
  fiveHours?: Limit;
  week?: Limit;
}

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

/** What Collie says about it. */
export interface PlanLine {
  text: string;
  /** Both limits, for whoever points at the line. */
  about: string;
  /** Little enough is left that a big task may not fit in any more. */
  isNear: boolean;
}

/** From so many percent on, the line stands out. */
const NEAR = 80;

/** One line about the limit that comes first: the five hours, or the week once that is nearly used up. Undefined if nobody knows. */
export function planLine(limits: Limits, now: number): PlanLine | undefined {
  // By now the five hours or the week from the last answer can be over, and nobody knows yet how it goes on.
  const [fiveHours, week] = [limits.fiveHours, limits.week].map((l) => (l?.endsAt !== undefined && l.endsAt <= now ? undefined : l));
  const isWeek = week !== undefined && week.percent >= NEAR && week.percent > (fiveHours?.percent ?? 0);
  const first = isWeek ? week : fiveHours;
  if (!first) return undefined;
  const all = [fiveHours && `5 hours: ${fiveHours.percent}% used${resets(fiveHours, now)}`, week && `Week: ${week.percent}% used${resets(week, now)}`];
  return { text: `Plan: ${first.percent}%${isWeek ? " of the week" : ""} used${resets(first, now)}`, about: all.filter(Boolean).join("\n"), isNear: first.percent >= NEAR };
}

/** The day as well, if that is more than half a day away. */
function resets({ endsAt }: Limit, now: number): string {
  if (endsAt === undefined) return "";
  const at = new Date(endsAt);
  const day = endsAt - now > 12 * 60 * 60_000 ? `${at.toLocaleDateString("en", { weekday: "long" })} ` : "";
  return `, resets ${day}at ${at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hourCycle: "h23" })}`;
}
