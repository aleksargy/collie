// Everything behind the Notes page: reads the notes, opens them and deletes them.

import * as vscode from "vscode";
import type { Container } from "./containers.ts";
import { ask } from "./messages.ts";
import { entryOf, idOf, readNotes, removeNote, rootOf, type Note, type Reading } from "./notes.ts";
import { notesFolderOf, type NotesFolder, type NotesSetting } from "./notesFolder.ts";
import { keeperOfNotes, projectOf } from "./projects.ts";

/** Addresses of notes that this window can't open as a file, because they are in another container. */
const NOTE = "collie-note";
const EVERY_MS = 5_000;

export interface Surroundings {
  log: vscode.LogOutputChannel;
  /** See `Win.place`. */
  place: string | undefined;
  /** The projects on the list. */
  roots: () => string[];
  settingOf: (root: string) => NotesSetting | undefined;
  containers: () => Promise<Container[]>;
  /** Is the pane in view? */
  isWatched: () => boolean;
  /** The notes were read again. */
  onChange: () => void;
}

export class ProjectNotes implements vscode.Disposable {
  private readonly around: Surroundings;
  private readonly textChanged = new vscode.EventEmitter<vscode.Uri>();
  private readonly disposables: vscode.Disposable[];
  /** The last reading of this computer (under "") and of each container. */
  private readonly read = new Map<string, { sum: string; reading: Reading }>();
  private containers: Container[] = [];
  /** The folders that projects have chosen for their notes. */
  private chosen: NotesFolder[] = [];
  private readAt = 0;
  private waiting = 0;
  private reading = Promise.resolve();
  private lastProblem = "";

  constructor(around: Surroundings) {
    this.around = around;
    this.disposables = [
      this.textChanged,
      vscode.workspace.registerTextDocumentContentProvider(NOTE, {
        onDidChange: this.textChanged.event,
        provideTextDocumentContent: ({ path }) => this.all.find((n) => pathOf(n) === path)?.text ?? "",
      }),
    ];
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
  }

  get all(): Note[] {
    return [...this.read.values()].flatMap((r) => r.reading.notes);
  }

  /** The projects that work in a dev container, as long as it is running. */
  get running(): string[] {
    return [...new Set(this.containers.map((c) => projectOf(c.folder).root))];
  }

  /** Every project that Claude has worked in on this computer. */
  get worked(): string[] {
    return [...new Set((this.read.get("")?.reading.dirs ?? []).flatMap((d) => rootOf(d) ?? []))];
  }

  /** The project that has this one's notes, if that is another one. */
  keeperOf(root: string): string | undefined {
    const keeper = keeperOfNotes(root);
    return keeper.root === root || this.chosen.some((c) => c.root === root) ? undefined : keeper.name;
  }

  /** Called every few seconds. */
  tick(): void {
    if (!this.waiting && this.around.isWatched() && Date.now() - this.readAt > EVERY_MS) void this.refresh();
  }

  /** `anew`: also those that haven't changed. */
  refresh(anew = false): Promise<void> {
    // A reading that has already begun may have missed what just changed, so don't settle for that one.
    this.waiting++;
    this.reading = this.reading.then(() => this.readAll(anew)).finally(() => void this.waiting--);
    return this.reading;
  }

  private async readAll(anew: boolean): Promise<void> {
    try {
      this.containers = await this.around.containers();
      const before = JSON.stringify(this.chosen);
      this.chosen = this.around.roots().flatMap((root) => {
        const setting = this.around.settingOf(root);
        return setting ? [notesFolderOf(root, setting, this.containers.find((c) => projectOf(c.folder).root === root))] : [];
      });
      if (anew || JSON.stringify(this.chosen) !== before) for (const last of this.read.values()) last.sum = "";
      const sides = [undefined, ...this.containers];
      for (const id of this.read.keys()) if (!sides.some((c) => (c?.id ?? "") === id)) this.read.delete(id);
      const isRead = await Promise.all(sides.map((c) => this.readOne(c)));
      if (isRead.every(Boolean)) this.lastProblem = "";
      this.around.onChange();
    } catch (e) {
      this.problem((e as Error).message);
    } finally {
      this.readAt = Date.now();
    }
  }

  private async readOne(c: Container | undefined): Promise<boolean> {
    const key = c?.id ?? "";
    try {
      const fresh = await readNotes(c, this.chosen, this.read.get(key)?.sum);
      if (!fresh) return true;
      this.read.set(key, fresh);
      for (const d of vscode.workspace.textDocuments) if (d.uri.scheme === NOTE) this.textChanged.fire(d.uri);
      return true;
    } catch (e) {
      this.problem(`Notes ${c ? `in the container of ${c.folder}` : "on this computer"}: ${(e as Error).message}`);
      return false;
    }
  }

  private problem(text: string): void {
    if (text !== this.lastProblem) this.around.log.warn(text);
    this.lastProblem = text;
  }

  async open(root: string, id: string): Promise<void> {
    const note = this.find(root, id);
    const { container, folder, file } = note;
    const here = vscode.workspace.workspaceFolders?.find((f) => f.uri.scheme === "vscode-remote");
    let uri = vscode.Uri.file(`${folder}/${file}`);
    if (container && here && container.folder === this.around.place) uri = here.uri.with({ path: `${folder}/${file}` });
    else if (container) uri = vscode.Uri.from({ scheme: NOTE, path: pathOf(note) });
    await vscode.commands.executeCommand("vscode.open", uri);
  }

  async delete(root: string, id: string): Promise<void> {
    const note = this.find(root, id);
    const detail = `Its file is ${note.file}. Claude won't know this in ${projectOf(root).name} any more. You can't undo this.`;
    const go = "Delete";
    if (!(await ask(`Delete the note “${note.title}”?`, detail, go))) return;
    try {
      const list = this.read.get(note.container?.id ?? "")?.reading.lists.get(note.folder) ?? "";
      await removeNote(note, entryOf(list, note.file).line);
      this.around.log.info(`Deleted “${note.title}” from ${root}`);
    } finally {
      await this.refresh();
    }
  }

  /** The note that the page calls this. */
  private find(root: string, id: string): Note {
    const note = this.all.find((n) => n.root === root && idOf(n) === id);
    if (!note) throw new Error("this note isn't there any more");
    return note;
  }
}

const pathOf = (n: Note) => `/${n.container?.id ?? ""}${n.folder}/${n.file}`;
