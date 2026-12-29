// "The course", the second view of the Lines tab: a piece of work goes from a spec to the build, a review and the pull
// request. Each chat stands at the step whose skill it ran last, and one button sends it on to the next.

import { COURSE, STEP_NAMES, type Work } from "../course.ts";
import type { Chat, Pane, Project } from "../pane.ts";
import { action, answersTo, button, el, plural, sign, span, type Child } from "./parts.ts";
import { send, state } from "./state.ts";

/** No more than this stand side by side at one step. The rest are in the rows below. */
const MOST_AT_A_STEP = 3;

export function coursePage({ sections }: Pane): Child[] {
  const projects = sections.flatMap((s) => s.projects);
  const all = projects.flatMap(chatsOf);
  const on = projects.map((p) => ({ p, chats: chatsOf(p).filter((c) => c.work) })).filter(({ chats }) => chats.length);
  const off = all.length - on.reduce((sum, { chats }) => sum + chats.length, 0);
  const how = "A chat stands at the step whose skill it ran last: one for a spec, the build, a review or the pull request. Collie goes by the skill's name.";
  if (!on.length) return [el("p", { class: "empty" }, "No chat is on the course. ", how, " Then one button here sends it on to the next step.")];
  return [...on.map(({ p, chats }) => projectCourse(p, chats)), el("p", { class: "hint course-hint" }, how, off > 0 && ` ${plural(off, "plain chat")} ${off === 1 ? "isn't" : "aren't"} on the course.`)];
}

/** Those of today. What is older is no longer on its way anywhere. */
const chatsOf = ({ chats, quiet }: Project): Chat[] => [...chats, ...quiet.filter((c) => c.isFromToday)];

function projectCourse({ name, place, mark }: Project, chats: Chat[]): HTMLElement {
  const at = (work: Work) => chats.filter((c) => c.work === work);
  const stations = COURSE.map((work) => {
    const here = at(work);
    const stand = el("div", { class: "stand" }, ...here.slice(0, MOST_AT_A_STEP).map(runner), here.length > MOST_AT_A_STEP && span("more", `+${here.length - MOST_AT_A_STEP}`));
    return el("div", { class: here.length ? "station has" : "station" }, stand, el("i", { class: "node", "aria-hidden": "true" }), span("step-name", STEP_NAMES[work]));
  });
  // The furthest first: it is the nearest to done.
  const rows = COURSE.toReversed().flatMap((work) => at(work).map(courseRow));
  // Without the flock nobody has paint on, so the name needs none either.
  const paint = state.drawing!.pane.hasFlock && el("i", { class: `paint p${mark % 4}${mark % 8 < 4 ? "" : " shoulder"}`, "aria-hidden": "true" });
  return el("section", { class: "course" }, el("h2", { class: "of" }, el("b", {}, name), paint, place), el("div", { class: "track" }, ...stations), ...rows);
}

const runner = (chat: Chat) => {
  const { root, name, title } = chat;
  const e = button(`course:at:${name}`, "runner", () => send({ do: "open", root, name }), sign(chat));
  e.title = title;
  return e;
};

function courseRow(chat: Chat): HTMLElement {
  const { root, name, title, state: how, doing, ago, work, onward } = chat;
  const buttons =
    how === "needs" ? answersTo(chat, "course")
    : onward ? [action(`course:on:${name}`, onward.label, () => send({ do: "sendOn", root, name }), "on")]
    : []; // prettier-ignore
  return el(
    "div",
    { class: `leg ${how}` },
    el("div", { class: "top" }, button(`course:${name}`, "title what", () => send({ do: "open", root, name }), title), span("ago", ago)),
    el("div", { class: "about" }, span("what", el("b", {}, STEP_NAMES[work!]), ` · ${doing || (how === "quiet" ? "quiet" : how)}`), ...buttons),
  );
}
