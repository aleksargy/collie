// Runs inside the cockpit's tab. It draws what Collie sends, and sends back what was clicked.

import type { Card, Chat, Click, Cockpit, Column, Drawing, Notify } from "./cockpit.ts";
import { nextTheme, THEMES } from "./themes.ts";

declare function acquireVsCodeApi(): {
  postMessage(click: Click): void;
  getState(): { unfolded: string[] } | undefined;
  setState(state: { unfolded: string[] }): void;
};

const vscode = acquireVsCodeApi();
const send = (click: Click) => vscode.postMessage(click);
/** The projects whose quiet chats are unfolded. */
const unfolded = new Set(vscode.getState()?.unfolded ?? []);
let drawing: Drawing | undefined;
let drawn = "";

type Child = Node | string | false | undefined;

/** Text only ever goes in as text, never as HTML: titles and names come from chats and folders. */
function el(tag: string, props: Record<string, string | (() => void)> = {}, ...children: Child[]): HTMLElement {
  const e = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (typeof value === "function") e.addEventListener("click", value);
    else e.setAttribute(name, value);
  }
  e.append(...children.filter((c): c is Node | string => Boolean(c)));
  return e;
}

const MARKS = { needs: "◐", working: "●", finished: "✓", failed: "✗", quiet: "○" };
const NOTIFY: [Notify, string][] = [
  ["all", "always"],
  ["needsYou", "only when it needs me"],
  ["off", "never"],
];

function plural(n: number, what: string): string {
  return `${n} ${what}${n === 1 ? "" : "s"}`;
}

function draw(): void {
  if (!drawing) return;
  // Drawing again would close a menu that is open.
  if (document.activeElement instanceof HTMLSelectElement) return;
  const now = JSON.stringify([drawing, [...unfolded]]);
  if (now === drawn) return;
  drawn = now;
  const focused = document.activeElement?.getAttribute("data-id");
  const scrolled = document.querySelector("main")?.scrollTop ?? 0;
  const { cockpit, problem, theme } = drawing;
  document.body.dataset.theme = theme;
  document.body.replaceChildren(...(cockpit ? page(cockpit) : [el("main", {}, el("div", { class: "empty" }, problem ?? "Looking for agents…"))]));
  document.querySelector("main")!.scrollTop = scrolled;
  if (focused) document.querySelector<HTMLElement>(`[data-id="${CSS.escape(focused)}"]`)?.focus();
}

function page({ grouped, waiting, columns, counts }: Cockpit): Node[] {
  const head = el(
    "header",
    { class: "bar" },
    el("h1", {}, "🐕 collie"),
    el("span", {}, plural(counts.projects, "project")),
    el("span", {}, plural(counts.chats, "chat")),
    counts.working > 0 && el("span", {}, `${counts.working} working`),
    counts.finished > 0 && el("span", { class: "finished" }, `${counts.finished} finished`),
    waiting.length > 0 && el("span", { class: "needs" }, `${waiting.length} ${waiting.length === 1 ? "needs" : "need"} you`),
  );
  const cards = columns.flatMap((c) => c.cards);
  const body = grouped
    ? el("div", { class: "columns" }, ...columns.map(columnOf))
    : el("div", { class: "columns loose" }, ...cards.map(cardOf));
  const key = (letter: string, label: string, run: () => void) => el("button", { "data-id": `key:${letter}`, click: run }, el("b", {}, letter), label);
  const foot = el(
    "footer",
    { class: "bar" },
    ...(waiting.length ? [key("g", "Go to who waits", KEYS.g!)] : []),
    key("n", "New group", KEYS.n!),
    key("t", `Theme: ${THEMES[drawing!.theme]}`, KEYS.t!),
    key("s", "Settings", KEYS.s!),
    key("r", "Refresh", KEYS.r!),
  );
  return [head, el("main", {}, waiting.length > 0 && el("div", { class: "waiting" }, ...waiting.map(waitingRow)), cards.length ? body : nothing()), foot];
}

function nothing(): HTMLElement {
  return el(
    "div",
    { class: "empty" },
    el("p", {}, "No projects yet. Open one in VS Code or start Claude in it, and it shows up here."),
    el("button", { click: () => send({ do: "oneWindow" }) }, "Put my projects in one window"),
  );
}

function waitingRow(chat: Chat): HTMLElement {
  return el(
    "button",
    { "data-id": `waiting:${chat.key}`, click: () => send({ do: "open", key: chat.key }) },
    el("span", { "aria-hidden": "true" }, MARKS.needs),
    el("strong", {}, chat.title),
    el("span", {}, chat.project),
    el("span", {}, chat.text),
    el("span", { class: "go" }, "Go to chat ⏎"),
  );
}

function columnOf({ group, cards }: Column): HTMLElement {
  const hint = cards.length > 1 ? "share notes with each other" : group === undefined ? "" : "keeps its notes to itself";
  return el(
    "section",
    { class: "column" },
    el("header", context(group === undefined ? {} : { webviewSection: "group", group }), el("h2", {}, group ?? "No group"), el("span", {}, hint)),
    ...cards.map(cardOf),
  );
}

/** Tells VS Code what a right-click is on. The keys go to the command as they are. */
function context(what: Record<string, string>): Record<string, string> {
  return { "data-vscode-context": JSON.stringify({ ...what, preventDefaultContextMenuItems: true }) };
}

function cardOf(card: Card): HTMLElement {
  const { root } = card;
  const busiest = ["needs", "working"].find((s) => card.chats.some((c) => c.state === s)) ?? "";
  const isOpen = unfolded.has(root);
  const fold = () => {
    if (!unfolded.delete(root)) unfolded.add(root);
    vscode.setState({ unfolded: [...unfolded] });
    draw();
  };
  const act = (id: string, label: string, run: () => void) => el("button", { class: "act", "data-id": `${id}:${root}`, click: run }, label);
  const row = (mark: string, text: string, quiet: boolean, ...end: Child[]) =>
    el("div", { class: quiet ? "row quiet" : "row" }, el("span", { class: "mark", "aria-hidden": "true" }, mark), el("span", { class: "what" }, text), ...end);

  const from = card.from.length ? `, some from ${card.from.join(", ")}` : "";
  const notes = card.outOfDate ? `${plural(card.notes, "note")}, ${card.outOfDate} changed since you shared it` : `${plural(card.notes, "note")}${from}`;
  const notesAct = card.outOfDate
    ? act("notes", "Update", () => send({ do: "updateNotes", root }))
    : act("notes", "Open", () => send({ do: "notes", root }));
  const files = card.files === undefined ? "Looking for changed files…" : card.files ? `${plural(card.files, "file")} changed` : "No changed files";

  const select = el("select", { "data-id": `notify:${root}`, "aria-label": `Notifications from ${card.name}` }) as HTMLSelectElement;
  for (const [value, label] of NOTIFY) select.append(new Option(label, value, value === card.notify, value === card.notify));
  select.addEventListener("change", () => {
    send({ do: "notify", root, value: select.value as Notify });
    select.blur();
  });
  select.addEventListener("blur", () => setTimeout(draw));

  return el(
    "section",
    { class: `card ${busiest}`, ...context({ webviewSection: "project", root }) },
    el("h3", { title: root }, card.name),
    card.place !== "" && el("span", { class: "place", title: card.place }, card.place),
    ...card.chats.map(chatRow),
    card.quiet.length > 0 &&
      el(
        "button",
        { class: "row quiet", "data-id": `quiet:${root}`, "aria-expanded": String(isOpen), click: fold },
        el("span", { class: "mark", "aria-hidden": "true" }, isOpen ? "▾" : "▸"),
        el("span", { class: "what" }, plural(card.quiet.length, "quiet chat")),
      ),
    ...(isOpen ? card.quiet.map(chatRow) : []),
    !card.chats.length && !card.quiet.length && row("○", "No chats", true),
    el("div", { class: "rule" }),
    row("±", files, !card.files, Boolean(card.files) && act("changes", "Show all", () => send({ do: "changes", root }))),
    row("≡", card.notes ? notes : "No notes", !card.notes, card.notes > 0 && notesAct),
    el("div", { class: "rule" }),
    el("div", { class: "row" }, el("label", {}, "Notify me", select), act("start", "+ Start Claude", () => send({ do: "start", root }))),
  );
}

function chatRow(chat: Chat): HTMLElement {
  return el(
    "button",
    {
      class: `row ${chat.state}`,
      "data-id": `chat:${chat.key}`,
      title: chat.title,
      click: () => send({ do: "open", key: chat.key }),
      ...(chat.state === "needs" || chat.state === "working" ? {} : context({ collieChat: "resting", key: chat.key })),
    },
    el("span", { class: "mark", "aria-hidden": "true" }, MARKS[chat.state]),
    el("span", { class: "what" }, chat.title),
    el("span", { class: "end" }, chat.text),
  );
}

const KEYS: Record<string, () => void> = {
  g: () => {
    const first = drawing?.cockpit?.waiting[0];
    if (first) send({ do: "open", key: first.key });
  },
  n: () => send({ do: "newGroup" }),
  t: () => {
    if (!drawing) return;
    drawing = { ...drawing, theme: nextTheme(drawing.theme) };
    draw();
    send({ do: "theme", value: drawing.theme });
  },
  s: () => send({ do: "settings" }),
  r: () => send({ do: "refresh" }),
};

document.addEventListener("keydown", (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || e.target instanceof HTMLSelectElement) return;
  KEYS[e.key]?.();
});
window.addEventListener("message", (e: MessageEvent<Drawing>) => {
  drawing = e.data;
  draw();
});
send({ do: "ready" });
