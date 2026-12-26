// The third page: the chats at work and what they handed to each other, like the lines of a git history. Below them, in grey,
// the chats that were done in the last few days, so that nobody misses what one did after it left the Inbox.

import { graphOf, type Graph, type GraphChat } from "../lineGraph.ts";
import type { Chat, Pane, PastLine, Project } from "../pane.ts";
import { svg } from "./icons.ts";
import { action, answersTo, button, chatItems, clashRow, diff, el, onRightClick, plural, questionOf, span, type Child } from "./parts.ts";
import { send } from "./state.ts";

export function linesPage({ sections }: Pane): Child[] {
  const projects = sections.flatMap((s) => s.projects).filter((p) => p.chats.length || p.history.length);
  if (!projects.length) return [el("p", { class: "empty" }, "No chat is at work, and none was in the last three days. When one is, its line is here, and so is the chat that reviews it.")];
  const graphs = projects.map(graphFor);
  // All titles begin at the same place.
  const width = Math.max(...graphs.map((g) => g.width));
  return projects.map((p, i) => projectLines(p, { ...graphs[i]!, width }));
}

function graphFor({ chats, history, clashes }: Project): Graph {
  const pairs = clashes.map(({ chats: some }) => some.slice(0, 2).map((n) => chats.findIndex((c) => c.name === n)) as [number, number]);
  return graphOf([...chats, ...history].map(toGraph), pairs);
}

function projectLines({ root, name, place, chats, history, clashes }: Project, graph: Graph): HTMLElement {
  const all = [...chats, ...history];
  const rows = el("div", { class: "rows" }, ...all.flatMap((c) => [head(c), ...c.past.map(past)]), ...clashes.map((c) => clashRow(root, c, "bridge")));
  const e = el("div", { class: "lines" }, draw(graph), rows);
  return el("section", {}, el("h2", { class: "of" }, el("b", {}, name), place), e);
}

const toGraph = ({ state, step, past }: Chat): GraphChat => ({ look: state === "finished" ? "done" : state === "failed" ? "failed" : state, isAside: state === "working" && step === 2, past });

function head(chat: Chat): HTMLElement {
  const { root, name, title, state: how, ago, doing, done, review } = chat;
  const at = { root, name };
  const waits = how === "finished" && review && !review.isHandedOver;
  const isGone = how === "quiet";
  const about: Child[] = how === "needs" ? questionOf(chat) : how === "finished" && done ? [`${doing} · `, diff(done)] : isGone ? (done ? ["done · ", diff(done), ` in ${plural(done.files, "file")}`] : ["done"]) : [doing];
  const buttons =
    how === "needs" ? answersTo(chat, "line")
    : waits ? [action(`line:fix:${name}`, "Fix the notes", () => send({ do: "handOver", ...at }), "asks")]
    : how === "finished" && done ? [action(`line:review:${name}`, "Review", () => send({ do: "chatChanges", ...at }))]
    : isGone && done ? [action(`line:changes:${name}`, "Changes", () => send({ do: "chatChanges", ...at }))]
    : []; // prettier-ignore
  const e = el(
    "div",
    { class: isGone ? "head gone" : "head" },
    el("div", { class: "top" }, button(`line:${name}`, "title what", () => send({ do: "open", ...at }), title), span("ago", ago)),
    el("div", { class: "about" }, span("what", ...about), ...buttons),
  );
  return onRightClick(e, ...chatItems(chat));
}

const past = ({ text, done, ago }: PastLine) => el("div", { class: "past" }, span("what", text, done && " · ", done && diff(done)), span("ago", ago));

function draw({ width, height, dots, paths, bridges }: Graph): SVGElement {
  const fading = paths.filter((p) => p.fades);
  const ids = new Map(fading.map((p) => [p, `fade-${nextId++}`]));
  const defs = fading.map((p) => {
    const [y1, y2] = p.fades!;
    const stop = (offset: number, opacity: number) => svg("stop", { offset, class: `c${p.colour}`, "stop-opacity": opacity });
    // A line that goes straight down has no width, so its colours need places of their own.
    return svg("linearGradient", { id: ids.get(p)!, gradientUnits: "userSpaceOnUse", x1: 0, x2: 0, y1, y2 }, stop(0, 1), stop(0.55, 0.75), stop(1, 0));
  });
  const lines = paths.map((p) => svg("path", { d: p.d, class: `path c${p.colour}`, ...(p.fades ? { stroke: `url(#${ids.get(p)})` } : {}) }));
  const marks = dots.flatMap(({ x, y, look, colour }) => {
    if (look === "past") return [svg("circle", { cx: x, cy: y, r: 3.2, class: `dot c${colour}` })];
    const back = svg("circle", { cx: x, cy: y, r: 7.5, class: "gap" });
    if (look === "working") return [back, svg("circle", { cx: x, cy: y, r: 5, class: `dot c${colour}` }), svg("circle", { cx: x, cy: y, r: 1.8, class: `middle c${colour}` })];
    return [back, svg("circle", { cx: x, cy: y, r: 6, class: `sign ${look}` }), look === "done" || look === "quiet" ? svg("path", { d: `M${x - 2.6} ${y + 0.2}l1.9 1.9 3.4-3.9`, class: "tick" }) : svg("path", { d: `M${x} ${y - 3}v3.4M${x} ${y + 2.8}v.1`, class: "tick" })];
  });
  const between = bridges.flatMap(({ x1, x2, y }) => [svg("path", { d: `M${x1} ${y}H${x2}`, class: "bridge" }), svg("path", { d: `M${(x1 + x2) / 2} ${y - 5}l5 5-5 5-5-5z`, class: "bridge full" })]);
  const e = svg("svg", { width, height, viewBox: `0 0 ${width} ${height}`, "aria-hidden": "true" }, svg("defs", {}, ...defs), ...lines, ...between, ...marks);
  return e;
}

let nextId = 0;
