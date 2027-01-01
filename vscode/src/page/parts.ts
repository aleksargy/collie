// What the pages of Collie's pane are made of.

import { stateIn } from "../inbox.ts";
import type { Chat, Clash } from "../pane.ts";
import type { Done } from "../work.ts";
import { el, type Child } from "./dom.ts";
import { chatFigure } from "./figures.ts";
import { icon, ring, type State } from "./icons.ts";
import { fold, isUnfolded, send, state } from "./state.ts";

export { el, type Child };

export const button = (id: string, look: string, run: () => void, ...children: Child[]) => el("button", { class: look, "data-id": id, click: run }, ...children);
export const span = (look: string, ...children: Child[]) => el("span", { class: look }, ...children);
export const code = (text: string) => el("code", {}, text);
export const plural = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;
export const diff = ({ added, removed }: Pick<Done, "added" | "removed">) => span("diff", el("b", { class: "added" }, `+${added}`), " ", el("b", { class: "removed" }, `−${removed}`));

/** What else goes on for a chat, a lamb each: its helpers, or what still runs in the background after its answer. */
export const runsFor = ({ waitsFor, helpers = [] }: Chat): string[] => waitsFor ?? helpers;

/** How the ring of a chat looks. */
export const lookOf = ({ state, waitsFor }: Chat): State => (waitsFor ? "background" : state);

/** How a chat is doing, at the start of its row: as one of the flock, or as a ring for whoever has that switched off. */
export function sign(chat: Chat, scale = 1): Element {
  // Only the Inbox still shows a chat that someone has opened as it was before.
  const { opened, ...now } = chat;
  const isBig = scale > 1;
  if (!state.drawing?.pane.hasFlock) return ring(isBig ? stateIn(chat) : lookOf(chat));
  return chatFigure(isBig ? chat : now, scale);
}

/** What is to know about a chat that isn't in its row. */
export const aboutChat = (chat: Chat): string => [chat.title, chat.doing, ...(runsFor(chat).length > 1 ? runsFor(chat) : [])].filter(Boolean).join("\n");

/** How far a task is: built, reviewed, fixed. */
export function pips(step: number | undefined): Child {
  if (step === undefined) return undefined;
  const text = ["", "Building. A fresh chat reviews it after that.", "A fresh chat is reviewing it.", "Going through what the review found.", "Built and reviewed."][step] ?? "";
  return el("span", { class: "pips", title: text }, ...[1, 2, 3].map((i) => el("i", { class: i < step ? "past" : i === step ? "now" : "" })));
}

/** A small button with a word on it. `key` is a letter that does the same. */
export function action(id: string, label: string, run: () => void, look = "", key = ""): HTMLElement {
  return button(id, `action ${look}`, run, label, key !== "" && el("kbd", {}, key));
}

/** A line that shows and hides what is under it. */
export function folder(id: string, name: string, count: string, inside: () => Child[], look = "row fold"): Child[] {
  const isOpen = isUnfolded(id);
  const row = button(id, look, () => fold(id), icon(isOpen ? "chevron-down" : "chevron-right"), span("what", name), count !== "" && span("count", count));
  row.setAttribute("aria-expanded", String(isOpen));
  return [row, ...(isOpen ? inside() : [])];
}

// What a chat asks

/** What it wants, in the words of a line under its title. */
export function questionOf({ ask, doing }: Chat): Child[] {
  if (!ask) return [doing];
  return [...nextOf(ask), ...wordsOf(ask)];
}

/** Without that, the second of two questions looks as if the answer to the first one was lost. */
export const nextOf = ({ next }: NonNullable<Chat["ask"]>): Child[] => (next ? [span("next", icon("check"), `${next} Next:`), " "] : []);

function wordsOf(ask: NonNullable<Chat["ask"]>): Child[] {
  if (ask.kind === "question") return [`“${ask.object}”`];
  if (ask.kind === "plan") return ["Has a plan for you to read"];
  return [`${ask.verb} `, code(ask.object), "?"];
}

/** The buttons for that. Without the whole of it in sight, nobody should say yes. `key` tells which letters do the same, if any do. */
export function answersTo(chat: Chat, id: string, hasKeys = false): HTMLElement[] {
  const { ask, name, root } = chat;
  const key = (k: string) => (hasKeys ? k : "");
  const open = (label: string) => action(`${id}:open:${name}`, label, () => send({ do: "open", root, name }), "asks", key("⏎"));
  // Collie goes on with one that isn't running any more. One that another program has, only that program can.
  if (!ask && chat.isInterrupted && !chat.isOutOfReach) return [action(`${id}:carryOn:${name}`, "Carry on", () => send({ do: "carryOn", root, name }), "asks", key("⏎"))];
  if (!ask) return [open("Open")];
  if (ask.kind === "question") return [action(`${id}:answer:${name}`, "Answer", () => send({ do: "choose", root, name }), "asks", key("⏎"))];
  if (ask.kind === "plan" || !ask.isWhole) return [open(ask.kind === "plan" ? "Read it" : "Look at it")];
  const reply = (yes: boolean) => () => send({ do: "reply", name, object: ask.object, yes });
  return [action(`${id}:allow:${name}`, "Allow", reply(true), "asks", key("⏎")), action(`${id}:deny:${name}`, "Deny", reply(false), "", key("D"))];
}

/** Several chats that change the same files. */
export function clashRow(root: string, { chats, files }: Clash, look: string): HTMLElement {
  const [first] = files as [string];
  const who = chats.length === 2 ? "Both are" : `${chats.length} chats are`;
  const more = files.length > 1 ? ` and ${plural(files.length - 1, "other")}` : "";
  const text = el("span", { class: "what", title: files.join("\n") }, `${who} changing `, code(first), more);
  return el("div", { class: `clash ${look}` }, icon("warning"), text, button(`compare:${root}:${first}`, "act end", () => send({ do: "compare", root, chats, file: first }), "Compare"));
}

// The menu of a right-click. VS Code's own one looks like the Mac's, whatever the theme is.

export type Item = [label: string, run: () => void];

export function onRightClick(e: HTMLElement, ...items: (Item | false | undefined)[]): HTMLElement {
  e.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    event.stopPropagation();
    // The menu key of a keyboard has no place of its own.
    const { left, bottom } = e.getBoundingClientRect();
    const isMouse = event.clientX > 0 || event.clientY > 0;
    openMenu(isMouse ? event.clientX : left + 20, isMouse ? event.clientY : bottom, items.filter((i): i is Item => Boolean(i)));
  });
  return e;
}

export function openMenu(x: number, y: number, items: Item[]): void {
  closeMenu();
  if (!items.length) return;
  const before = document.activeElement?.getAttribute("data-id");
  const choose = (run: () => void) => () => {
    closeMenu();
    run();
  };
  const menu = el("div", { class: "menu", role: "menu", tabindex: "-1" }, ...items.map(([label, run]) => el("button", { role: "menuitem", tabindex: "-1", click: choose(run) }, label)));
  menu.addEventListener("keydown", (event) => {
    event.stopPropagation();
    const all = [...menu.querySelectorAll("button")];
    const at = all.indexOf(document.activeElement as HTMLButtonElement);
    const to = { ArrowDown: at + 1, ArrowUp: at < 0 ? -1 : at - 1, Home: 0, End: -1 }[event.key];
    if (event.key === "Escape") {
      closeMenu();
      if (before) focus(before);
    } else if (event.key === "Tab") closeMenu();
    else if (to !== undefined) all.at(to % all.length)!.focus();
    else return;
    event.preventDefault();
  });
  document.body.append(menu);
  const { offsetWidth, offsetHeight } = menu;
  menu.style.left = `${Math.max(4, Math.min(x, window.innerWidth - offsetWidth - 4))}px`;
  menu.style.top = `${Math.max(4, Math.min(y, window.innerHeight - offsetHeight - 4))}px`;
  menu.focus();
}

export function closeMenu(): void {
  document.querySelector(".menu")?.remove();
  setTimeout(() => state.draw());
}

export function focus(id: string): void {
  document.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
}

/** What a right-click on a chat offers. Without `isArchived`, the chat has no archive to go to. */
export function chatItems(chat: Chat, isArchived?: boolean): (Item | false)[] {
  const { root, name, state: how, canReview, canStop, isReviewPlanned, review, waitsFor } = chat;
  const isReady = ["finished", "failed"].includes(stateIn(chat));
  return [
    ["See changes", () => send({ do: "chatChanges", root, name })],
    canStop === true && ["Stop Claude", () => send({ do: "stop", root, name })],
    waitsFor !== undefined && ["Don't wait for what runs in the background", () => send({ do: "stopWaiting", root, name })],
    canReview === true && [review ? "Review it again" : "Have a fresh chat review it", () => send({ do: "review", root, name })],
    isReviewPlanned !== undefined && [isReviewPlanned ? "Don't review it after all" : "Review it when it's done", () => send({ do: "planReview", root, name, on: !isReviewPlanned })],
    isReady && ["Compare it with what I asked for", () => send({ do: "check", root, name })],
    isReady && ["Done", () => send({ do: "finish", root, name })],
    isArchived !== undefined && how !== "working" && how !== "needs" && [isArchived ? "Take out of the archive" : "Archive", () => send({ do: "archive", root, name, on: !isArchived })],
  ];
}

// Things to choose

export function choice(type: "radio" | "checkbox", id: string, isOn: boolean, text: string, run: (isOn: boolean) => void): HTMLElement {
  const input = el("input", { type, "data-id": id }) as HTMLInputElement;
  input.checked = isOn;
  input.addEventListener("change", () => run(input.checked));
  return el("label", { class: "what" }, input, ` ${text}`);
}

export function select(id: string, label: string, options: [string, string][], now: string, run: (value: string) => void): HTMLElement {
  const menu = el("select", { "data-id": id, "aria-label": label }) as HTMLSelectElement;
  for (const [value, text] of options) menu.append(new Option(text, value, value === now, value === now));
  menu.addEventListener("change", () => {
    menu.blur();
    run(menu.value);
  });
  menu.addEventListener("blur", () => setTimeout(() => state.draw()));
  return menu;
}
