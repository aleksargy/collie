// The second page: everything that is the person's turn, whatever project it is in. Each has letters that do the same as
// its buttons.

import type { Chat, Pane, PointLine } from "../pane.ts";
import { REASONS, summed, type Proof, type Reason } from "../proof.ts";
import { icon, ring } from "./icons.ts";
import { action, answersTo, button, chatItems, clashRow, code, diff, el, focus, folder, onRightClick, pips, plural, span, type Child } from "./parts.ts";
import { fold, isUnfolded, keep, send, state } from "./state.ts";

/** Quiet chats are for looking back, and nobody looks back further than this here. */
const MOST_QUIET = 20;

/** More of them than this are behind one more click. */
const MOST_POINTS = 4;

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
    ...part("Found, but never settled", [...pane.points.slice(0, MOST_POINTS).map(pointRow), ...rest(pane.points.slice(MOST_POINTS))], pane.points.length),
    ...(pane.left.length ? folder("left", "Left on purpose", String(pane.left.length), () => pane.left.map(leftRow), "label") : []),
    ...(quiet.length ? folder("quiet", "Quiet", String(quiet.length), () => quiet.slice(0, MOST_QUIET).map((c) => small(c)), "label") : []),
  ];
}

function part(name: string, rows: Child[], count?: number): Child[] {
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
  const { root, name, project, state: how, done, missing = 0, proofs = [], review, says } = chat;
  const what: Child[] = how === "failed" ? ["stopped with an error"] : done ? [diff(done), ` in ${plural(done.files, "file")}`] : ["is done"];
  const at = { root, name };
  const waits = review && !review.isHandedOver;
  const lines = summed(proofs);
  return card(
    chat,
    [el("b", {}, project), " ", ...what, says && ` · Claude says “${says}”`],
    lines.length > 0 && el("div", { class: "proofs" }, ...lines.flatMap((p, i) => proofLine(`${name}:${i}`, p))),
    state.kept.sendsBack === name ? whyRow(chat) : el(
      "div",
      { class: "actions" },
      missing > 0 && action(`item:missing:${name}`, "Send back what's missing", () => send({ do: "sendMissing", ...at }), "asks", "⏎"),
      waits && action(`item:fix:${name}`, "Fix the notes", () => send({ do: "handOver", ...at }), "asks", "F"),
      lines.some((p) => p.canRunTests) && action(`item:tests:${name}`, "Run the tests", () => send({ do: "runTests", ...at }), "asks", "T"),
      action(`item:accept:${name}`, "Accept", () => send({ do: "seen", ...at }), "", "A"),
      done && action(`item:comment:${name}`, "Comment", () => send({ do: "chatChanges", ...at }), "", "C"),
      action(`item:back:${name}`, "Send back", () => askWhy(name), "", "S"),
      action(`item:open:${name}`, "Open", () => send({ do: "open", ...at }), "", "O"),
    ),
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

/** Instead of its buttons: what the person says was wrong. */
function whyRow({ root, name }: Chat): HTMLElement {
  const back = (why?: Reason) => () => {
    keep({ sendsBack: undefined });
    send({ do: "sendBack", root, name, why });
  };
  const reasons = (Object.keys(REASONS) as Reason[]).map((why, i) => action(`item:why:${why}:${name}`, REASONS[why].label, back(why), "", String(i + 1)));
  const other = action(`item:why:${name}`, "Something else", back(), "", String(reasons.length + 1));
  return el("div", { class: "actions" }, el("p", { class: "ask" }, "What was wrong?"), ...reasons, other, action(`item:keep:${name}`, "Cancel", () => askWhy(undefined), "", "Esc"));
}

function askWhy(name: string | undefined): void {
  const was = name ?? state.kept.sendsBack;
  keep({ sendsBack: name });
  // The button that had the focus is gone.
  if (was) focus(`item:${was}`);
}

// What was found and never settled

const KINDS = { note: "comment", left: "quote", todo: "checklist", test: "circle-slash" } as const;

function pointRow(point: PointLine): HTMLElement {
  const { id, root, kind, text, source, place } = point;
  const about = button(`point:${id}`, "grow", () => send({ do: "showPoint", root, id }), span("text", text), span("source", source));
  about.title = [text, place, source].filter(Boolean).join("\n");
  const fix = action(`point:fix:${id}`, "Fix", () => send({ do: "settle", root, id }));
  fix.title = "The chat that it is from settles it, or a new one if that is long over.";
  return el("div", { class: "point" }, icon(KINDS[kind], kind === "note" || kind === "test" ? "warns" : ""), about, fix, action(`point:leave:${id}`, "Leave…", () => send({ do: "leave", root, id })));
}

const rest = (points: PointLine[]): Child[] => (points.length ? folder("points", `${points.length} more`, "", () => points.map(pointRow), "row fold more") : []);

function leftRow({ id, root, kind, text, source, place, why }: PointLine): HTMLElement {
  const about = button(`left:${id}`, "grow", () => send({ do: "showPoint", root, id }), span("text", text), span("source", why ? `“${why}”` : source));
  about.title = [text, place, source, why && `“${why}”`].filter(Boolean).join("\n");
  return el("div", { class: "point" }, icon(KINDS[kind]), about, action(`left:back:${id}`, "Take back", () => send({ do: "takeBack", root, id })));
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
    const sign = { Enter: "⏎", Escape: "Esc" }[event.key] ?? event.key.toUpperCase();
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
