// The fifth page: what Claude wrote down in one project.

import type { NoteLine, Pane, Project } from "../pane.ts";
import { button, el, onRightClick, select, type Child } from "./parts.ts";
import { keep, send, state } from "./state.ts";

export function notesPage({ sections }: Pane): Child[] {
  const projects = sections.flatMap((s) => s.projects);
  const p = projects.find((x) => x.root === state.kept.notesOf) ?? projects.find((x) => x.here) ?? projects[0];
  if (!p) return [el("p", { class: "empty" }, "Choose your projects first, under Projects.")];
  const which = select("notesOf", "Project", projects.map((x) => [x.root, `${x.name} (${x.notes.length})`]), p.root, (root) => keep({ notesOf: root }));
  return [
    el("p", { class: "hint" }, "While Claude works, it writes down what it will need again. Every new chat in that project knows it."),
    which,
    ...p.notes.map((n) => noteRow(p, n)),
    p.notesWith !== undefined && el("p", { class: "hint" }, `${p.name} has no git of its own, but is inside ${p.notesWith}, which has. So Claude keeps what it writes down here with the notes of ${p.notesWith}.`),
    !p.notes.length && p.notesWith === undefined && el("p", { class: "empty" }, nothingIn(p)),
  ];
}

const nothingIn = ({ name, place }: Project) =>
  place === "container not running" ? `The notes of ${name} are in its dev container. They show here once that is running.` : `Claude hasn't written anything down in ${name} yet.`;

function noteRow({ root }: Project, { id, title }: NoteLine): HTMLElement {
  const row = el("section", { class: "note" }, button(`note:${id}`, "title", () => send({ do: "openNote", root, id }), title));
  return onRightClick(row, ["Delete the note…", () => send({ do: "deleteNote", root, id })]);
}
