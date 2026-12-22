// Runs inside Collie's pane. It draws what Collie sends, and sends back what was clicked.

import type { Chat, Click, Drawing, NoteLine, Notify, PageName, Pane, Project, Section } from "./pane.ts";
import type { Layout } from "./layout.ts";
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
/** The page that VS Code's heading of the pane has the name of. */
let named: PageName = "Projects";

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
    if (typeof value === "function") e.addEventListener("click", value);
    else e.setAttribute(name, value);
  }
  e.append(...children.filter((c): c is Node | string => Boolean(c)));
  return e;
}

const button = (id: string, look: string, run: () => void, ...children: Child[]) => el("button", { class: look, "data-id": id, click: run }, ...children);
const mark = (sign: string) => el("span", { class: "mark", "aria-hidden": "true" }, sign);
const plural = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;

const MARKS = { needs: "◐", working: "●", finished: "✓", failed: "✗", quiet: "○" };
const NOTIFY: [Notify, string][] = [
  ["all", "always"],
  ["needsYou", "when it needs me"],
  ["off", "never"],
];

const LAYOUTS: [Layout, string][] = [
  ["middle", "Chat in the middle"],
  ["side", "Chat on the right"],
];

function draw(): void {
  if (!drawing) return;
  // Drawing again would close a menu that is open.
  if (document.activeElement instanceof HTMLSelectElement) return;
  const now = JSON.stringify([drawing, kept]);
  if (now === drawn) return;
  drawn = now;
  const focused = document.activeElement?.getAttribute("data-id");
  const main = document.querySelector("main");
  const scrolled = main?.dataset.page === kept.page ? main.scrollTop : 0;
  const { pane, problem, theme } = drawing;
  document.body.dataset.theme = theme;
  if (pane) {
    const page = el("main", { "data-page": kept.page }, ...PAGES[kept.page](pane));
    document.body.replaceChildren(...(kept.page === "Projects" ? [page, more(pane)] : [back(pane), page]));
    if (kept.page !== named) send({ do: "page", name: (named = kept.page) });
  }
  else document.body.replaceChildren(el("main", {}, el("p", { class: "empty" }, problem ?? "Looking for chats…")));
  document.querySelector("main")!.scrollTop = scrolled;
  if (focused) document.querySelector<HTMLElement>(`[data-id="${CSS.escape(focused)}"]`)?.focus();
}

const goTo = (page: PageName, ...text: Child[]) => button(`page:${page}`, "", () => keep({ page }), ...text);

/** The other pages. They are at the bottom, because you rarely need them. */
const more = ({ isBare }: Pane) =>
  el(
    "nav",
    {},
    goTo("Notes", "Notes"),
    goTo("Settings", "Settings"),
    isBare && button("sourceControl", "", () => send({ do: "sourceControl" }), "Source Control"),
  );

const back = ({ waiting }: Pane) => el("nav", {}, goTo("Projects", "‹ Projects", waiting.length > 0 && el("span", { class: "needs" }, ` ${MARKS.needs}`)));

const PAGES: Record<PageName, (pane: Pane) => Child[]> = { Projects: projectsPage, Notes: notesPage, Settings: settingsPage };

/** Tells VS Code what a right-click is on. The keys go to the command as they are. */
function context(what: Record<string, string | boolean>): Record<string, string> {
  return { "data-vscode-context": JSON.stringify({ ...what, preventDefaultContextMenuItems: true }) };
}

// Projects

function projectsPage(pane: Pane): Child[] {
  const { sections, waiting } = pane;
  const isGrouped = sections.some((s) => s.group !== undefined);
  return [
    pane.isRestricted ? trustCard() : pane.layout === undefined ? setUpCard() : pane.layout !== pane.wantedLayout && moveCard(),
    ...waiting.map(waitingRow),
    ...sections.flatMap((s) => [isGrouped && heading(s), ...s.projects.map(projectRow)]),
    !sections.length && pane.layout !== undefined && el("p", { class: "empty" }, "No projects yet. Choose the ones you work on."),
    button("pick", "act", () => send({ do: "pickProjects" }), "+ Choose projects…"),
    pane.elsewhere > 0 && button("elsewhere", "act", () => send({ do: "pickProjects" }), `${plural(pane.elsewhere, "chat")} in projects not on this list…`),
    pane.hidden > 0 && button("hidden", "act", () => send({ do: "showHidden" }), `${plural(pane.hidden, "hidden chat")}…`),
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

/** After an update from a Collie that knew only one layout. */
function moveCard(): HTMLElement {
  return el(
    "section",
    { class: "card" },
    el("p", {}, "The chat can have the middle of the window now. A file opens beside it, and when you close the last one, the chat gets the room back. Moving the chat stops what is at work in this window."),
    button("setUp", "main", () => send({ do: "setUp" }), "Put the chat in the middle"),
    button("keep", "act", () => send({ do: "layout", value: "side" }), "Leave it on the right"),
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
  return el("h2", context(group === undefined ? {} : { webviewSection: "group", group }), group ?? "No group");
}

function waitingRow(chat: Chat): HTMLElement {
  return button(
    `waiting:${chat.key}`,
    "waiting",
    () => send({ do: "open", key: chat.key }),
    el("strong", {}, `${MARKS.needs} ${chat.project} needs you`),
    el("span", {}, `${chat.title} · ${chat.text}`),
  );
}

function projectRow(p: Project): HTMLElement {
  const { root } = p;
  const chats = [...p.chats, ...p.quiet];
  const isOpen = p.here || kept.unfolded.includes(root);
  const about = context({ webviewSection: "project", root });
  const isContainer = p.place === "dev container";
  const name = el("span", { class: "what" }, el("b", {}, p.name), isContainer && el("span", { class: "quiet" }, " dev container"));
  if (!p.here) {
    return el(
      "section",
      { class: "project", ...about },
      el(
        "div",
        { class: "row" },
        chats.length
          ? el("button", { class: "mark", "data-id": `fold:${root}`, "aria-expanded": String(isOpen), "aria-label": `Chats in ${p.name}`, click: () => fold(root) }, isOpen ? "▾" : "▸")
          : mark(""),
        el("button", { class: "go", title: root, "data-id": `go:${root}`, click: () => send({ do: "go", root }) }, name, summary(p)),
      ),
      ...(isOpen ? chats.map(chatRow) : []),
    );
  }
  const earlier = [...p.quiet.map(chatRow), ...p.old.map(oldRow)];
  const earlierIsOpen = kept.unfolded.includes(`earlier:${root}`);
  return el(
    "section",
    { class: "project here", ...about },
    el("div", { class: "row", title: root }, name, !isContainer && el("span", { class: "end" }, p.place)),
    ...p.chats.map(chatRow),
    earlier.length > 0 && button(`earlier:${root}`, "row quiet", () => fold(`earlier:${root}`), mark(earlierIsOpen ? "▾" : "▸"), el("span", { class: "what" }, "Earlier chats")),
    ...(earlierIsOpen ? earlier : []),
    ...filesOf(p),
    el("div", { class: "row" }, button("newChat", "act end", () => send({ do: "newChat", root }), "+ New chat")),
  );
}

/** The one thing to know about a project you are not in. */
function summary({ chats, place }: Project): Child {
  const count = (state: Chat["state"]) => chats.filter((c) => c.state === state).length;
  const state = (["needs", "failed", "finished", "working"] as const).find(count);
  if (!state) return place !== "dev container" && el("span", { class: "end quiet" }, place);
  const text = state === "needs" ? "needs you" : `${count(state)} ${state}`;
  return el("span", { class: `end ${state}` }, `${MARKS[state]} ${text}`);
}

function filesOf({ root, files }: Project): Child[] {
  if (!files?.length) return [];
  const id = `files:${root}`;
  const isOpen = kept.unfolded.includes(id);
  const row = button(id, "go", () => fold(id), mark(isOpen ? "▾" : "▸"), el("span", { class: "what" }, plural(files.length, "changed file")));
  const list = files.map((f) =>
    button(`file:${f.file}`, "row file", () => send({ do: "file", file: f.file }), mark("±"), el("span", { class: "what", title: f.file }, f.name), el("span", { class: "end quiet" }, f.text)),
  );
  return [el("div", { class: "row" }, row, button("changes", "act end", () => send({ do: "changes", root }), "Show all")), ...(isOpen ? list : [])];
}

function chatRow(chat: Chat): HTMLElement {
  return el(
    "button",
    { class: `row chat ${chat.state}`, title: chat.title, "data-id": `chat:${chat.key}`, click: () => send({ do: "open", key: chat.key }), ...context({ collieChat: chat.state, key: chat.key }) },
    mark(MARKS[chat.state]),
    el("span", { class: "what" }, chat.title),
    el("span", { class: "end" }, chat.text),
  );
}

function oldRow({ session, title, text }: Project["old"][number]): HTMLElement {
  return el(
    "button",
    { class: "row chat quiet", title, "data-id": `old:${session}`, click: () => send({ do: "openOld", session }) },
    mark(MARKS.quiet),
    el("span", { class: "what" }, title),
    el("span", { class: "end" }, text),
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
    !p.notes.length && el("p", { class: "empty" }, `Claude hasn't written anything down in ${p.name} yet.`),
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
  return el(
    "section",
    { class: "note", ...(note.from === undefined ? context({ webviewSection: "note", root, id }) : {}) },
    button(`note:${id}`, "title", () => send({ do: "openNote", root, id }), note.title, note.outOfDate && el("span", { class: "needs" }, " changed")),
    note.from !== undefined && el("div", { class: "chips" }, el("span", { class: "quiet" }, `from ${note.from}`), button(`stop:${id}`, "chip", () => send({ do: "stopCopy", root, id }), `stop using it in ${name}`)),
    note.to.length > 0 && el("div", { class: "chips" }, el("span", { class: "quiet" }, "share with"), ...note.to.map(chip)),
  );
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
    el("h2", {}, "Groups"),
    el("p", { class: "hint" }, "Projects that belong together. Notes can be shared inside a group, but not into or out of it."),
    ...groups.map(({ group, projects: inside }) =>
      el("div", { class: "row", ...context({ webviewSection: "group", group: group! }) }, el("span", { class: "what" }, el("b", {}, group!), ` ${inside.map((p) => p.name).join(", ")}`), button(`group:${group}`, "act end", () => send({ do: "editGroup", group: group! }), "Edit")),
    ),
    button("newGroup", "act", () => send({ do: "newGroup" }), "+ New group"),
    el("h2", {}, "Window"),
    ...LAYOUTS.map(([value, name]) =>
      el("div", { class: "row" }, choice("radio", `layout:${value}`, pane.wantedLayout === value, name, () => send({ do: "layout", value }))),
    ),
    el("div", { class: "row" }, choice("checkbox", "calm", pane.isCalm, "Hide VS Code's bars", (on) => send({ do: "calm", value: on }))),
    button("pick", "act", () => send({ do: "pickProjects" }), "Choose projects…"),
    button("setUp", "act", () => send({ do: "setUp" }), pane.layout === undefined ? "Set up the window" : "Put the panes in place again"),
    button("allSettings", "act", () => send({ do: "allSettings" }), "More settings"),
    button("startOver", "act", () => send({ do: "startOver" }), "Start over…"),
  ];
}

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
});
send({ do: "ready" });
