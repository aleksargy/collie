// The box for a new chat, at the bottom of every page. It opens with a key or from a project's right-click menu, and
// what someone writes there starts a chat in that project, while they stay where they are. Whoever likes it can keep it
// in sight.

import type { Pane } from "../pane.ts";
import { nameAtStart, type Named } from "../typed.ts";
import { icon } from "./icons.ts";
import { button, el, focus, span } from "./parts.ts";
import { note, send, state } from "./state.ts";

// All of it stays the same all the time, or what someone is typing would lose its cursor.
const which = el("select", { "data-id": "box:project", "aria-label": "Project" }) as HTMLSelectElement;
const field = el("textarea", { rows: "1", "data-id": "box", "aria-label": "What Claude should do" }) as HTMLTextAreaElement;
const go = button("box:start", "action", start, "Start") as HTMLButtonElement;
const shut = el("button", { class: "close", title: "Close. What you wrote stays.", "aria-label": "Close", "data-id": "box:close", click: close }, icon("close"));
export const box = el("section", { class: "box", hidden: "" }, el("div", { class: "row" }, "New chat in", which, shut), field, el("div", { class: "row foot" }, span("hint", "You stay where you are. ", el("kbd", {}, "⏎"), " starts it, ", el("kbd", {}, "⇧⏎"), " is a new line."), go));

let projects: Named[] = [];
let here: string | undefined;
let last = "";
/** Where the keyboard was before the box opened. */
let before = "";

field.value = state.kept.draft;

/** The one chosen here, or else the one on show. */
const rootNow = () => (projects.find((p) => p.root === state.kept.writesTo) ?? projects.find((p) => p.root === here) ?? projects[0])?.root;

export function updateBox({ sections, hasLine }: Pane): void {
  const all = sections.flatMap((s) => s.projects);
  projects = all.map(({ root, name }) => ({ root, name }));
  here = all.find((p) => p.here)?.root;
  box.classList.toggle("always", hasLine);
  box.hidden = !projects.length || !(hasLine || state.kept.isWriting);
  shut.hidden = hasLine;
  drawBox();
}

function drawBox(): void {
  const root = rootNow() ?? "";
  const names = JSON.stringify(projects);
  if (which.dataset.names !== names) {
    which.dataset.names = names;
    which.replaceChildren(...projects.map((p) => new Option(p.name, p.root)));
  }
  which.value = root;
  const isEmpty = !field.value.trim();
  const name = projects.find((p) => p.root === root)?.name ?? "";
  field.placeholder = box.classList.contains("always") ? `Start a chat in ${name}` : "What should Claude do?";
  box.classList.toggle("written", !isEmpty);
  go.disabled = isEmpty;
}

/** `text` is a task with which no chat started. What was written since stays. */
export function openBox(root?: string, text?: string): void {
  if (!projects.length) return;
  if (box.hidden) before = document.activeElement?.getAttribute("data-id") ?? "";
  if (text !== undefined && !field.value.trim()) field.value = text;
  // What is written there already is for the project it was written for, unless someone chooses another.
  note({ isWriting: true, draft: field.value, writesTo: root ?? ((field.value && state.kept.writesTo) || here) });
  box.hidden = false;
  drawBox();
  field.focus();
}

function close(): void {
  note({ isWriting: false });
  box.hidden = !box.classList.contains("always");
  if (before) focus(before);
  before = "";
}

function start(): void {
  const [root, text] = [rootNow(), field.value.trim()];
  if (root === undefined || !text) return;
  last = field.value;
  field.value = "";
  note({ draft: "", writesTo: undefined });
  send({ do: "start", root, text });
  drawBox();
  close();
  // The new chat comes right under the name of its project.
  document.querySelector(`[data-id="${CSS.escape(`go:${root}`)}"]`)?.scrollIntoView({ block: "nearest" });
}

which.addEventListener("change", () => {
  note({ writesTo: which.value });
  drawBox();
  field.focus();
});
box.addEventListener("focusout", ({ relatedTarget }) => {
  if (field.value || box.contains(relatedTarget as Node | null)) return;
  note({ writesTo: undefined });
  drawBox();
});
field.addEventListener("input", () => {
  const named = nameAtStart(field.value, projects);
  if (named) field.setRangeText("", 0, named.length, "preserve");
  // From the first letter on it is for this project, also if another one comes on show.
  note({ draft: field.value, writesTo: named?.root ?? (field.value ? rootNow() : state.kept.writesTo) });
  drawBox();
});
field.addEventListener("keydown", (event) => {
  // Japanese and the like: this Enter is for the word that is being typed.
  if (event.isComposing) return;
  if (event.key === "Enter" && !event.shiftKey) start();
  else if (event.key === "ArrowUp" && !field.value && last) {
    field.value = last;
    field.dispatchEvent(new Event("input"));
  } else return;
  event.preventDefault();
});
box.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || event.isComposing) return;
  close();
  field.blur();
});
