// What the Usage tab shows: the five hours that the plan's limit counts, today, the week, and where the tokens went.

import { short } from "./count.ts";
import { DAY_MS, HOUR_MS, SPAN_MS, sumOf, type Kinds } from "./kinds.ts";
import type { Sums } from "./tokens.ts";

/** How much of the plan is used, in percent, and when it starts anew. Claude Code knows this for a plan of claude.ai. */
export interface Limit {
  percent: number;
  /** Missing before the first message. */
  endsAt?: number;
}

export interface Limits {
  fiveHours?: Limit;
  week?: Limit;
}

export interface Heavy {
  title: string;
  project: string;
  tokens: number;
}

export interface Usage {
  /** Undefined while there is no such window: nobody has asked anything in the last five hours. */
  window?: { tokens: number; endsAt: number };
  today: number;
  week: number;
  /** For each hour of today, up to this one. Begins with the first one in which something happened. */
  hours: { hour: number; tokens: number }[];
  heaviest: Heavy[];
  /** Of today's tokens. */
  kinds: Kinds;
  limits?: Limits;
  /** False until all files were read once. */
  isRead: boolean;
}

const WINDOW_MS = 5 * HOUR_MS;

/** Claude's five hours begin with the first message after the last five were over. */
export function windowOf(spans: Map<number, Kinds>, now: number): { from: number; endsAt: number } | undefined {
  let from: number | undefined;
  for (const span of [...spans.keys()].sort((a, b) => a - b)) {
    const at = span * SPAN_MS;
    if (sumOf(spans.get(span)!) > 0 && (from === undefined || at >= from + WINDOW_MS)) from = at;
  }
  return from !== undefined && now < from + WINDOW_MS ? { from, endsAt: from + WINDOW_MS } : undefined;
}

export function usageOf(sums: Sums, now: number, limits: Limits | undefined, about: (session: string) => { title: string; project: string } | undefined, isRead: boolean): Usage {
  const { spans, week } = sums;
  const known = limits?.fiveHours?.endsAt;
  const own = known !== undefined && known > now ? { from: known - WINDOW_MS, endsAt: known } : windowOf(spans, now);
  // The window of the plan can begin in the middle of a span.
  const between = (from: number, to = Infinity) => [...spans].filter(([span]) => (span + 1) * SPAN_MS > from && span * SPAN_MS < to).map(([, kinds]) => kinds);
  const sum = (all: Kinds[]) => all.reduce((n, kinds) => n + sumOf(kinds), 0);
  const midnight = new Date(now).setHours(0, 0, 0, 0);
  const today = between(midnight);
  const hours = hoursSince(midnight, now).map(({ hour, from, to }) => ({ hour, tokens: sum(between(from, to)) }));
  const first = hours.findIndex((h) => h.tokens > 0);
  const heaviest = [...week].sort((a, b) => b[1] - a[1]).flatMap(([session, tokens]) => {
    const chat = about(session);
    return chat && tokens ? [{ ...chat, tokens }] : [];
  });
  return {
    ...(own ? { window: { tokens: sum(between(own.from)), endsAt: own.endsAt } } : {}),
    today: sum(today),
    week: sum(between(now - 7 * DAY_MS)),
    hours: first < 0 ? [] : hours.slice(first),
    heaviest: heaviest.slice(0, 5),
    kinds: today.reduce<Kinds>((all, k) => [all[0] + k[0], all[1] + k[1], all[2] + k[2], all[3] + k[3]], [0, 0, 0, 0]),
    ...(limits ? { limits } : {}),
    isRead,
  };
}

function hoursSince(midnight: number, now: number): { hour: number; from: number; to: number }[] {
  const all = [];
  for (let from = midnight; from <= now; from += HOUR_MS) all.push({ hour: new Date(from).getHours(), from, to: from + HOUR_MS });
  return all;
}

export const timeOf = (at: number) => new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });

/** The five hours in one line. Undefined when nobody has asked anything in them. */
export function windowText({ window, limits }: Usage, now: number): string | undefined {
  if (!window) return undefined;
  const { percent } = limits?.fiveHours ?? {};
  const about = percent === undefined ? `${short(window.tokens) || "0"} tokens in this 5 h window` : `${percent}% of your 5 h limit · ${short(window.tokens) || "0"} tokens`;
  return window.endsAt > now ? `${about} · ends ${percent === undefined ? "about" : "at"} ${timeOf(window.endsAt)}` : about;
}
