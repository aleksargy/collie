// Runs inside the tab with the page about a month. It draws what Collie sends.

import type { How } from "./month.ts";
import type { ChangeCard, KindRow, MonthPage } from "./monthLines.ts";
import type { MonthButton, MonthDo, PointRow } from "./monthWords.ts";
import { el, type Child } from "./page/dom.ts";
import { drawTab } from "./page/tab.ts";
import type { TrialCard, TriedRow } from "./trialLines.ts";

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

type Buttons = (all: MonthButton[], first?: string) => HTMLElement | false;
type Link = (button: MonthButton) => HTMLElement;

const change = ({ id, says, where, about, isNew, points, state, buttons }: ChangeCard, buttonsOf: Buttons) =>
  el(
    "article",
    {},
    el("h3", {}, says, el("span", { class: "quiet" }, where)),
    el("p", {}, about),
    isNew && el("p", { class: "quiet" }, "Claude noticed this. No rule looks for it."),
    fold(`change ${id}`, "", [points.length === 1 ? "Show the point" : `Show the ${points.length} points`], pointsOf(points)),
    state && el("p", { class: "state" }, state),
    buttonsOf(buttons),
  );

const trial = ({ says, where, about, better, slipped, suggestion, cost, buttons, isDue }: TrialCard, buttonsOf: Buttons, link: Link) =>
  el(
    "article",
    {},
    el("h3", {}, says, el("span", { class: "quiet" }, where)),
    el("p", {}, about),
    better && el("p", {}, better),
    slipped && el("p", {}, slipped.text, slipped.button && " ", slipped.button && link(slipped.button)),
    slipped && fold("slipped", "", [slipped.count === 1 ? "Show the point" : `Show the ${slipped.count} points`], ...slipped.parts.map((s) => el("div", { class: "part" }, pointsOf(s.points), s.text && el("p", { class: "quiet" }, s.text, s.button && " ", s.button && link(s.button))))),
    suggestion && el("p", { class: "state" }, suggestion),
    buttonsOf(buttons, isDue ? "first" : ""),
    cost && el("p", { class: "quiet" }, cost),
  );

const tried = ({ day, says, where, about, buttons }: TriedRow, link: Link) =>
  el("li", {}, el("span", { class: "quiet" }, day), el("div", {}, el("p", {}, says, " ", el("span", { class: "quiet" }, where)), el("p", { class: "quiet" }, about, ...buttons.flatMap((b) => [" ", link(b)]))));

function kind({ id, name, means, dots, about, since, points }: KindRow): HTMLElement {
  const row = el("span", { class: "dots", "aria-hidden": "true" }, ...dots.map((d) => el("i", { class: LOOKS[d][0] })));
  const line = fold(`kind ${id}`, "kind", [el("span", { title: means }, name), row, el("span", { class: "quiet" }, about)], pointsOf(points));
  return since ? el("div", { class: "kindSince" }, line, el("p", { class: "quiet" }, since)) : line;
}

/** What the dots mean, of those that are there. */
const key = (kinds: KindRow[]) =>
  el("p", { class: "key quiet" }, el("span", {}, "One dot for each pull request:"), ...(Object.keys(LOOKS) as How[]).filter((how) => kinds.some((k) => k.dots.includes(how))).flatMap((how) => [el("i", { class: LOOKS[how][0] }), el("span", {}, LOOKS[how][1])]));

function table({ head, rows }: MonthPage["numbers"]): HTMLElement {
  const cell = (text: string, i: number) => (i === 0 ? el("th", { scope: "row" }, text) : el("td", {}, text));
  return el("div", { class: "wide" }, el("table", {}, el("thead", {}, el("tr", {}, ...head.map((h) => el("th", { scope: "col" }, h)))), el("tbody", {}, ...rows.map((r) => el("tr", {}, ...r.map(cell))))));
}

drawTab<MonthPage, MonthDo>((page, send) => {
  const { title, about, gaps, trial: onTrial, next, tried: all, changes, noChange, steps, missedMost, madeMost, kindsNote, fine, tooFew, by, rules, numbers, foot, buttons } = page;
  const kinds = [...missedMost, ...madeMost];
  const button = ([what, label]: MonthButton, look: string) => el("button", { class: look, "data-id": JSON.stringify(what), click: () => send(what) }, label);
  const link = (b: MonthButton) => button(b, "link");
  const buttonsOf: Buttons = (bs, first = "") => bs.length > 0 && el("div", { class: "buttons" }, ...bs.map((b, i) => button(b, i ? "" : first)));
  const note = ({ text, button: b }: { text: string; button?: MonthButton }) => el("p", { class: "quiet" }, text, b && " ", b && link(b));
  const part = (name: string, ...inside: Child[]) => el("section", {}, el("h2", {}, name), ...inside);
  return [
    el("h1", {}, title),
    el("p", { class: "quiet" }, about),
    gaps.length > 0 && el("div", { class: "gaps" }, ...gaps.map(note)),
    onTrial && part(onTrial.heading, trial(onTrial, buttonsOf, link)),
    next && part("Its turn now", el("article", {}, el("h3", {}, next.says, el("span", { class: "quiet" }, next.where)), el("p", {}, "This big change waited until nothing else was on trial."), buttonsOf([next.button]))),
    (changes.length > 0 || noChange) && part("Change this", ...(changes.length ? changes.map((c) => change(c, buttonsOf)) : [el("p", {}, noChange)]), by.text && note(by)),
    (steps || missedMost.length > 0) && part("Missed most", steps && el("p", { class: "steps" }, steps), ...missedMost.map(kind)),
    madeMost.length > 0 && part("Made most", ...madeMost.map(kind)),
    kinds.length > 0 && el("div", { class: "under" }, key(kinds), kindsNote && el("p", { class: "quiet" }, kindsNote)),
    fine.length > 0 && part("Fine as it is", ...fine.map(({ name, text }) => el("p", {}, el("b", {}, name), " ", text))),
    tooFew && part("Too few to say", el("p", {}, tooFew)),
    (all.length > 0 || rules.length > 0 || numbers.rows.length > 0) &&
      el(
        "section",
        { class: "folds" },
        all.length > 0 && fold("tried", "", ["Tried before"], el("ul", { class: "points tried" }, ...all.map((t) => tried(t, link)))),
        rules.length > 0 && fold("rules", "", ["What the rules say, and what was left out"], ...rules.map((r) => el("p", {}, el("b", {}, r.where), ` ${r.says}. `, el("span", { class: "quiet" }, r.about), r.button && " ", r.button && link(r.button)))),
        numbers.rows.length > 0 && fold("numbers", "", ["The numbers"], numbers.about && el("p", {}, numbers.about), table(numbers)),
      ),
    foot && el("p", { class: "quiet foot" }, foot),
    buttonsOf(buttons),
  ];
});
