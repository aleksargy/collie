// Which notes to list for a project: its own, and the copies it got from others.

import type { Groups } from "./groups.ts";
import { shareId, type Share } from "./notebook.ts";
import { isSameNote, type Note } from "./notes.ts";

export interface NoteNode {
  kind: "note";
  root: string;
  /** Missing when the original is gone, or when its container isn't running. */
  note?: Note;
  share?: Share;
  /** This is a copy that `share` put here. */
  isCopy: boolean;
}

export interface NotebookContent {
  notes: Note[];
  shares: Share[];
  groups: Groups;
  /** Projects to list even if Claude has no notes for them yet. */
  projects: string[];
  /** Projects whose dev container is running. */
  running: string[];
}

export function notesIn({ notes, shares }: NotebookContent, root: string): NoteNode[] {
  const nodes = new Map<string, NoteNode>();
  for (const note of notes.filter((n) => n.root === root)) {
    const inside = note.container?.id;
    const source = shares.find((s) => s.copies.some((c) => c.container === inside && c.dir === note.dir && c.file === note.file));
    if (source) {
      // The project can have the same copy on this computer and in its container.
      nodes.set(source.id, { kind: "note", root, note, share: source, isCopy: true });
      continue;
    }
    const id = shareId(note);
    const share = shares.find((s) => s.id === id && s.to.length);
    nodes.set(id, { kind: "note", root, note, ...(share ? { share } : {}), isCopy: false });
  }
  for (const share of shares) {
    if (share.root === root && share.to.length && !nodes.has(share.id)) nodes.set(share.id, { kind: "note", root, share, isCopy: false });
  }
  return [...nodes.values()].sort((a, b) => Number(a.isCopy) - Number(b.isCopy) || titleOfNote(a).localeCompare(titleOfNote(b)));
}

/** The same for as long as the note is there, shared or not. */
export function idOfNote({ note, share }: NoteNode): string {
  return share?.id ?? shareId(note!);
}

export function titleOfNote({ note, share, isCopy }: NoteNode): string {
  return (isCopy ? share?.title : note?.title) ?? share?.title ?? "";
}

/** The original has changed since it was shared, so the copies are out of date. */
export function isOutOfDate({ note, share, isCopy }: NoteNode): boolean {
  return !isCopy && note !== undefined && share !== undefined && !isSameNote(note.text, share.text);
}
