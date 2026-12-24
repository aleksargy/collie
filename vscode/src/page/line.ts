// The line at the bottom of every page: "@intact fix the login bug" starts a chat there, and the person stays where they
// are. What it means is in typed.ts.

import type { Pane } from "../pane.ts";
import { offered, readLine, type Named } from "../typed.ts";
import { icon } from "./icons.ts";
import { el, span } from "./parts.ts";
import { note, send, state } from "./state.ts";

// The box itself stays the same all the time, or what someone is typing would lose its cursor. Its letters can't be
// seen: the ones in `shown`, right behind them, have colours.
const box = el("textarea", { rows: "1", spellcheck: "false", "data-id": "line", "aria-label": "Start a chat" }) as HTMLTextAreaElement;
const shown = el("div", { class: "shown", "aria-hidden": "true" });
const names = el("div", { class: "names", role: "listbox", "aria-label": "Projects", hidden: "" });
const review = el("button", { class: "review", "data-id": "review", "aria-label": "Then have a fresh chat review it", title: "When Claude is done, a fresh chat looks at the work, and the first one fixes what that finds.", click: () => {
  note({ wantsReview: !state.kept.wantsReview });
  drawLine();
  box.focus();
} }, icon("check-all"), el("span", {}, "then review")); // prettier-ignore
export const line = el("div", { class: "line" }, names, span("prompt", "❯"), el("div", { class: "field" }, shown, box), review);

let projects: Named[] = [];
let here: string | undefined;
/** Which of the offered names is chosen, and whether someone has closed the list. */
let [chosen, isClosed] = [0, false];
let last = "";

box.value = state.kept.draft;

export function updateLine({ sections }: Pane): void {
  const all = sections.flatMap((s) => s.projects);
  projects = all.map(({ root, name }) => ({ root, name }));
  here = all.find((p) => p.here)?.root;
  line.hidden = !all.length;
  drawLine();
}

function drawLine(): void {
  const { value } = box;
  const typed = readLine(value, projects, here);
  const isNamed = typed.root !== undefined && value.trimStart().startsWith("@") && !typed.task.startsWith("@");
  // The name with its @, and then everything else as it was typed.
  const start = isNamed ? value.length - value.trimStart().length : 0;
  const nameEnd = isNamed ? value.length - value.trimEnd().length + typed.task.length : 0;
  const head = isNamed ? value.slice(start, value.length - nameEnd).trimEnd() : "";
  const rest = value.slice(start + head.length);
  const nameOf = (root: string) => projects.find((p) => p.root === root)?.name ?? "";
  const hint = !value.trim() ? "" : typed.unknown !== undefined ? (offered(value, projects) ? "" : `no project is called “${typed.unknown}”`) : typed.root === undefined ? "say which one with @project" : typed.task ? (isNamed ? "⏎ starts there" : `⏎ starts in ${nameOf(typed.root)}`) : "and a task";
  shown.replaceChildren(
    ...(value ? [value.slice(0, start), span("project-name", head), rest] : [span("hint", "@project and a task, ⏎ starts the chat")]),
    ...(value.endsWith("\n") ? ["\u200b"] : []), // or the last line would have no height
  );
  if (hint) {
    const { offsetHeight } = shown;
    const e = span("hint", `  ${hint}`);
    shown.append(e);
    // It says nothing that is worth a line of its own.
    if (shown.offsetHeight > offsetHeight) e.remove();
  }
  review.setAttribute("aria-pressed", String(state.kept.wantsReview));
  drawNames();
}

function namesNow(): Named[] {
  return isClosed || document.activeElement !== box ? [] : (offered(box.value, projects) ?? []).filter((p) => box.value.trim().toLowerCase() !== `@${p.name.toLowerCase()} `);
}

function drawNames(): void {
  const all = namesNow();
  chosen = Math.max(0, Math.min(chosen, all.length - 1));
  names.hidden = !all.length;
  names.replaceChildren(
    ...all.map((p, i) => {
      const e = el("div", { role: "option", "aria-selected": String(i === chosen) }, p.name);
      // Before the box loses the keyboard.
      e.addEventListener("pointerdown", (event) => {
        event.preventDefault();
        take(p);
      });
      return e;
    }),
  );
  names.children[chosen]?.scrollIntoView({ block: "nearest" });
}

function take({ name }: Named): void {
  write(`@${name} `);
}

function write(text: string): void {
  box.value = text;
  box.setSelectionRange(text.length, text.length);
  changed();
}

function changed(): void {
  note({ draft: box.value });
  drawLine();
}

box.addEventListener("input", () => {
  isClosed = false;
  chosen = 0;
  changed();
});
box.addEventListener("focus", drawLine);
box.addEventListener("blur", drawLine);
box.addEventListener("keydown", (event) => {
  // Japanese and the like: this Enter is for the word that is being typed.
  if (event.isComposing) return;
  const all = namesNow();
  const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
  if (all.length && step) chosen = (chosen + step + all.length) % all.length;
  else if (all.length && (event.key === "Tab" || event.key === "Enter") && !event.shiftKey) return void (event.preventDefault(), take(all[chosen]!));
  else if (all.length && event.key === "Escape") isClosed = true;
  else if (event.key === "ArrowUp" && !box.value && last) return void (event.preventDefault(), write(last));
  else if (event.key === "Enter" && !event.shiftKey) start();
  else return;
  event.preventDefault();
  drawNames();
});

function start(): void {
  const { root, task } = readLine(box.value, projects, here);
  if (root === undefined || !task) return;
  last = box.value;
  send({ do: "start", root, text: task, review: state.kept.wantsReview });
  write("");
}

/** `text` is a task with which no chat started. What was typed since stays. */
export function typeInLine(text?: string): void {
  if (text !== undefined && !box.value) write(last.trimEnd().endsWith(text) ? last : text);
  box.focus();
}
