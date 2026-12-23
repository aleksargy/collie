// Runs inside Collie's pane. It draws what Collie sends, and sends back what was clicked.

import type { Chat, Click, Drawing, NoteLine, Notify, PageName, Pane, Project, Section } from "./pane.ts";
import { zoomOf, type Widths } from "./sizes.ts";
import { THEMES, type Theme } from "./themes.ts";

interface Kept {
  page: PageName;
  unfolded: string[];
  /** The project whose notes are shown. */
  notesOf?: string;
}

declare function acquireVsCodeApi(): {
  postMessage(click: Click): void;
  getState(): Kept | undefined;
  setState(state: Kept): void;
};

const vscode = acquireVsCodeApi();
const send = (click: Click) => vscode.postMessage(click);
let kept: Kept = { page: "Projects", unfolded: [], ...vscode.getState() };
let drawing: Drawing | undefined;
let drawn = "";
/** True from when a mouse button goes down until the click has come. */
let isPressed = false;

function keep(change: Partial<Kept>): void {
  kept = { ...kept, ...change };
  vscode.setState(kept);
  draw();
}

type Child = Node | string | false | undefined;

/** Text only ever goes in as text, never as HTML: titles and names come from chats and folders. */
function el(tag: string, props: Record<string, string | (() => void)> = {}, ...children: Child[]): HTMLElement {
  const e = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    // The second click of a double click can land on something else, because the first one moved the list.
    if (typeof value === "function") e.addEventListener("click", ({ detail }) => detail > 1 || value());
    else e.setAttribute(name, value);
  }
  e.append(...children.filter((c): c is Node | string => Boolean(c)));
  return e;
}

const button = (id: string, look: string, run: () => void, ...children: Child[]) => el("button", { class: look, "data-id": id, click: run }, ...children);
const mark = (sign: string) => el("span", { class: "mark", "aria-hidden": "true" }, sign);
const plural = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;

const MARKS = { needs: "◐", working: "●", finished: "✓", failed: "✗", quiet: "○" };
/** So many quiet chats of a project are in sight. More would push the other projects out of it. */
const FEW = 5;
const NOTIFY: [Notify, string][] = [
  ["all", "always"],
  ["needsYou", "when it needs me"],
  ["off", "never"],
];

function draw(): void {
  if (!drawing) return;
  // Drawing again would close a menu that is open, and take away what is just being clicked.
  if (isPressed || document.activeElement instanceof HTMLSelectElement || document.querySelector(".menu")) return;
  const now = JSON.stringify([drawing, kept]);
  if (now === drawn) return;
  drawn = now;
  const focused = document.activeElement?.getAttribute("data-id");
  const main = document.querySelector("main");
  const scrolled = main?.dataset.page === kept.page ? main.scrollTop : 0;
  const { pane, theme } = drawing;
  document.body.dataset.theme = theme;
  const page = el("main", { "data-page": kept.page }, ...PAGES[kept.page](pane));
  document.body.replaceChildren(tabs(pane), page);
  page.scrollTop = scrolled;
  if (focused) focus(focused);
}

function focus(id: string): void {
  document.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
}

const tabs = ({ waiting }: Pane) => el("nav", {}, tab("Projects", kept.page !== "Projects" && waiting.length > 0 && el("span", { class: "needs" }, ` ${MARKS.needs}`)), tab("Notes"), tab("Settings"));

function tab(page: PageName, sign?: Child): HTMLElement {
  const e = button(`page:${page}`, "", () => keep({ page }), page, sign);
  if (page === kept.page) e.setAttribute("aria-current", "page");
  return e;
}

const PAGES: Record<PageName, (pane: Pane) => Child[]> = { Projects: projectsPage, Notes: notesPage, Settings: settingsPage };

// The menu of a right-click. VS Code's own one looks like the Mac's, whatever Collie's colours are.

type Item = [label: string, run: () => void];

function onRightClick(e: HTMLElement, ...items: (Item | false)[]): HTMLElement {
  e.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    event.stopPropagation();
    // The menu key of a keyboard has no place of its own.
    const { left, bottom } = e.getBoundingClientRect();
    const isMouse = event.clientX > 0 || event.clientY > 0;
    openMenu(isMouse ? event.clientX : left + 20, isMouse ? event.clientY : bottom, items.filter((i) => i !== false));
  });
  return e;
}

function openMenu(x: number, y: number, items: Item[]): void {
  closeMenu();
  if (!items.length) return;
  const before = document.activeElement?.getAttribute("data-id");
  const choose = (run: () => void) => () => {
    closeMenu();
    run();
  };
  const menu = el("div", { class: "menu", role: "menu", tabindex: "-1" }, ...items.map(([label, run]) => el("button", { role: "menuitem", tabindex: "-1", click: choose(run) }, label)));
  menu.addEventListener("keydown", (event) => {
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

function closeMenu(): void {
  document.querySelector(".menu")?.remove();
  setTimeout(draw);
}

// Letting go of a menu's own list doesn't count as letting go here.
document.addEventListener("pointerdown", (e) => (isPressed = !(e.target instanceof HTMLSelectElement)), true);
document.addEventListener("pointerup", () => setTimeout(letGo), true);
document.addEventListener("pointercancel", letGo, true);
document.addEventListener("contextmenu", (e) => e.preventDefault());
document.addEventListener("pointerdown", (e) => (e.target as Element).closest(".menu") || closeMenu(), true);
document.addEventListener("scroll", closeMenu, true);
window.addEventListener("blur", letGo);
window.addEventListener("blur", closeMenu);

function letGo(): void {
  isPressed = false;
  draw();
}

// Projects

function projectsPage(pane: Pane): Child[] {
  const { sections, waiting } = pane;
  const isGrouped = sections.some((s) => s.group !== undefined);
  return [
    drawing!.problem && el("p", { class: "card" }, drawing!.problem),
    pane.isRestricted ? trustCard() : pane.panes === "untouched" ? setUpCard() : pane.panes === "old" && moveCard(),
    ...waiting.map(waitingRow),
    ...sections.flatMap((s) => [isGrouped && heading(s), ...s.projects.map(projectRow)]),
    !sections.length && pane.panes !== "untouched" && el("p", { class: "empty" }, "No projects yet. Choose the ones you work on."),
    button("pick", "act", () => send({ do: "pickProjects" }), "+ Choose projects…"),
    ...elsewhere(pane.elsewhere),
  ];
}

/** Chats that have something to say, in projects that aren't on the list. */
function elsewhere(chats: Chat[]): Child[] {
  const roots = [...new Set(chats.map((c) => c.root))];
  if (!roots.length) return [];
  return [
    el("h2", {}, "Not on your list"),
    ...roots.map((root) => {
      const own = chats.filter((c) => c.root === root);
      const add = button(`add:${root}`, "act end", () => send({ do: "add", root }), "+ Add");
      return el("section", { class: "project" }, el("div", { class: "row", title: root }, el("span", { class: "what" }, el("b", {}, own[0]!.project)), add), ...own.map((c) => chatRow(c)));
    }),
  ];
}

function setUpCard(): HTMLElement {
  return el(
    "section",
    { class: "card" },
    el("p", {}, "Work on all your projects in one window. Click a project here, and the window shows its chat, its files and its terminal. Chats in the other projects go on."),
    button("setUp", "main", () => send({ do: "setUp" }), "Set up the window"),
  );
}

/** After an update from a Collie that put the panes somewhere else. */
function moveCard(): HTMLElement {
  return el(
    "section",
    { class: "card" },
    el("p", {}, "New: the terminal is a long bar at the bottom, with the chat and your files above it. Chats at work in this window stop when the panes move."),
    button("setUp", "main", () => send({ do: "setUp" }), "Move the panes"),
  );
}

function trustCard(): HTMLElement {
  return el(
    "section",
    { class: "card" },
    el("p", {}, "VS Code turns chats and terminals off until you say that you trust the files in this window."),
    button("trust", "main", () => send({ do: "trust" }), "Trust the files…"),
  );
}

function heading({ group }: Section): HTMLElement {
  const h2 = el("h2", {}, group ?? "No group");
  return group === undefined ? h2 : onRightClick(h2, ...groupItems(group));
}

const groupItems = (group: string): Item[] => [
  ["Choose its projects…", () => send({ do: "chooseProjects", group })],
  ["Rename the group…", () => send({ do: "renameGroup", group })],
  ["Remove the group", () => send({ do: "removeGroup", group })],
];

const projectItems = (root: string): Item[] => [
  ["New chat", () => send({ do: "newChat", root })],
  ["Open in a window of its own", () => send({ do: "openAlone", root })],
  ["Move to group…", () => send({ do: "moveToGroup", root })],
  ["Take off the list", () => send({ do: "takeOff", root })],
];

function waitingRow(chat: Chat): HTMLElement {
  return button(
    `waiting:${chat.name}`,
    "waiting",
    () => send({ do: "open", root: chat.root, name: chat.name }),
    el("strong", {}, `${MARKS.needs} ${chat.project} needs you`),
    el("span", {}, `${chat.title} · ${chat.text}`),
  );
}

function projectRow(p: Project): HTMLElement {
  const { root, here } = p;
  const isOpen = here || kept.unfolded.includes(root);
  const isContainer = p.place === "dev container";
  const name = el("span", { class: "what" }, el("b", {}, p.name), isContainer && el("span", { class: "quiet" }, " dev container"));
  const row = here
    ? el("div", { class: "row", title: root }, name, !isContainer && el("span", { class: "end" }, p.place))
    : el(
        "div",
        { class: "row" },
        p.chats.length + p.quiet.length + p.archive.length
          ? el("button", { class: "mark", "data-id": `fold:${root}`, "aria-expanded": String(isOpen), "aria-label": `Chats in ${p.name}`, click: () => fold(root) }, isOpen ? "▾" : "▸")
          : mark(""),
        el("button", { class: "go", title: root, "data-id": `go:${root}`, click: () => send({ do: "go", root }) }, name, summary(p)),
      );
  return el(
    "section",
    { class: here ? "project here" : "project" },
    onRightClick(row, ...projectItems(root)),
    ...(isOpen ? chatsOf(p) : []),
    here && el("div", { class: "row" }, button("newChat", "act end", () => send({ do: "newChat", root }), "+ New chat")),
  );
}

function chatsOf({ root, chats, quiet, archive }: Project): Child[] {
  const rows = (some: Chat[], isArchived = false) => some.map((c) => chatRow(c, isArchived));
  // A line that says "1 more" would take as much room as the chat.
  const few = quiet.length > FEW + 1 ? FEW : quiet.length;
  return [
    ...rows([...chats, ...quiet.slice(0, few)]),
    ...folder(`more:${root}`, `${quiet.length - few} more`, "", rows(quiet.slice(few))),
    ...folder(`archive:${root}`, "Archive", String(archive.length), rows(archive, true)),
  ];
}

/** Nothing if there is nothing in it. */
function folder(id: string, name: string, end: string, inside: HTMLElement[]): HTMLElement[] {
  if (!inside.length) return [];
  const isOpen = kept.unfolded.includes(id);
  const row = button(id, "row quiet", () => fold(id), mark(isOpen ? "▾" : "▸"), el("span", { class: "what" }, name), end !== "" && el("span", { class: "end" }, end));
  row.setAttribute("aria-expanded", String(isOpen));
  return [row, ...(isOpen ? inside : [])];
}

/** The one thing to know about a project you are not in. */
function summary({ chats, place }: Project): Child {
  const count = (state: Chat["state"]) => chats.filter((c) => c.state === state).length;
  const state = (["needs", "failed", "finished", "working"] as const).find(count);
  if (!state) return place !== "dev container" && el("span", { class: "end quiet" }, place);
  const text = state === "needs" ? "needs you" : `${count(state)} ${state}`;
  return el("span", { class: `end ${state}` }, `${MARKS[state]} ${text}`);
}

/** Without `isArchived`, the chat has no archive to go to. */
function chatRow({ root, name, title, state, text }: Chat, isArchived?: boolean): HTMLElement {
  const row = button(`chat:${name}`, `row chat ${state}`, () => send({ do: "open", root, name }), mark(MARKS[state]), el("span", { class: "what" }, title), el("span", { class: "end" }, text));
  row.title = title;
  return onRightClick(
    row,
    ["Show what it changed", () => send({ do: "chatChanges", root, name })],
    !isArchived && (state === "finished" || state === "failed") && ["Mark as seen", () => send({ do: "seen", root, name })],
    isArchived !== undefined && state !== "working" && state !== "needs" && [isArchived ? "Take out of the archive" : "Archive", () => send({ do: "archive", root, name, on: !isArchived })],
  );
}

function fold(id: string): void {
  const others = kept.unfolded.filter((u) => u !== id);
  keep({ unfolded: others.length < kept.unfolded.length ? others : [...others, id] });
}

// Notes

function notesPage({ sections }: Pane): Child[] {
  const projects = sections.flatMap((s) => s.projects);
  const p = projects.find((x) => x.root === kept.notesOf) ?? projects.find((x) => x.here) ?? projects[0];
  if (!p) return [el("p", { class: "empty" }, "Choose your projects first, on the first page.")];
  const select = menu("notesOf", "Project", projects.map((x) => [x.root, `${x.name} (${x.notes.length})`]), p.root, (root) => keep({ notesOf: root }));
  const outOfDate = p.notes.filter((n) => n.outOfDate).length;
  return [
    el("p", { class: "hint" }, "While Claude works, it writes down what it will need again. Every new chat in that project knows it. Tick another project under a note, and new chats there know it too."),
    select,
    outOfDate > 0 &&
      el("p", { class: "card" }, `${plural(outOfDate, "note")} changed since you shared ${outOfDate === 1 ? "it" : "them"}. `, button("updateNotes", "act", () => send({ do: "updateNotes", root: p.root }), "Update the copies")),
    ...p.notes.map((n) => noteRow(p, n)),
    p.notesWith !== undefined && el("p", { class: "hint" }, `${p.name} has no git of its own, but is inside ${p.notesWith}, which has. So Claude keeps what it writes down here with the notes of ${p.notesWith}.`),
    !p.notes.length && p.notesWith === undefined && el("p", { class: "empty" }, `Claude hasn't written anything down in ${p.name} yet.`),
    p.notes.length > 0 && !p.notes.some((n) => n.to.length) && el("p", { class: "hint" }, "There is no other project to share these with. Notes stay inside a group."),
  ];
}

function noteRow({ root, name }: Project, note: NoteLine): HTMLElement {
  const { id } = note;
  const chip = ({ root: to, name: label, on }: NoteLine["to"][number]) =>
    el(
      "button",
      { class: "chip", role: "checkbox", "aria-checked": String(on), "data-id": `share:${id}:${to}`, click: () => send({ do: "shareNote", root, id, to, on: !on }) },
      on ? `✓ ${label}` : label,
    );
  const row = el(
    "section",
    { class: "note" },
    button(`note:${id}`, "title", () => send({ do: "openNote", root, id }), note.title, note.outOfDate && el("span", { class: "needs" }, " changed")),
    note.from !== undefined && el("div", { class: "chips" }, el("span", { class: "quiet" }, `from ${note.from}`), button(`stop:${id}`, "chip", () => send({ do: "stopCopy", root, id }), `stop using it in ${name}`)),
    note.to.length > 0 && el("div", { class: "chips" }, el("span", { class: "quiet" }, "share with"), ...note.to.map(chip)),
  );
  return note.from === undefined ? onRightClick(row, ["Delete the note…", () => send({ do: "deleteNote", root, id })]) : row;
}

// Settings

function settingsPage(pane: Pane): Child[] {
  const projects = pane.sections.flatMap((s) => s.projects);
  const groups = pane.sections.filter((s) => s.group !== undefined);
  const look = (Object.keys(THEMES) as Theme[]).map((t) =>
    el(
      "button",
      { class: "look", "data-theme": t, role: "radio", "aria-checked": String(t === drawing!.theme), "data-id": `theme:${t}`, click: () => send({ do: "theme", value: t }) },
      el("i", { "aria-hidden": "true" }),
      THEMES[t],
    ),
  );
  return [
    el("h2", {}, "Look"),
    el("div", { class: "looks", role: "radiogroup", "aria-label": "Look" }, ...look),
    el("h2", {}, "Tell me when a chat is done or needs me"),
    ...projects.map((p) =>
      el("div", { class: "row" }, el("span", { class: "what" }, p.name), menu(`notify:${p.root}`, `Notifications from ${p.name}`, NOTIFY, p.notify, (value) => send({ do: "notify", root: p.root, value: value as Notify }))),
    ),
    pane.isMac && el("div", { class: "row" }, choice("checkbox", "system", pane.systemNotifications, "Also on the Mac, while I'm in another app", (on) => send({ do: "systemNotifications", value: on })), pane.systemNotifications && button("test", "act end", () => send({ do: "testNotification" }), "Test")),
    el("h2", {}, "Archive"),
    el("div", { class: "row" }, el("span", { class: "what" }, "Archive a chat after"), menu("archiveAfter", "Archive a chat after", days(pane.archiveAfter), String(pane.archiveAfter), (value) => send({ do: "archiveAfter", days: Number(value) }))),
    el("p", { class: "hint" }, "Days without a word in it. Archived chats stay under their project, and nothing is deleted. Write in one, and it is back on the list."),
    el("h2", {}, "Groups"),
    el("p", { class: "hint" }, "Projects that belong together. Notes can be shared inside a group, but not into or out of it."),
    ...groups.map(({ group, projects: inside }) => {
      const edit = button(`group:${group}`, "act end", () => openMenu(edit.getBoundingClientRect().left, edit.getBoundingClientRect().bottom, groupItems(group!)), "Edit");
      return onRightClick(el("div", { class: "row" }, el("span", { class: "what" }, el("b", {}, group!), ` ${inside.map((p) => p.name).join(", ")}`), edit), ...groupItems(group!));
    }),
    button("newGroup", "act", () => send({ do: "newGroup" }), "+ New group"),
    el("h2", {}, "Window"),
    el("div", { class: "row" }, choice("checkbox", "calm", pane.isCalm, "Hide VS Code's bars", (on) => send({ do: "calm", value: on }))),
    button("pick", "act", () => send({ do: "pickProjects" }), "Choose projects…"),
    button("setUp", "act", () => send({ do: "setUp" }), pane.panes === "untouched" ? "Set up the window" : "Put the panes in place again"),
    button("allSettings", "act", () => send({ do: "allSettings" }), "More settings"),
    button("startOver", "act", () => send({ do: "startOver" }), "Start over…"),
  ];
}

/** Someone may have typed another number into VS Code's settings. */
const days = (now: number): [string, string][] => [...new Set([7, 14, 30, ...(now ? [now] : [])])].sort((a, b) => a - b).map((n): [string, string] => [String(n), plural(n, "day")]).concat([["0", "never"]]);

function choice(type: "radio" | "checkbox", id: string, isOn: boolean, text: string, run: (isOn: boolean) => void): HTMLElement {
  const input = el("input", { type, "data-id": id }) as HTMLInputElement;
  input.checked = isOn;
  input.addEventListener("change", () => run(input.checked));
  return el("label", { class: "what" }, input, ` ${text}`);
}

function menu(id: string, label: string, options: [string, string][], now: string, run: (value: string) => void): HTMLElement {
  const select = el("select", { "data-id": id, "aria-label": label }) as HTMLSelectElement;
  for (const [value, text] of options) select.append(new Option(text, value, value === now, value === now));
  select.addEventListener("change", () => {
    select.blur();
    run(select.value);
  });
  select.addEventListener("blur", () => setTimeout(draw));
  return select;
}

window.addEventListener("message", (e: MessageEvent<Drawing>) => {
  drawing = e.data;
  draw();
  measure(); // the window can get wider or narrower without this page
});
let measured: Widths | undefined;

/** VS Code tells extensions nothing about sizes. This page is as wide as the left side. */
function measure(): void {
  // Only the outer width doesn't grow and shrink with the zoom.
  const now = { window: Math.round(window.outerWidth / zoomOf(window.devicePixelRatio)), left: window.innerWidth };
  if (JSON.stringify(now) === JSON.stringify(measured)) return;
  measured = now;
  send({ do: "size", ...now });
}
window.addEventListener("resize", measure);
measure();
send({ do: "ready" });
