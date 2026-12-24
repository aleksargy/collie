// The fourth page: how many tokens the chats took, and how much of the plan that is.

import { short } from "../count.ts";
import { sumOf } from "../kinds.ts";
import type { Pane } from "../pane.ts";
import { timeOf, type Limit, type Usage } from "../usage.ts";
import { icon } from "./icons.ts";
import { button, el, span, type Child } from "./parts.ts";
import { meter } from "./projects.ts";
import { send } from "./state.ts";

/** In pixels, how high the highest hour is. */
const HIGHEST = 52;
const KINDS = ["New input", "Answers", "Writing the cache", "Reading the cache"];

export function usagePage({ usage, asksPlan }: Pane): Child[] {
  const { window: five, today, week, hours, heaviest, limits, isRead } = usage;
  if (!isRead) return [el("p", { class: "empty" }, "Counting the tokens of your chats. The first time, this takes a while.")];
  const [number, unit] = split(five?.tokens ?? 0);
  const { fiveHours } = limits ?? {};
  const sum = (n: number, text: string) => el("div", {}, el("b", {}, short(n) || "0"), text);
  return [
    el("div", { class: "hero" }, el("div", { class: "big" }, number, el("small", {}, unit)), el("div", { class: "sums" }, sum(today, "today"), sum(week, "in 7 days"))),
    el("p", { class: "under" }, "tokens in this 5 hour window", five && span("faint", ` · ends ${fiveHours?.endsAt ? "at" : "about"} ${timeOf(five.endsAt)}`)),
    ...(limits ? [limit("5 hour limit", fiveHours), limit("Weekly limit", limits.week)] : []),
    hours.length > 0 && el("h2", {}, "Tokens per hour, today"),
    hours.length > 0 && chart(hours),
    heaviest.length > 0 && el("h2", {}, "Heaviest chats, last 7 days"),
    ...heaviest.map((c) => el("div", { class: "heavy" }, el("div", {}, el("span", { class: "what", title: c.title }, c.title), span("project-name", c.project), span("tokens", short(c.tokens))), share((c.tokens / heaviest[0]!.tokens) * 100))),
    today > 0 && el("h2", {}, "Where today's tokens went"),
    today > 0 && kinds(usage),
    !limits && planNote(asksPlan),
  ];
}

function split(tokens: number): [string, string] {
  const [, number, unit] = /^([\d.]*)(\D*)$/.exec(short(tokens) || "0")!;
  return [number!, unit!];
}

function limit(name: string, is: Limit | undefined): Child {
  if (!is) return undefined;
  const { percent, endsAt } = is;
  const day = endsAt !== undefined && new Date(endsAt).toDateString() !== new Date().toDateString() ? `${new Date(endsAt).toLocaleDateString("en", { weekday: "short" })} ` : "";
  return el("div", { class: "limit" }, el("div", {}, el("b", {}, `${percent}%`), ` of your ${name.toLowerCase()}`, endsAt !== undefined && span("ago", `starts anew ${day}${timeOf(endsAt)}`)), meter(percent));
}

function chart(hours: Usage["hours"]): HTMLElement {
  const most = Math.max(...hours.map((h) => h.tokens));
  const highest = hours.findIndex((h) => h.tokens === most);
  const columns = hours.map(({ hour, tokens }, i) => {
    const bar = el("i", {});
    bar.style.height = `${tokens ? Math.max(2, Math.round((tokens / most) * HIGHEST)) : 0}px`;
    const isNow = i === hours.length - 1;
    // Twelve numbers fit under it, also when the pane is narrow.
    const every = Math.ceil(hours.length / 12);
    return el("div", { class: isNow ? "now" : "", title: `${hour}:00, ${short(tokens) || "no"} tokens` }, i === highest && span("most", short(tokens)), bar, el("span", {}, (hours.length - 1 - i) % every ? "" : String(hour)));
  });
  return el("div", { class: "chart", role: "img", "aria-label": hours.map((h) => `${h.hour}:00 ${short(h.tokens) || "0"}`).join(", ") }, ...columns);
}

function share(percent: number): HTMLElement {
  const e = meter(percent);
  e.classList.add("share");
  e.firstElementChild!.className = "";
  return e;
}

function kinds({ kinds: all }: Usage): HTMLElement {
  const sum = sumOf(all);
  const rows = all.map((n, i) => ({ name: KINDS[i]!, n })).sort((a, b) => b.n - a.n);
  const percent = (n: number) => (n && n / sum < 0.01 ? "under 1%" : `${Math.round((n / sum) * 100)}%`);
  return el("div", { class: "kinds" }, ...rows.map(({ name, n }) => el("div", {}, name, el("b", {}, percent(n)))));
}

function planNote(asksPlan: boolean): HTMLElement {
  const text = asksPlan ? "Claude Code hasn't said how much of your plan is used. It only does for a Claude plan, not for an API key." : "Collie can also show how much of your plan is used. It asks Claude Code for that.";
  return el("div", { class: "info" }, icon("info"), el("span", {}, text, !asksPlan && " ", !asksPlan && button("asksPlan", "act", () => send({ do: "asksPlan", value: true }), "Show it")));
}
