// The fifth page: what Claude wrote down in one project, and which other projects know it too.

import type { NoteLine, Pane, Project } from "../pane.ts";
import { button, el, onRightClick, plural, select, type Child } from "./parts.ts";
import { keep, send, state } from "./state.ts";

export function notesPage({ sections }: Pane): Child[] {
  const projects = sections.flatMap((s) => s.projects);
  const p = projects.find((x) => x.root === state.kept.notesOf) ?? projects.find((x) => x.here) ?? projects[0];
  if (!p) return [el("p", { class: "empty" }, "Choose your projects first, under Projects.")];
  const which = select("notesOf", "Project", projects.map((x) => [x.root, `${x.name} (${x.notes.length})`]), p.root, (root) => keep({ notesOf: root }));
  const outOfDate = p.notes.filter((n) => n.outOfDate).length;
  return [
    el("p", { class: "hint" }, "While Claude works, it writes down what it will need again. Every new chat in that project knows it. Tick another project under a note, and new chats there know it too."),
    which,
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
