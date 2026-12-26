// The second page: everything that is the person's turn, whatever project it is in. Each has letters that do the same as
// its buttons.

import type { Chat, Pane } from "../pane.ts";
import { icon, ring } from "./icons.ts";
import { action, answersTo, button, chatItems, clashRow, code, diff, el, focus, folder, onRightClick, pips, plural, span, type Child } from "./parts.ts";
import { send, state } from "./state.ts";

/** Quiet chats are for looking back, and nobody looks back further than this here. */
const MOST_QUIET = 20;

/** Those of all projects on the person's list, whoever has waited longest first. Chats of other projects stay out. */
export function turnsOf({ sections }: Pane): { waiting: Chat[]; ready: Chat[]; working: Chat[]; quiet: Chat[] } {
  const projects = sections.flatMap((s) => s.projects);
  const all = projects.flatMap((p) => p.chats);
  const of = (...states: Chat["state"][]) => all.filter((c) => states.includes(c.state));
  return { waiting: of("needs"), ready: of("finished", "failed"), working: of("working"), quiet: projects.flatMap((p) => p.quiet) };
}

export function inboxPage(pane: Pane): Child[] {
  const { waiting, ready, working, quiet } = turnsOf(pane);
  const clashes = pane.sections.flatMap((s) => s.projects).flatMap(({ root, clashes: all }) => all.map((c) => ({ root, ...c })));
  const isInClash = (c: Chat) => clashes.some((x) => x.root === c.root && x.chats.includes(c.name));
  return [
    !waiting.length && !ready.length && el("p", { class: "empty" }, "Nothing is waiting for you."),
    ...part("Waiting for your answer", waiting.map(waitingCard)),
    ...part("Ready to review", ready.map(readyCard)),
    ...part("Working", working.map((c) => small(c, isInClash(c))), working.length),
    ...clashes.map((c) => clashRow(c.root, c, "row")),
    ...(quiet.length ? folder("quiet", "Quiet", String(quiet.length), () => quiet.slice(0, MOST_QUIET).map((c) => small(c)), "label") : []),
  ];
}

function part(name: string, rows: HTMLElement[], count?: number): Child[] {
  return rows.length ? [el("h2", { class: "label" }, name, count !== undefined && span("count", String(count))), ...rows] : [];
}

function card(chat: Chat, about: Child[], ...more: Child[]): HTMLElement {
  const { name, title, state: how, ago } = chat;
  const top = el("div", { class: "top" }, el("span", { class: "title what", title }, title), span("ago", ago));
  const e = el("section", { class: "item", tabindex: "0", "data-id": `item:${name}` }, ring(how), el("div", { class: "body" }, top, el("p", {}, ...about), ...more));
  return onRightClick(e, ...chatItems(chat));
}

function waitingCard(chat: Chat): HTMLElement {
  const { ask, name, root, project, doing } = chat;
  const what: Child[] = !ask ? [doing] : ask.kind === "question" ? [`asks “${ask.object}”`] : ask.kind === "plan" ? ["has a plan for you to read"] : [`wants to ${ask.verb.toLowerCase()} `, code(ask.object)];
  const answers = answersTo(chat, "item", true);
  const canOpen = ask && (ask.kind === "question" || (ask.kind === "permission" && ask.isWhole));
  const open = canOpen && action(`item:open:${name}`, "Open", () => send({ do: "open", root, name }), "", "O");
  return card(chat, [el("b", {}, project), " ", ...what], el("div", { class: "actions" }, ...answers, open));
}

function readyCard(chat: Chat): HTMLElement {
  const { root, name, project, state: how, done, review } = chat;
  const what: Child[] = how === "failed" ? ["stopped with an error"] : done ? [diff(done), ` in ${plural(done.files, "file")}`] : ["is done"];
  const at = { root, name };
  const waits = review && !review.isHandedOver;
  const notes = review && (review.notes ? `Reviewed by a fresh chat, ${plural(review.notes, "note")}${waits ? "" : " fixed"}` : "Reviewed by a fresh chat, no notes");
  return card(
    chat,
    [el("b", {}, project), " ", ...what],
    notes && el("p", { class: "review" }, icon("check-all"), notes),
    el(
      "div",
      { class: "actions" },
      waits && action(`item:fix:${name}`, "Fix the notes", () => send({ do: "handOver", ...at }), "asks", "F"),
      action(`item:accept:${name}`, "Accept", () => send({ do: "seen", ...at }), "", "A"),
      done && action(`item:comment:${name}`, "Comment", () => send({ do: "chatChanges", ...at }), "", "C"),
      action(`item:back:${name}`, "Send back", () => send({ do: "sendBack", ...at }), "", "S"),
      action(`item:open:${name}`, "Open", () => send({ do: "open", ...at }), "", "O"),
    ),
  );
}

function small(chat: Chat, isInClash = false): HTMLElement {
  const { root, name, title, state: how, project, step, doing } = chat;
  const e = button(`small:${name}`, `row chat ${how}`, () => send({ do: "open", root, name }), ring(how), span("what", title), span("project-name", project), pips(step), isInClash && icon("warning", "warns"));
  e.title = [title, doing].filter(Boolean).join("\n");
  return onRightClick(e, ...chatItems(chat));
}

/** Up and down go from one to the next, and the letters press its buttons. */
export function onInboxKey(event: KeyboardEvent): void {
  if (state.kept.page !== "Inbox" || event.metaKey || event.ctrlKey || event.altKey) return;
  const item = (event.target as Element).closest<HTMLElement>(".item");
  if (!item) return;
  const items = [...document.querySelectorAll<HTMLElement>(".item")];
  const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
  if (step) {
    const next = items[items.indexOf(item) + step];
    next?.focus();
    next?.scrollIntoView({ block: "nearest" });
  } else {
    // On a button, Enter is for that one.
    if (event.key === "Enter" && event.target !== item) return;
    const sign = event.key === "Enter" ? "⏎" : event.key.toUpperCase();
    const pressed = [...item.querySelectorAll("button")].find((b) => b.querySelector("kbd")?.textContent === sign);
    if (!pressed || event.repeat) return;
    pressed.click();
  }
  event.preventDefault();
}

/** For whoever comes to the page, so that the keys work at once. */
export function focusFirst(): void {
  const id = document.querySelector(".item")?.getAttribute("data-id");
  if (id) focus(id);
}
