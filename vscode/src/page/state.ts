// What Collie's pane has from Collie, what it remembers itself, and how it says that something was clicked.

import type { Click, Drawing, PageName } from "../pane.ts";

export interface Kept {
  page: PageName;
  /** What someone folded or unfolded, against how it is at first. */
  turned: string[];
  /** The project whose notes are shown. */
  notesOf?: string;
  /** The chat of which the Inbox asks what was wrong. */
  sendsBack?: string | undefined;
  /** Whether the box for a new chat is open, what is in it, and the project it is for. */
  isWriting: boolean;
  draft: string;
  writesTo?: string | undefined;
}

declare function acquireVsCodeApi(): {
  postMessage(click: Click): void;
  getState(): Kept | undefined;
  setState(state: Kept): void;
};

const vscode = acquireVsCodeApi();
export const send = (click: Click) => vscode.postMessage(click);

export const state: { kept: Kept; drawing?: Drawing; draw: () => void } = {
  kept: { page: "Projects", turned: [], isWriting: false, draft: "", ...vscode.getState() },
  draw: () => {},
};

/** Without drawing again. */
export function note(change: Partial<Kept>): void {
  state.kept = { ...state.kept, ...change };
  vscode.setState(state.kept);
}

export function keep(change: Partial<Kept>): void {
  note(change);
  state.draw();
}

/** `isOpen` is how it is as long as nobody has touched it. */
export const isUnfolded = (id: string, isOpen = false) => state.kept.turned.includes(id) !== isOpen;

export function fold(id: string): void {
  const others = state.kept.turned.filter((u) => u !== id);
  keep({ turned: others.length < state.kept.turned.length ? others : [...others, id] });
}
