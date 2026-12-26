// Runs inside the tab with the page about a month. It draws what Collie sends.

import type { How } from "./month.ts";
import type { ChangeCard, KindRow, MonthButton, MonthDo, MonthPage, PointRow } from "./monthLines.ts";
import { el, type Child } from "./page/dom.ts";
import { drawTab } from "./page/tab.ts";

/** What the person has folded out. */
const open = new Set<string>();
/** The dots look like those of the exam. */
const LOOKS: Record<How, [look: string, says: string]> = { caught: ["found", "caught by Claude's review"], late: ["partly", "caught, but left open"], missed: ["missed", "slipped through"] };

function fold(id: string, look: string, line: Child[], ...inside: Child[]): HTMLElement {
  const e = el("details", { class: look, ...(open.has(id) ? { open: "" } : {}) }, el("summary", { "data-id": id }, ...line), ...inside) as HTMLDetailsElement;
  e.addEventListener("toggle", () => (e.open ? open.add(id) : open.delete(id)));
  return e;
}

/** VS Code opens the address in the browser. */
const pointRow = ({ number, link, what, about }: PointRow) =>
  el("li", {}, link ? el("a", { href: link, title: link }, number) : el("span", { class: "quiet" }, number), el("div", {}, el("p", {}, what), el("p", { class: "quiet" }, about)));
const pointsOf = (points: PointRow[]) => el("ul", { class: "points" }, ...points.map(pointRow));

const change = ({ id, says, where, about, isNew, points }: ChangeCard) =>
  el(
    "article",
    {},
    el("h3", {}, says, el("span", { class: "quiet" }, where)),
    el("p", {}, about),
    isNew && el("p", { class: "quiet" }, "Claude noticed this. No rule looks for it."),
    fold(`change ${id}`, "", [points.length === 1 ? "Show the point" : `Show the ${points.length} points`], pointsOf(points)),
  );

function kind({ id, name, means, dots, about, points }: KindRow): HTMLElement {
  const row = el("span", { class: "dots", "aria-hidden": "true" }, ...dots.map((d) => el("i", { class: LOOKS[d][0] })));
  return fold(`kind ${id}`, "kind", [el("span", { title: means }, name), row, el("span", { class: "quiet" }, about)], pointsOf(points));
}

/** What the dots mean, of those that are there. */
const key = (kinds: KindRow[]) =>
  el("p", { class: "key quiet" }, el("span", {}, "One dot for each pull request:"), ...(Object.keys(LOOKS) as How[]).filter((how) => kinds.some((k) => k.dots.includes(how))).flatMap((how) => [el("i", { class: LOOKS[how][0] }), el("span", {}, LOOKS[how][1])]));

function table({ head, rows }: MonthPage["numbers"]): HTMLElement {
  const cell = (text: string, i: number) => (i === 0 ? el("th", { scope: "row" }, text) : el("td", {}, text));
  return el("table", {}, el("thead", {}, el("tr", {}, ...head.map((h) => el("th", { scope: "col" }, h)))), el("tbody", {}, ...rows.map((r) => el("tr", {}, ...r.map(cell)))));
}

drawTab<MonthPage, MonthDo>((page, send) => {
  const { title, about, gaps, changes, noChange, missedMost, madeMost, kindsNote, fine, tooFew, by, rules, numbers, foot, buttons } = page;
  const kinds = [...missedMost, ...madeMost];
  const button = ([what, label]: MonthButton, look: string) => el("button", { class: look, "data-id": JSON.stringify(what), click: () => send(what) }, label);
  const note = ({ text, button: b }: { text: string; button?: MonthButton }) => el("p", { class: "quiet" }, text, b && " ", b && button(b, "link"));
  const part = (name: string, ...inside: Child[]) => el("section", {}, el("h2", {}, name), ...inside);
  return [
    el("h1", {}, title),
    el("p", { class: "quiet" }, about),
    gaps.length > 0 && el("div", { class: "gaps" }, ...gaps.map(note)),
    (changes.length > 0 || noChange) && part("Change this", ...(changes.length ? changes.map(change) : [el("p", {}, noChange)]), by.text && note(by)),
    missedMost.length > 0 && part("Missed most", ...missedMost.map(kind)),
    madeMost.length > 0 && part("Made most", ...madeMost.map(kind)),
    kinds.length > 0 && el("div", { class: "under" }, key(kinds), kindsNote && el("p", { class: "quiet" }, kindsNote)),
    fine.length > 0 && part("Fine as it is", ...fine.map(({ name, text }) => el("p", {}, el("b", {}, name), " ", text))),
    tooFew && part("Too few to say", el("p", {}, tooFew)),
    (rules.length > 0 || numbers.rows.length > 0) &&
      el(
        "section",
        { class: "folds" },
        rules.length > 0 && fold("rules", "", ["What Collie's own rules say"], ...rules.map((r) => el("p", {}, el("b", {}, r.where), ` ${r.says}. `, el("span", { class: "quiet" }, r.about)))),
        numbers.rows.length > 0 && fold("numbers", "", ["The numbers"], table(numbers)),
      ),
    foot && el("p", { class: "quiet foot" }, foot),
    buttons.length > 0 && el("div", { class: "buttons" }, ...buttons.map((b) => button(b, ""))),
  ];
});
