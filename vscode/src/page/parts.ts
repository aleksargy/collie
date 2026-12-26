// What the pages of Collie's pane are made of.

import { short } from "../count.ts";
import type { Chat, Clash } from "../pane.ts";
import type { Done } from "../work.ts";
import { icon } from "./icons.ts";
import { fold, isUnfolded, send, state } from "./state.ts";

export type Child = Node | string | false | undefined;

/** Text only ever goes in as text, never as HTML: titles and names come from chats and folders. */
export function el(tag: string, props: Record<string, string | (() => void)> = {}, ...children: Child[]): HTMLElement {
  const e = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    // The second click of a double click can land on something else, because the first one moved the list.
    if (typeof value === "function") e.addEventListener("click", ({ detail }) => detail > 1 || value());
    else e.setAttribute(name, value);
  }
  e.append(...children.filter((c): c is Node | string => Boolean(c)));
  return e;
}

export const button = (id: string, look: string, run: () => void, ...children: Child[]) => el("button", { class: look, "data-id": id, click: run }, ...children);
export const span = (look: string, ...children: Child[]) => el("span", { class: look }, ...children);
export const code = (text: string) => el("code", {}, text);
export const plural = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;
export const diff = ({ added, removed }: Pick<Done, "added" | "removed">) => span("diff", el("b", { class: "added" }, `+${added}`), " ", el("b", { class: "removed" }, `−${removed}`));
export const tokens = (n: number) => span("tokens", short(n));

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
  if (ask.kind === "question") return [`“${ask.object}”`];
  if (ask.kind === "plan") return ["Has a plan for you to read"];
  return [`${ask.verb} `, code(ask.object), "?"];
}

/** The buttons for that. Without the whole of it in sight, nobody should say yes. `key` tells which letters do the same, if any do. */
export function answersTo({ ask, name, root }: Chat, id: string, hasKeys = false): HTMLElement[] {
  const key = (k: string) => (hasKeys ? k : "");
  const open = (label: string) => action(`${id}:open:${name}`, label, () => send({ do: "open", root, name }), "asks", key("⏎"));
  if (!ask) return [open("Open")];
  if (ask.kind === "question") return [action(`${id}:answer:${name}`, "Answer", () => send({ do: "choose", root, name }), "asks", key("⏎"))];
  if (ask.kind === "plan") return [open("Read it"), action(`${id}:challenge:${name}`, "Challenge it", () => send({ do: "challengePlan", root, name }), "", key("C"))];
  if (!ask.isWhole) return [open("Look at it")];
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
export function chatItems({ root, name, state: how, canReview, canStop, isReviewPlanned, review, specs, ask }: Chat, isArchived?: boolean): (Item | false)[] {
  const isDone = how === "finished" || how === "failed";
  return [
    ["Show what it changed", () => send({ do: "chatChanges", root, name })],
    ask?.kind === "plan" && ["Challenge its plan", () => send({ do: "challengePlan", root, name })],
    specs !== undefined && specs > 0 && [specs === 1 ? "Challenge its spec" : "Challenge one of its specs…", () => send({ do: "challenge", root, name })],
    canStop === true && ["Stop Claude", () => send({ do: "stop", root, name })],
    canReview === true && [review ? "Review it again" : "Have a fresh chat review it", () => send({ do: "review", root, name })],
    isReviewPlanned !== undefined && [isReviewPlanned ? "Don't review it after all" : "Review it when it's done", () => send({ do: "planReview", root, name, on: !isReviewPlanned })],
    isDone && ["Send it back…", () => send({ do: "sendBack", root, name })],
    isDone && ["Mark as seen", () => send({ do: "seen", root, name })],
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
