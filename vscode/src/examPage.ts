// Runs inside the tab with the exam of a skill. It draws what Collie sends.

import type { ExamDo, ExamPage, ExamRow, Side } from "./examLines.ts";
import type { ExamDrawing } from "./examTab.ts";
import type { Mark } from "./judging.ts";
import { el, type Child } from "./page/dom.ts";

const vscode = acquireVsCodeApi();
let drawn = "";

declare function acquireVsCodeApi(): { postMessage(message: ExamDo | "ready"): void };

const SAYS: Record<Mark, string> = { found: "found", partly: "half found", missed: "missed" };

/** One dot for each time that the skill looked. */
const dots = (marks: (Mark | undefined)[]) =>
  el("span", { class: "dots", role: "img", "aria-label": marks.map((m) => (m ? SAYS[m] : "to come")).join(", ") }, ...marks.map((m) => el("i", { class: m ?? "open" })));

const rowOf = ({ what, where, case: name, marks, note, isLost }: ExamRow) =>
  el("tr", isLost ? { class: "lost" } : {}, el("th", { scope: "row", ...(where ? { title: where } : {}) }, what), el("td", { class: "quiet" }, name), el("td", {}, dots(marks.old)), el("td", {}, dots(marks.new)), el("td", { class: isLost ? "note" : "quiet" }, note));

function tableOf({ groups, took }: ExamPage): Child {
  if (!groups.length) return undefined;
  const top = ["Known mistake", "Pull request", "Old skill", "New skill"].map((t) => el("th", { scope: "col" }, t));
  const time = (side: Side) => el("td", {}, took[side]);
  return el(
    "table",
    {},
    el("thead", {}, el("tr", {}, ...top, el("td"))),
    ...groups.map(({ name, rows }) => el("tbody", {}, groups.length > 1 && el("tr", { class: "group" }, el("th", { scope: "colgroup", colspan: "5" }, name)), ...rows.map(rowOf))),
    (took.old || took.new) && el("tfoot", {}, el("tr", {}, el("th", { scope: "row", class: "quiet" }, "Time for one pull request"), el("td"), time("old"), time("new"), el("td"))),
  );
}

/** What the dots mean. */
const key = () => el("p", { class: "key quiet" }, ...(["found", "partly", "missed"] as const).flatMap((m) => [el("i", { class: m }), el("span", {}, SAYS[m])]));

function draw({ theme, page }: ExamDrawing): void {
  document.body.dataset.theme = theme;
  if (!page) return;
  const { lead, about, problem, why, others, hasResults, decided, buttons, groups } = page;
  // The first one stands out, unless it stops something.
  const button = ([what, label]: [ExamDo, string], i: number) => el("button", { class: i === 0 && what !== "stop" ? "first" : "", "data-do": what, click: () => vscode.postMessage(what) }, label);
  const held = (document.activeElement as HTMLElement | null)?.dataset.do;
  const { scrollY } = window;
  document.body.replaceChildren(
    ...[
      el("h1", {}, lead),
      el("p", { class: "quiet" }, about),
      problem && el("p", { class: "problem" }, problem),
      tableOf(page),
      groups.length > 0 && key(),
      why.length > 0 && el("section", {}, el("h2", { class: "quiet" }, why.length === 1 ? "Why it lost one" : "Why it lost them"), ...why.map((w) => el("p", {}, w))),
      hasResults && el("p", { class: "quiet more" }, others, others && " ", el("button", { class: "link", "data-do": "results", click: () => vscode.postMessage("results") }, "Open the results")),
      (decided || buttons.length > 0) && el("footer", {}, decided && el("p", {}, decided), ...buttons.map(button)),
    ].filter((c): c is HTMLElement => Boolean(c)),
  );
  if (held) document.querySelector<HTMLElement>(`[data-do="${held}"]`)?.focus();
  window.scrollTo(0, scrollY);
}

window.addEventListener("message", ({ data }: MessageEvent<ExamDrawing>) => {
  const now = JSON.stringify(data);
  if (now === drawn) return;
  drawn = now;
  draw(data);
});
vscode.postMessage("ready");
