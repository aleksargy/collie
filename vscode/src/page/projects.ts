// The first page: the projects with their chats, and how much of the five hours is used.

import { short } from "../count.ts";
import type { Chat, Pane, Project, Section } from "../pane.ts";
import { timeOf } from "../usage.ts";
import { icon, ring } from "./icons.ts";
import { action, answersTo, button, chatItems, clashRow, el, folder, onRightClick, pips, plural, questionOf, span, tokens, type Child, type Item } from "./parts.ts";
import { openBox } from "./box.ts";
import { fold, isUnfolded, keep, send, state } from "./state.ts";

/** So many quiet chats of the project on show are in sight, and of the others. More would push the other projects out of it. */
const FEW = 5;
const FEWER = 2;

export function projectsPage(pane: Pane): Child[] {
  const { sections, panes } = pane;
  const { problem } = state.drawing!;
  const projects = sections.flatMap((s) => s.projects);
  const isGrouped = sections.some((s) => s.group !== undefined);
  return [
    problem && el("p", { class: "card" }, problem),
    pane.isRestricted ? trustCard() : panes === "untouched" ? setUpCard() : panes === "old" && moveCard(),
    projects.some((p) => p.chats.length + p.quiet.length > 0) && columns(),
    ...sections.flatMap((s) => [isGrouped && heading(s), ...s.projects.map(projectPart)]),
    !projects.length && panes !== "untouched" && el("p", { class: "empty" }, "No projects yet. Choose the ones you work on."),
    button("pick", "act pick", () => send({ do: "pickProjects" }), "Choose projects…"),
    ...elsewhere(pane.elsewhere),
  ];
}

const columns = () => el("div", { class: "row columns", "aria-hidden": "true" }, span("what", "Chat"), span("step", "Step"), span("tokens", "Tokens"), span("ago", "Active"));

/** Chats that have something to say, in projects that aren't on the list. */
function elsewhere(chats: Chat[]): Child[] {
  const roots = [...new Set(chats.map((c) => c.root))];
  if (!roots.length) return [];
  return [
    el("h2", {}, "Not on your list"),
    ...roots.map((root) => {
      const own = chats.filter((c) => c.root === root);
      const add = button(`add:${root}`, "act end", () => send({ do: "add", root }), "Add to the list");
      return el("section", { class: "project" }, el("div", { class: "row name", title: root }, el("b", {}, own[0]!.project), add), ...own.flatMap((c) => chatRows(c)));
    }),
  ];
}

const card = (text: string, id: string, label: string, run: () => void) => el("section", { class: "card" }, el("p", {}, text), button(id, "main", run, label));
const setUpCard = () => card("Work on all your projects in one window. Click a project here, and the window shows its chat, its files and its terminal. Chats in the other projects go on.", "setUp", "Set up the window", () => send({ do: "setUp" }));
/** After an update from a Collie that put the panes somewhere else. */
const moveCard = () => card("New: the terminal is a long bar at the bottom, with the chat and your files above it. Chats at work in this window stop when the panes move.", "setUp", "Move the panes", () => send({ do: "setUp" }));
const trustCard = () => card("VS Code turns chats and terminals off until you say that you trust the files in this window.", "trust", "Trust the files…", () => send({ do: "trust" }));

function heading({ group }: Section): HTMLElement {
  const h2 = el("h2", {}, group ?? "No group");
  return group === undefined ? h2 : onRightClick(h2, ...groupItems(group));
}

export const groupItems = (group: string): Item[] => [
  ["Choose its projects…", () => send({ do: "chooseProjects", group })],
  ["Rename the group…", () => send({ do: "renameGroup", group })],
  ["Remove the group", () => send({ do: "removeGroup", group })],
];

const projectItems = (root: string): Item[] => [
  ["New chat", () => send({ do: "newChat", root })],
  ["Start a chat from here…", () => openBox(root)],
  ["Open in a window of its own", () => send({ do: "openAlone", root })],
  ["Move to group…", () => send({ do: "moveToGroup", root })],
  ["Take off the list", () => send({ do: "takeOff", root })],
];

function projectPart(p: Project): HTMLElement {
  const { root, here, name, place } = p;
  const id = `project:${root}`;
  const isOpen = isUnfolded(id, true);
  const isBranch = place !== "" && !["dev container", "container not running", "not found"].includes(place);
  const isEmpty = !p.chats.length && !p.quiet.length && !p.archive.length;
  const arrow = el("button", { class: "arrow", "data-id": `fold:${root}`, "aria-expanded": String(isOpen), "aria-label": `Chats in ${name}`, click: () => fold(id) }, icon(isOpen ? "chevron-down" : "chevron-right"));
  const go = el("button", { class: "go", title: root, "data-id": `go:${root}`, click: () => send({ do: "go", root }) }, el("b", {}, name), place !== "" && span("place", isBranch && icon("git-branch"), place));
  // The project on show has Claude Code's own box on the right. For another one, nobody should have to go there first.
  const add = here ? `New chat in ${name}` : `Start a chat in ${name} from here`;
  const plus = el("button", { class: "plus", title: add, "aria-label": add, "data-id": `new:${root}`, click: () => (here ? send({ do: "newChat", root }) : openBox(root)) }, icon("add"));
  const signs = !isOpen && p.chats.length > 0 && span("signs", ...p.chats.slice(0, 5).map((c) => ring(c.state)));
  return el(
    "section",
    { class: here ? "project here" : "project" },
    onRightClick(el("div", { class: "row name" }, isEmpty ? span("arrow") : arrow, go, signs, plus, tokens(p.tokens)), ...projectItems(root)),
    ...(isOpen ? chatsOf(p) : []),
  );
}

function chatsOf({ root, here, chats, quiet, archive, clashes }: Project): Child[] {
  const some = here ? FEW : FEWER;
  // A line that says "1 more" would take as much room as the chat.
  const few = quiet.length > some + 1 ? some : quiet.length;
  const rows = (some: Chat[], isArchived: boolean) => some.flatMap((c) => chatRows(c, isArchived));
  return [
    ...rows(chats, false),
    ...clashes.map((c) => clashRow(root, c, "row")),
    ...rows(quiet.slice(0, few), false),
    ...(quiet.length > few ? folder(`more:${root}`, `${quiet.length - few} more`, "", () => rows(quiet.slice(few), false)) : []),
    ...(archive.length ? folder(`archive:${root}`, "Archive", String(archive.length), () => rows(archive, true)) : []),
  ];
}

/** The chat, and under it what it asks. Without `isArchived`, the chat has no archive to go to. */
function chatRows(chat: Chat, isArchived?: boolean): HTMLElement[] {
  const { root, name, title, state: how, step, ago, isOnShow, review } = chat;
  const row = button(`chat:${name}`, `row chat ${how}`, () => send({ do: "open", root, name }), ring(how), span("what", title), span("step", pips(step)), tokens(chat.tokens), span("ago", ago));
  row.title = chat.doing ? `${title}\n${chat.doing}` : title;
  if (isOnShow) row.setAttribute("aria-current", "true");
  const under = (text: Child[], buttons: Child[]) => el("div", { class: "row asked" }, span("what", ...text), ...buttons);
  return [
    onRightClick(row, ...chatItems(chat, isArchived)),
    ...(how === "needs" ? [under(questionOf(chat), answersTo(chat, "row"))] : []),
    ...(how === "finished" && review && !review.isHandedOver ? [under([`${plural(review.notes, "note")} from the review`], [action(`row:fix:${name}`, "Fix", () => send({ do: "handOver", root, name }), "asks")])] : []),
  ];
}

/** Under the list: the five hours that the plan counts. */
export function strip({ usage }: Pane): HTMLElement | undefined {
  const { window: five, limits } = usage;
  const { percent } = limits?.fiveHours ?? {};
  if (!five || (percent === undefined && !usage.isRead)) return undefined;
  const all = short(five.tokens) || "0";
  const left = percent === undefined ? span("", el("b", {}, all), " tokens in this 5 h window") : span("", el("b", {}, `${percent}%`), ` of your 5 h limit · ${all} tokens`);
  return button("strip", "strip", () => keep({ page: "Usage" }), span("ends", left, span("", `ends ${percent === undefined ? "about" : "at"} ${timeOf(five.endsAt)}`)), percent !== undefined && meter(percent));
}

export function meter(percent: number): HTMLElement {
  const bar = el("i", { class: percent >= 90 ? "full" : "" });
  bar.style.width = `${percent}%`; // the page's rules allow this, but no style in HTML
  return el("span", { class: "meter" }, bar);
}
