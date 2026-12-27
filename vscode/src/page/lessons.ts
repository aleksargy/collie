// The fourth page: what the person keeps saying to Claude, and whether the rules that came of it hold.

import type { ExamLine } from "../examLines.ts";
import type { HeldLine, LessonLine, SaidLine } from "../lessonLines.ts";
import type { Pane } from "../pane.ts";
import type { ShiftLine } from "../shiftLines.ts";
import { icon } from "./icons.ts";
import { action, button, el, folder, onRightClick, span, type Child, type Item } from "./parts.ts";
import { fold, isUnfolded, send } from "./state.ts";

const MAKE = { rule: "Make it a rule", check: "Make it a check" } as const;
const make = (how: "rule" | "check", id: string) => () => send({ do: how === "rule" ? "makeRule" : "makeCheck", id });

export function lessonsPage({ exam, lessons, shifts }: Pane): Child[] {
  const { lead, about, isReading, said, held, refused } = lessons;
  return [
    el("section", { class: "day" }, el("p", {}, lead), el("p", { class: "sum" }, about, !isReading && " ", !isReading && button("findLessons", "act", () => send({ do: "findLessons" }), "Look now"))),
    ...said.flatMap(saidRow),
    ...(held.length ? [el("h2", { class: "label" }, "Do your rules hold?"), ...held.flatMap(heldRow)] : []),
    (said.length > 0 || held.length > 0) && el("p", { class: "hint" }, "A rule is a sentence that Claude reads. A check is a small program that stops it."),
    ...(refused.length ? folder("refused", "Not a rule", String(refused.length), () => refused.map(refusedRow), "label") : []),
    ...(shifts.length ? [el("h2", { class: "label" }, "What changed in how you work"), ...shiftRows(shifts)] : []),
    el("h2", { class: "label" }, "Exam for a new skill"),
    ...examRow(exam),
  ];
}

function examRow({ text, isThere }: ExamLine): Child[] {
  const [open, create] = [() => send({ do: "showExam" }), () => send({ do: "newExam" })];
  return [el("section", { class: "lesson exam" }, el("p", { class: "source" }, text), el("div", { class: "actions" }, isThere && action("exam:open", "Open", open), action("exam:new", isThere ? "Try another skill…" : "Try a new skill…", create)))];
}

function saidRow({ id, said, often, where, becomes, ways, times }: LessonLine): Child[] {
  const [first, other] = ways as ["rule" | "check", "rule" | "check"];
  const isOpen = isUnfolded(`said:${id}`);
  const count = button(`lesson:times:${id}`, "act end", () => fold(`said:${id}`), often);
  count.setAttribute("aria-expanded", String(isOpen));
  const refuse = () => send({ do: "refuseLesson", id });
  const row = el(
    "section",
    { class: "lesson" },
    el("div", { class: "top" }, el("p", { class: "title" }, `“${said}”`), count),
    el("p", { class: "source" }, `${where}. Would become: ${becomes}`),
    el("div", { class: "actions" }, action(`lesson:make:${id}`, MAKE[first], make(first, id)), action(`lesson:refuse:${id}`, "Not a rule", refuse)),
    isOpen && timesOf(times),
  );
  return [onRightClick(row, [MAKE[first], make(first, id)], [MAKE[other], make(other, id)], ["Not a rule", refuse])];
}

/** When they said it. A click opens the chat. */
const timesOf = (times: SaidLine[]) =>
  el("div", { class: "times" }, ...times.map(({ root, session, text, about }) => button(`time:${session}:${text}`, "time", () => send({ do: "open", root, name: session }), span("text", text), span("source", about))));

const LOOKS = { holds: ["check", "yes"], broken: ["warning", "warns"], waits: ["clockface", "open"] } as const;

function heldRow({ id, rule, about, look, help, isGone, times }: HeldLine): Child[] {
  const [name, colour] = LOOKS[look];
  const isOpen = times.length > 0 && isUnfolded(`held:${id}`);
  const drop = () => send({ do: "refuseLesson", id });
  const words = [span("text", rule), span("source", about)];
  const items: Item[] = [["It's no rule any more", drop]];
  const row = el(
    "div",
    { class: "point" },
    icon(name, colour),
    times.length ? button(`held:${id}`, "grow", () => fold(`held:${id}`), ...words) : el("div", { class: "grow" }, ...words),
    help === "check" && action(`held:check:${id}`, MAKE.check, make("check", id)),
    help === "fix" && action(`held:fix:${id}`, "Mend it", () => send({ do: "fixCheck", id })),
    isGone && action(`held:drop:${id}`, "Forget it", drop),
  );
  return [onRightClick(row, ...items), isOpen && timesOf(times)];
}

/** So many changes are in sight at once. */
const NEWEST = 5;

function shiftRows(shifts: ShiftLine[]): Child[] {
  const [first, more] = [shifts.slice(0, NEWEST), shifts.slice(NEWEST)];
  return [...first.map(shiftRow), ...(more.length ? folder("shifts", "Earlier changes", String(more.length), () => more.map(shiftRow)) : [])];
}

const SHIFTS = { better: ["check", "yes"], same: ["warning", "warns"], open: ["clockface", "open"], undone: ["circle-slash", "open"], unnoted: ["info", "open"] } as const;

function shiftRow({ id, text, about, look, chat }: ShiftLine): Child {
  const [name, colour] = SHIFTS[look];
  const show = () => send({ do: "showShift", id });
  const row = el("div", { class: "point" }, icon(name, colour), button(`shift:${id}`, "grow", show, span("text", text), span("source", about)));
  return onRightClick(row, ["Show before and after", show], chat && [`Open the chat “${chat.title}”`, () => send({ do: "open", root: chat.root, name: chat.name })]);
}

const refusedRow = ({ id, said }: { id: string; said: string }) =>
  el("div", { class: "point" }, el("div", { class: "grow" }, span("text", `“${said}”`)), action(`refused:back:${id}`, "Take back", () => send({ do: "takeLessonBack", id })));
