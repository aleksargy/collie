// Everything behind the Notes page: reading the notes, sharing them, and moving projects between groups.

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import * as vscode from "vscode";
import type { Container } from "./containers.ts";
import { groupOf, mayShare, renamed, withGroup, without, withProject, withThoseLeaving, type Groups } from "./groups.ts";
import { Notebook, type Share } from "./notebook.ts";
import { entryOf, isNearlyFull, notesDirOf, readNotes, removeNote, rootOf, type Reading } from "./notes.ts";
import { idOfNote, isOutOfDate, notesIn, titleOfNote, type NotebookContent, type NoteNode } from "./noteList.ts";
import { projectOf } from "./projects.ts";
import type { Settings } from "./settings.ts";

/** Addresses of notes that this window can't open as a file, because they are in another container. */
const NOTE = "collie-note";
const GROUP_RULE = "Notes can be shared inside a group, but not into or out of it";
const VISIBLE_MS = 5_000;
const HIDDEN_MS = 60_000;

export interface Surroundings {
  /** Where Collie keeps what is shared. */
  folder: string;
  log: vscode.LogOutputChannel;
  settings: Settings;
  /** See `Win.place`. */
  place: string | undefined;
  containers: () => Promise<Container[]>;
  /** Folders that are open in a window or have an agent. */
  openFolders: () => string[];
  /** Is the pane in view? */
  isWatched: () => boolean;
  /** The notes were read again, or someone gets one that didn't have it. */
  onChange: () => void;
  /** One window looks after the notes while nobody has the pane open. */
  isSpeaker: () => boolean;
}

export class NotebookPane implements vscode.Disposable {
  private readonly around: Surroundings;
  private readonly notebook: Notebook;
  private readonly textChanged = new vscode.EventEmitter<vscode.Uri>();
  private readonly disposables: vscode.Disposable[];
  /** The last reading of this computer (under "") and of each container. */
  private readonly read = new Map<string, { sum: string; reading: Reading }>();
  private containers: Container[] = [];
  private readAt = 0;
  private waiting = 0;
  private reading = Promise.resolve();
  private lastProblem = "";

  constructor(around: Surroundings) {
    this.around = around;
    this.notebook = new Notebook(around.folder, (share, root) => this.sayKept(share, root));
    this.disposables = [
      this.textChanged,
      vscode.commands.registerCommand("collie.newGroup", () => this.act(() => this.newGroup([]))),
      vscode.workspace.registerTextDocumentContentProvider(NOTE, {
        onDidChange: this.textChanged.event,
        provideTextDocumentContent: (uri) => this.textOf(uri),
      }),
    ];
  }

  /** Does what someone clicked, and reads the notes again. Undefined if it didn't work. */
  private async act<T>(run: () => Promise<T>): Promise<T | undefined> {
    let result: T | undefined;
    try {
      result = await run();
      this.around.onChange(); // reading takes a moment
    } catch (e) {
      this.around.log.error(e as Error);
      void vscode.window.showErrorMessage(`That didn't work: ${(e as Error).message}`);
    }
    await this.refresh();
    return result;
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
  }

  private get groups(): Groups {
    return this.around.settings.groups;
  }

  /** How many notes are shared. */
  get shared(): number {
    return this.notebook.all().filter((s) => s.to.length).length;
  }

  /** Takes back everything that is shared. */
  async clear(): Promise<void> {
    await this.reading;
    this.containers = await this.around.containers();
    await this.notebook.clear(this.containers);
  }

  /** Called every few seconds. Reads the notes when it is time to. */
  tick(): void {
    if (this.waiting) return;
    const age = Date.now() - this.readAt;
    const isDue = this.around.isWatched() ? age > VISIBLE_MS : age > HIDDEN_MS && this.around.isSpeaker() && this.notebook.all().length > 0;
    if (isDue) void this.refresh();
  }

  /** Reads all notes, and then does what is left to do for the shared ones. `anew`: also those that haven't changed. */
  refresh(anew = false): Promise<void> {
    // A reading that has already begun may have missed what just changed, so don't settle for that one.
    this.waiting++;
    this.reading = this.reading.then(() => this.readAll(anew)).finally(() => void this.waiting--);
    return this.reading;
  }

  private async readAll(anew: boolean): Promise<void> {
    try {
      const before = this.notebook.all();
      this.containers = await this.around.containers();
      const sides = [undefined, ...this.containers];
      const readings = (await Promise.all(sides.map((c) => this.readOne(c, anew)))).filter((r) => r !== undefined);
      for (const id of this.read.keys()) if (!sides.some((c) => (c?.id ?? "") === id)) this.read.delete(id);
      await this.notebook.noticeDeleted(before, readings, this.containers);
      await this.notebook.catchUp(this.containers, this.allowed);
      if (readings.length === sides.length) this.lastProblem = "";
      this.around.onChange();
    } catch (e) {
      this.problem((e as Error).message);
    } finally {
      this.readAt = Date.now();
    }
  }

  private readonly allowed = (from: string, to: string) => mayShare(this.groups, from, to);

  private async readOne(c: Container | undefined, anew: boolean): Promise<Reading | undefined> {
    const key = c?.id ?? "";
    try {
      const fresh = await readNotes(c, anew ? "" : this.read.get(key)?.sum);
      if (fresh) {
        this.read.set(key, fresh);
        for (const d of vscode.workspace.textDocuments) if (d.uri.scheme === NOTE) this.textChanged.fire(d.uri);
      }
      return this.read.get(key)?.reading;
    } catch (e) {
      this.problem(`Notes ${c ? `in the container of ${c.folder}` : "on this computer"}: ${(e as Error).message}`);
      return undefined;
    }
  }

  private problem(text: string): void {
    if (text !== this.lastProblem) this.around.log.warn(text);
    this.lastProblem = text;
  }

  content(): NotebookContent {
    return {
      notes: this.readings().flatMap((r) => r.notes),
      shares: this.notebook.all(),
      groups: this.groups,
      running: [...new Set(this.containers.map((c) => projectOf(c.folder).root))],
    };
  }

  /** The note that the page calls this. */
  private find(root: string, id: string): NoteNode {
    const node = notesIn(this.content(), root).find((n) => idOfNote(n) === id);
    if (!node) throw new Error("this note isn't there any more");
    return node;
  }

  openNote(root: string, id: string): Promise<void> {
    return this.act(() => this.open(this.find(root, id)));
  }

  /** Shares a note with one more project, or with one less. */
  shareWith(root: string, id: string, to: string, on: boolean): Promise<void> {
    return this.act(async () => {
      const node = this.find(root, id);
      if (!on) {
        await this.notebook.unshare(id, [to], this.containers);
        this.around.log.info(`“${titleOfNote(node)}” from ${root} is no longer shared with ${to}`);
        return;
      }
      if (!node.note) throw new Error("the original of this note isn't there");
      if (!this.allowed(root, to)) throw new Error("these projects aren't in the same group");
      await this.put(node.note, [to]);
      this.around.log.info(`“${titleOfNote(node)}” from ${root} is now shared with ${to}`);
      this.warnIfFull(node.note.title, [to]);
    });
  }

  /** Takes a copy out of the project it was shared with. */
  stopCopy(root: string, id: string): Promise<void> {
    return this.act(async () => {
      await this.notebook.unshare(id, [root], this.containers);
      this.around.log.info(`Note ${id} is no longer shared with ${root}`);
    });
  }

  /** Brings all copies of a project's notes up to date. */
  updateAll(root: string): Promise<void> {
    return this.act(async () => {
      for (const { note, share } of notesIn(this.content(), root).filter(isOutOfDate)) {
        await this.put(note!, []);
        this.around.log.info(`Everyone who has “${note!.title}” from ${root} has it as it is now`);
        this.warnIfFull(note!.title, share!.to);
      }
    });
  }

  /** False if the person would rather go on sharing a note that goes with it. */
  async leaveGroups(roots: string[]): Promise<boolean> {
    if (roots.every((r) => groupOf(this.groups, r) === undefined)) return true;
    const next = roots.reduce((groups, r) => withProject(groups, r, undefined), this.groups);
    return (await this.act(() => this.setGroups(next))) ?? false;
  }

  /** What there is to do with a group. The projects of a removed group stay. */
  async changeGroup(group: string, how: "chooseProjects" | "renameGroup" | "removeGroup"): Promise<void> {
    await this.act(async () => {
      if (how === "removeGroup") return this.setGroups(without(this.groups, group));
      return how === "renameGroup" ? this.renameGroup(group) : this.chooseProjects(group, this.groups[group] ?? []);
    });
  }

  moveToGroup(root: string): Promise<void> {
    return this.act(() => this.askForGroup(root));
  }

  deleteNote(root: string, id: string): Promise<void> {
    return this.act(() => this.delete(this.find(root, id)));
  }

  private readings(): Reading[] {
    return [...this.read.values()].map((r) => r.reading);
  }

  private openProjects(): string[] {
    const folders = [...this.around.openFolders(), ...this.containers.map((c) => c.folder)];
    return [...new Set(folders.map((f) => projectOf(f).root))].filter((r) => fs.existsSync(r));
  }

  // Notes

  private async open({ note, share }: NoteNode): Promise<void> {
    if (!note) {
      await vscode.commands.executeCommand("vscode.open", vscode.Uri.from({ scheme: NOTE, path: `/${share!.id}/${share!.file}` }));
      return;
    }
    const { container, dir, file } = note;
    const base = this.read.get(container?.id ?? "")?.reading.base ?? "";
    const full = path.posix.join(base, dir, "memory", file);
    const here = vscode.workspace.workspaceFolders?.find((f) => f.uri.scheme === "vscode-remote");
    let uri = vscode.Uri.file(full);
    if (container && here && container.folder === this.around.place) uri = here.uri.with({ path: full });
    else if (container) uri = vscode.Uri.from({ scheme: NOTE, path: `/${container.id}/${dir}/${file}` });
    await vscode.commands.executeCommand("vscode.open", uri);
  }

  private textOf(uri: vscode.Uri): string {
    const [, id = "", dir = "", file] = uri.path.split("/");
    if (!file) return this.notebook.all().find((s) => s.id === id)?.text ?? "";
    return this.read.get(id)?.reading.notes.find((n) => n.dir === dir && n.file === file)?.text ?? "";
  }

  /** Every project on the list, and every one that Claude has worked in. The ones you have open come first. */
  private allProjects(): string[] {
    const used = (this.read.get("")?.reading.dirs ?? []).flatMap((d) => rootOf(d) ?? []).sort((a, b) => projectOf(a).name.localeCompare(projectOf(b).name));
    const { projects } = this.around.settings;
    const all = [...this.openProjects(), ...projects, ...Object.values(this.groups).flat(), ...used];
    return [...new Set(all)].filter((r) => r !== os.homedir() && fs.existsSync(r));
  }

  /** Everyone who has the note gets it as it is now, and so do these projects. */
  private put(note: NonNullable<NoteNode["note"]>, more: string[]): Promise<void> {
    return this.notebook.share(note, more, new Date().toLocaleDateString("en-CA"), this.containers, this.allowed);
  }

  private sayKept({ title }: Share, root: string): void {
    const { name } = projectOf(root);
    this.around.log.info(`The copy of “${title}” in ${root} had been changed there, so it stays as a note of its own`);
    void vscode.window.showInformationMessage(`“${title}” was changed in ${name} after you shared it. ${name} keeps that version, as “${title} (changed here)”.`);
  }

  private warnIfFull(title: string, to: string[]): void {
    const lists = this.readings().flatMap((r) => to.map((root) => ({ root, list: r.lists.get(notesDirOf(root, r.container)) ?? "" })));
    const full = lists.find((l) => isNearlyFull(l.list));
    if (!full) return;
    const { name } = projectOf(full.root);
    void vscode.window.showWarningMessage(
      `“${title}” is shared with ${name}. But ${name} has so many notes that Claude may not see the last ones. Ask Claude there to tidy up its memory.`,
    );
  }

  private async delete({ root, note, share }: NoteNode): Promise<void> {
    if (!note) return;
    const copies = share ? ` The copies in ${share.to.map((r) => projectOf(r).name).join(", ")} go too.` : "";
    const detail = `Its file is ${note.file}. Claude won't know this in ${projectOf(root).name} any more.${copies} You can't undo this.`;
    const go = "Delete";
    if ((await vscode.window.showWarningMessage(`Delete the note “${note.title}”?`, { modal: true, detail }, go)) !== go) return;
    if (share) await this.notebook.unshare(share.id, share.to, this.containers);
    const list = this.read.get(note.container?.id ?? "")?.reading.lists.get(note.dir) ?? "";
    await removeNote(note.container, note.dir, note.file, entryOf(list, note.file).line);
    this.around.log.info(`Deleted “${note.title}” from ${root}`);
  }

  // Groups

  private async askForGroup(root: string): Promise<void> {
    const { groups } = this;
    const { name } = projectOf(root);
    const now = groupOf(groups, root);
    const others = Object.keys(groups).filter((g) => g !== now);
    const items: (vscode.QuickPickItem & { run: () => Promise<unknown> })[] = [
      ...others.map((g) => ({
        label: g,
        description: groups[g]!.map((r) => projectOf(r).name).join(", "),
        run: () => this.setGroups(withProject(groups, root, g)),
      })),
      { label: "$(add) New group…", run: () => this.newGroup([root]) },
    ];
    if (now !== undefined) {
      const run = () => this.setGroups(withProject(groups, root, undefined));
      items.push({ label: "$(circle-slash) No group", description: `Take it out of “${now}”`, run });
    }
    const picked = await vscode.window.showQuickPick(items, {
      title: now === undefined ? `Move ${name} to a group` : `Move ${name} from “${now}” to…`,
      placeHolder: GROUP_RULE,
    });
    await picked?.run();
  }

  private async newGroup(roots: string[]): Promise<void> {
    const name = await this.askName("Name of the new group");
    if (name !== undefined) await this.chooseProjects(name, roots);
  }

  private async chooseProjects(group: string, ticked: string[]): Promise<void> {
    const items = [...new Set([...ticked, ...this.allProjects()])].map((root) => {
      const now = groupOf(this.groups, root);
      const place = path.dirname(root).replace(os.homedir(), "~");
      return {
        label: projectOf(root).name,
        description: now === undefined || now === group ? place : `${place} · now in “${now}”`,
        picked: ticked.includes(root),
        root,
      };
    });
    const picked = await vscode.window.showQuickPick(items, {
      canPickMany: true,
      matchOnDescription: true,
      title: `Which projects belong in “${group}”?`,
      placeHolder: GROUP_RULE,
    });
    if (picked) await this.setGroups(withGroup(this.groups, group, picked.map((p) => p.root)));
  }

  private async renameGroup(group: string): Promise<void> {
    const name = await this.askName(`New name for “${group}”`, group);
    if (name !== undefined && name !== group) await this.setGroups(renamed(this.groups, group, name));
  }

  private async askName(title: string, value = ""): Promise<string | undefined> {
    const taken = Object.keys(this.groups).filter((g) => g !== value);
    const problem = (name: string) =>
      !name.trim() ? "Type a name." : taken.includes(name.trim()) ? "There is already a group with this name." : undefined;
    const name = await vscode.window.showInputBox({ title, value, placeHolder: "For example Work", validateInput: problem });
    return name?.trim();
  }

  /** Notes that would then be shared across groups are taken back first, if the person agrees. False if not. */
  private async setGroups(next: Groups): Promise<boolean> {
    const { settings } = this.around;
    const crossing = this.notebook.all().flatMap((share) => {
      const roots = share.to.filter((r) => mayShare(this.groups, share.root, r) && !mayShare(next, share.root, r));
      return roots.length ? [{ share, roots }] : [];
    });
    if (crossing.length) {
      const go = "Stop Sharing";
      const line = ({ share, roots }: { share: Share; roots: string[] }) =>
        `“${share.title}”, from ${share.from} to ${roots.map((r) => projectOf(r).name).join(", ")}`;
      const detail = `Notes can't be shared between a group and projects outside it. This would no longer be shared:\n\n${crossing.map(line).join("\n")}`;
      const text = crossing.length === 1 ? "This stops sharing a note" : `This stops sharing ${crossing.length} notes`;
      if ((await vscode.window.showWarningMessage(text, { modal: true, detail }, go)) !== go) return false;
      for (const { share, roots } of crossing) await this.notebook.unshare(share.id, roots, this.containers);
    }
    const projects = withThoseLeaving(settings.projects, this.groups, next);
    if (projects.length > settings.projects.length) await settings.setProjects(projects);
    await settings.setGroups(next);
    return true;
  }
}
