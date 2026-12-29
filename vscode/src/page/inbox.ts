// The second page: everything that is the person's turn, whatever project it is in. A click on one opens its chat. Each has
// letters that do the same as its buttons.

import { stateIn, turnsOf } from "../inbox.ts";
import type { Chat, Pane, PointLine } from "../pane.ts";
import { summed, type Proof } from "../proof.ts";
import { icon } from "./icons.ts";
import { aboutChat, action, answersTo, button, chatItems, clashRow, code, diff, el, focus, folder, nextOf, onRightClick, pips, plural, sign, span, type Child } from "./parts.ts";
import { fold, isUnfolded, send, state } from "./state.ts";

/** More of them than this are behind one more click. */
const MOST_POINTS = 4;

export function inboxPage(pane: Pane): Child[] {
  const { waiting, ready, working } = turnsOf(pane);
  const clashes = pane.sections.flatMap((s) => s.projects).flatMap(({ root, clashes: all }) => all.map((c) => ({ root, ...c })));
  const isInClash = (c: Chat) => clashes.some((x) => x.root === c.root && x.chats.includes(c.name));
  const { news, last } = pane.months;
  return [
    news && button("news", "news", () => send({ do: "openMonth", month: last }), span("what", news), span("ago", "new")),
    !waiting.length && !ready.length && el("p", { class: "empty" }, "Nothing is waiting for you."),
    ...part("Waiting for your answer", waiting.map(waitingCard)),
    ...part("Ready to review", ready.map(readyCard)),
    ...part("Working", working.map((c) => small(c, isInClash(c))), working.length),
    ...clashes.map((c) => clashRow(c.root, c, "row")),
    ...part("Found, but never settled", [...pane.points.slice(0, MOST_POINTS).map(pointRow), ...rest(pane.points.slice(MOST_POINTS))], pane.points.length),
    ...(pane.left.length ? folder("left", "Left on purpose", String(pane.left.length), () => pane.left.map(leftRow), "label") : []),
  ];
}

function part(name: string, rows: Child[], count?: number): Child[] {
  return rows.length ? [el("h2", { class: "label" }, name, count !== undefined && span("count", String(count))), ...rows] : [];
}

function card(chat: Chat, end: Child, about: Child[], ...more: Child[]): HTMLElement {
  const { root, name, title, opened, ago } = chat;
  const top = el("div", { class: "top" }, el("span", { class: "title what", title }, title), span("ago", ago), end);
  // Someone who marks some of what the tests printed doesn't want to go anywhere.
  const open = ({ target }: MouseEvent) => (target as Element).closest("button, pre") || send({ do: "open", root, name });
  const e = el("section", { class: opened ? "item opened" : "item", tabindex: "0", "data-id": `item:${name}`, click: open }, sign(chat, 2), el("div", { class: "body" }, top, el("p", {}, ...about), ...more));
  return onRightClick(e, ...chatItems(chat));
}

function waitingCard(chat: Chat): HTMLElement {
  const { ask, project, doing } = chat;
  const what: Child[] = !ask ? [doing] : ask.kind === "question" ? [`asks “${ask.object}”`] : ask.kind === "plan" ? ["has a plan for you to read"] : [`wants to ${ask.verb.toLowerCase()} `, code(ask.object)];
  // One that was cut off has nothing to answer, but Collie can tell it to go on.
  const canAnswer = ask || (chat.isInterrupted && !chat.isOutOfReach);
  return card(chat, undefined, [...(ask ? nextOf(ask) : []), el("b", {}, project), " ", ...what], canAnswer && el("div", { class: "actions" }, ...answersTo(chat, "item", true)));
}

function readyCard(chat: Chat): HTMLElement {
  const { root, name, title, project, done, missing = 0, proofs = [], review, says, isOutOfReach } = chat;
  const what: Child[] = stateIn(chat) === "failed" ? ["stopped with an error"] : done ? [diff(done), ` in ${plural(done.files, "file")}`] : ["is done"];
  const at = { root, name };
  const waits = review && !review.isHandedOver;
  const lines = summed(proofs);
  const finish = button(`item:finish:${name}`, "finish", () => send({ do: "finish", ...at }), icon("check"));
  for (const [key, value] of Object.entries({ title: "Done (E)", "aria-label": `Done with ${title}`, "aria-keyshortcuts": "E" })) finish.setAttribute(key, value);
  const canTell = !isOutOfReach;
  const buttons = [
    canTell && missing > 0 && action(`item:missing:${name}`, "Send back what's missing", () => send({ do: "sendMissing", ...at }), "asks", "S"),
    canTell && waits && action(`item:fix:${name}`, "Fix the notes", () => send({ do: "handOver", ...at }), "asks", "F"),
    canTell && lines.some((p) => p.canRunTests) && action(`item:tests:${name}`, "Run the tests", () => send({ do: "runTests", ...at }), "asks", "T"),
    done && action(`item:changes:${name}`, "See changes", () => send({ do: "chatChanges", ...at }), "", "C"),
  ].filter(Boolean);
  return card(
    chat,
    finish,
    [el("b", {}, project), " ", ...what, says && ` · Claude says “${says}”`],
    lines.length > 0 && el("div", { class: "proofs" }, ...lines.flatMap((p, i) => proofLine(`${name}:${i}`, p))),
    buttons.length > 0 && el("div", { class: "actions" }, ...buttons),
  );
}

const SIGNS = { yes: ["check", "yes"], no: ["error", "no"], gap: ["warning", "warns"], open: ["info", "open"] } as const;

/** One line, and what is behind it when someone wants to know more. */
function proofLine(id: string, { sign, text, more }: Proof): Child[] {
  const [name, look] = SIGNS[sign];
  const line = [icon(name, look), span("grow", text)];
  if (!more) return [el("p", {}, ...line)];
  const isOpen = isUnfolded(`proof:${id}`);
  const row = button(`proof:${id}`, "", () => fold(`proof:${id}`), ...line, span("act", isOpen ? "Hide" : "Show"));
  row.setAttribute("aria-expanded", String(isOpen));
  return [row, isOpen && el("pre", {}, more)];
}

// What was found and never settled

const KINDS = { note: "comment", left: "quote", todo: "checklist", test: "circle-slash" } as const;

function pointRow(point: PointLine): HTMLElement {
  const { id, root, kind, text, source, place } = point;
  const about = button(`point:${id}`, "grow", () => send({ do: "showPoint", root, id }), span("text", text), span("source", source));
  about.title = [text, place, source].filter(Boolean).join("\n");
  const fix = action(`point:fix:${id}`, "Fix", () => send({ do: "settle", root, id }));
  fix.title = "The chat that it is from settles it, or a new one if Collie can't write to that.";
  return el("div", { class: "point" }, icon(KINDS[kind], kind === "note" || kind === "test" ? "warns" : ""), about, fix, action(`point:leave:${id}`, "Leave…", () => send({ do: "leave", root, id })));
}

const rest = (points: PointLine[]): Child[] => (points.length ? folder("points", `${points.length} more`, "", () => points.map(pointRow), "row fold more") : []);

function leftRow({ id, root, kind, text, source, place, why }: PointLine): HTMLElement {
  const about = button(`left:${id}`, "grow", () => send({ do: "showPoint", root, id }), span("text", text), span("source", why ? `“${why}”` : source));
  about.title = [text, place, source, why && `“${why}”`].filter(Boolean).join("\n");
  return el("div", { class: "point" }, icon(KINDS[kind]), about, action(`left:back:${id}`, "Take back", () => send({ do: "takeBack", root, id })));
}

function small(chat: Chat, isInClash = false): HTMLElement {
  const { root, name, title, state: how, project, step } = chat;
  const e = button(`small:${name}`, `row chat ${how}`, () => send({ do: "open", root, name }), sign(chat), span("what", title), span("project-name", project), pips(step), isInClash && icon("warning", "warns"));
  e.title = aboutChat(chat);
  return onRightClick(e, ...chatItems(chat));
}

const itemsHere = () => [...document.querySelectorAll<HTMLElement>(".item")];

/** Up and down go from one to the next, Enter and O do the same as a click, and the letters press its buttons. */
export function onInboxKey(event: KeyboardEvent): void {
  if (state.kept.page !== "Inbox" || event.metaKey || event.ctrlKey || event.altKey) return;
  const item = (event.target as Element).closest<HTMLElement>(".item");
  if (!item) return;
  const items = itemsHere();
  const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
  if (step) {
    const next = items[items.indexOf(item) + step];
    next?.focus();
    next?.scrollIntoView({ block: "nearest" });
  } else {
    // On a button, Enter is for that one.
    if (event.key === "Enter" && event.target !== item) return;
    const sign = event.key === "Enter" ? "⏎" : event.key.toUpperCase();
    const own = [...item.querySelectorAll("button")].find((b) => (b.getAttribute("aria-keyshortcuts") ?? b.querySelector("kbd")?.textContent) === sign);
    const pressed = own ?? (sign === "⏎" || sign === "O" ? item : undefined);
    if (!pressed || event.repeat) return;
    pressed.click();
  }
  event.preventDefault();
}

/** Which one the person is on, counted from 0. */
export const itemInUse = () => itemsHere().findIndex((i) => i.contains(document.activeElement));

/** This one, or the last one if there aren't that many. */
export function focusItem(at: number): void {
  const items = itemsHere();
  const id = items[Math.min(at, items.length - 1)]?.getAttribute("data-id");
  if (id) focus(id);
}

/** For whoever comes to the page, so that the keys work at once. */
export const focusFirst = () => focusItem(0);
