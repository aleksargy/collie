// Everything behind the Notebook list: reading the notes, sharing them, and moving projects between groups.

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import * as vscode from "vscode";
import type { Container } from "./containers.ts";
import { groupOf, mayShare, readGroups, renamed, withGroup, without, withProject, type Groups } from "./groups.ts";
import { Notebook, type Share } from "./notebook.ts";
import { isNearlyFull, notesDirOf, readNotes, removeNote, rootOf, type Reading } from "./notes.ts";
import { isOutOfDate, notesIn, titleOfNote, type NotebookContent, type NoteNode } from "./noteList.ts";
import { NotebookView, type GroupNode } from "./notebookView.ts";
import { projectOf } from "./projects.ts";

/** Addresses of notes that this window can't open as a file, because they are in another container. */
const NOTE = "collie-note";
const GROUP_RULE = "Notes can be shared inside a group, but not into or out of it";
const VISIBLE_MS = 5_000;
const HIDDEN_MS = 60_000;

export interface Surroundings {
  /** Where Collie keeps what is shared. */
  folder: string;
  log: vscode.LogOutputChannel;
  /** See `Win.place`. */
  place: string | undefined;
  containers: () => Promise<Container[]>;
  /** Folders that are open in a window or have an agent. */
  openFolders: () => string[];
  /** The cockpit shows notes too. */
  isWatched: () => boolean;
  /** The notes were read again. */
  onRead: () => void;
  /** One window looks after the notes while nobody has the list open. */
  isSpeaker: () => boolean;
}

export class NotebookPane implements vscode.Disposable {
  private readonly around: Surroundings;
  private readonly notebook: Notebook;
  private readonly view = new NotebookView();
  private readonly tree = vscode.window.createTreeView("collie.notebook", { treeDataProvider: this.view });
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
    this.notebook = new Notebook(around.folder);
    const on = <T>(id: string, run: (node: T) => Promise<void>) =>
      vscode.commands.registerCommand(id, async (node: T) => {
        try {
          await run(node);
        } catch (e) {
          around.log.error(e as Error);
          void vscode.window.showErrorMessage(`That didn't work: ${(e as Error).message}`);
        }
        await this.refresh();
      });
    this.disposables = [
      this.tree,
      this.textChanged,
      on("collie.openNote", (node: NoteNode) => this.open(node)),
      on("collie.shareNote", (node: NoteNode) => this.share(node)),
      on("collie.updateNote", (node: NoteNode) => this.update(node)),
      on("collie.stopSharing", (node: NoteNode) => this.stopSharing(node)),
      on("collie.deleteNote", (node: NoteNode) => this.delete(node)),
      on("collie.moveToGroup", (node: { root: string }) => this.moveToGroup(node.root)),
      on("collie.newGroup", () => this.newGroup([])),
      on("collie.chooseProjects", (node: GroupNode) => this.chooseProjects(node.group!, this.groups[node.group!] ?? [])),
      on("collie.renameGroup", (node: GroupNode) => this.renameGroup(node.group!)),
      on("collie.removeGroup", (node: GroupNode) => this.setGroups(without(this.groups, node.group!))),
      on("collie.refreshNotebook", async () => {}),
      this.tree.onDidChangeVisibility(() => this.tick()),
      vscode.workspace.registerTextDocumentContentProvider(NOTE, {
        onDidChange: this.textChanged.event,
        provideTextDocumentContent: (uri) => this.textOf(uri),
      }),
    ];
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
  }

  get groups(): Groups {
    return readGroups(vscode.workspace.getConfiguration("collie").get("groups"), os.homedir());
  }

  /** Called every few seconds. Reads the notes when it is time to. */
  tick(): void {
    if (this.waiting) return;
    const age = Date.now() - this.readAt;
    const isDue = this.tree.visible || this.around.isWatched() ? age > VISIBLE_MS : age > HIDDEN_MS && this.around.isSpeaker() && this.notebook.all().length > 0;
    if (isDue) void this.refresh();
    else if (this.tree.visible) this.draw();
  }

  /** Reads all notes, and then does what is left to do for the shared ones. */
  private refresh(): Promise<void> {
    // A reading that has already begun may have missed what just changed, so don't settle for that one.
    this.waiting++;
    this.reading = this.reading.then(() => this.readAll()).finally(() => void this.waiting--);
    return this.reading;
  }

  private async readAll(): Promise<void> {
    try {
      const before = this.notebook.all();
      this.containers = await this.around.containers();
      const sides = [undefined, ...this.containers];
      const readings = (await Promise.all(sides.map((c) => this.readOne(c)))).filter((r) => r !== undefined);
      for (const id of this.read.keys()) if (!sides.some((c) => (c?.id ?? "") === id)) this.read.delete(id);
      await this.notebook.noticeDeleted(before, readings, this.containers);
      await this.notebook.catchUp(this.containers, (a, b) => mayShare(this.groups, a, b));
      if (readings.length === sides.length) this.lastProblem = "";
    } catch (e) {
      this.problem((e as Error).message);
    }
    this.readAt = Date.now();
    void vscode.commands.executeCommand("setContext", "collie.notesRead", true);
    this.draw();
    this.around.onRead();
  }

  private async readOne(c: Container | undefined): Promise<Reading | undefined> {
    const key = c?.id ?? "";
    try {
      const fresh = await readNotes(c, this.read.get(key)?.sum);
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

  draw(): void {
    this.view.show(this.content());
  }

  content(): NotebookContent {
    return {
      notes: this.readings().flatMap((r) => r.notes),
      shares: this.notebook.all(),
      groups: this.groups,
      projects: this.openProjects(),
      running: [...new Set(this.containers.map((c) => projectOf(c.folder).root))],
    };
  }

  /** Shows a project's notes in the list. */
  async reveal(root: string): Promise<void> {
    await vscode.commands.executeCommand("collie.notebook.focus");
    this.draw();
    await this.tree.reveal({ kind: "project", root }, { expand: true, focus: true });
  }

  /** Brings all copies of a project's notes up to date. */
  async updateAll(root: string): Promise<void> {
    const nodes = notesIn(this.content(), root).filter(isOutOfDate);
    for (const { note, share } of nodes) await this.put(note!, share!.to);
    const to = [...new Set(nodes.flatMap((n) => n.share!.to))];
    if (nodes.length === 1) this.confirm(nodes[0]!.note!.title, to, "is up to date in");
    else if (nodes.length) void vscode.window.showInformationMessage(`${nodes.length} notes are up to date in ${to.map((r) => projectOf(r).name).join(", ")}.`);
    await this.refresh();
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

  private async share({ root, note, share }: NoteNode): Promise<void> {
    if (!note) return;
    const already = share?.to ?? [];
    const targets = this.targetsFor(root, already);
    const group = groupOf(this.groups, root);
    if (!targets.length) {
      const where = group === undefined ? "There is no other project without a group." : `There is no other project in the group “${group}”.`;
      void vscode.window.showInformationMessage(`${where} Collie only shares notes between projects in the same group.`);
      return;
    }
    const items = targets.map((r) => ({
      label: projectOf(r).name,
      description: path.dirname(r).replace(os.homedir(), "~"),
      picked: already.includes(r),
      root: r,
    }));
    const noGroups = Object.keys(this.groups).length === 0;
    const picked = await vscode.window.showQuickPick(items, {
      canPickMany: true,
      matchOnDescription: true,
      title: `Share “${note.title}” with…`,
      placeHolder: noGroups ? "Tick the projects that should know this too" : group === undefined ? "Projects without a group" : `Projects in the group “${group}”`,
    });
    if (!picked) return;
    const to = picked.map((p) => p.root);
    if (!to.length && !already.length) return;
    await this.put(note, to);
    if (!to.length) void vscode.window.showInformationMessage(`“${note.title}” isn't shared any more.`);
    else this.confirm(note.title, to, "is shared with");
  }

  /** Projects this note can go to. */
  private targetsFor(root: string, already: string[]): string[] {
    const others = [...new Set([...already, ...this.allProjects()])].filter((r) => r !== root);
    return others.filter((r) => already.includes(r) || mayShare(this.groups, root, r));
  }

  /** Every project Claude has worked in. The ones you have open come first. */
  private allProjects(): string[] {
    const used = (this.read.get("")?.reading.dirs ?? []).flatMap((d) => rootOf(d) ?? []).sort((a, b) => projectOf(a).name.localeCompare(projectOf(b).name));
    const all = [...this.openProjects(), ...Object.values(this.groups).flat(), ...used];
    return [...new Set(all)].filter((r) => r !== os.homedir() && fs.existsSync(r));
  }

  private async update({ note, share }: NoteNode): Promise<void> {
    if (!note || !share) return;
    await this.put(note, share.to);
    this.confirm(note.title, share.to, "is up to date in");
  }

  private async put(note: NonNullable<NoteNode["note"]>, to: string[]): Promise<void> {
    await this.notebook.share(note, to, new Date().toLocaleDateString("en-CA"), this.containers);
    this.around.log.info(`“${note.title}” from ${note.root} is now shared with: ${to.join(", ") || "nobody"}`);
  }

  private confirm(title: string, to: string[], what: string): void {
    const names = to.map((r) => projectOf(r).name).join(", ");
    const lists = this.readings().flatMap((r) => to.map((root) => ({ root, list: r.lists.get(notesDirOf(root, r.container)) ?? "" })));
    const full = lists.find((l) => isNearlyFull(l.list));
    if (full) {
      const name = projectOf(full.root).name;
      void vscode.window.showWarningMessage(
        `“${title}” ${what} ${names}. But ${name} has so many notes that Claude may not see the last ones. Ask Claude there to tidy up its memory.`,
      );
      return;
    }
    void vscode.window.showInformationMessage(`“${title}” ${what} ${names}. New chats there know about it, chats that are already open don't.`);
  }

  private async stopSharing(node: NoteNode): Promise<void> {
    const { share, isCopy, root } = node;
    if (!share) return;
    await this.notebook.unshare(share.id, isCopy ? [root] : share.to, this.containers);
    this.around.log.info(`“${titleOfNote(node)}” from ${share.root} is no longer shared with ${isCopy ? root : "anyone"}`);
  }

  private async delete({ root, note, share }: NoteNode): Promise<void> {
    if (!note) return;
    const copies = share ? ` The copies in ${share.to.map((r) => projectOf(r).name).join(", ")} go too.` : "";
    const detail = `Claude won't know this in ${projectOf(root).name} any more.${copies} You can't undo this.`;
    const go = "Delete";
    if ((await vscode.window.showWarningMessage(`Delete the note “${note.title}”?`, { modal: true, detail }, go)) !== go) return;
    if (share) await this.notebook.unshare(share.id, share.to, this.containers);
    await removeNote(note.container, note.dir, note.file);
    this.around.log.info(`Deleted “${note.title}” from ${root}`);
  }

  // Groups

  private async moveToGroup(root: string): Promise<void> {
    const { groups } = this;
    const { name } = projectOf(root);
    const now = groupOf(groups, root);
    const others = Object.keys(groups).filter((g) => g !== now);
    const items: (vscode.QuickPickItem & { run: () => Promise<void> })[] = [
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

  /** Notes that would then be shared across groups are taken back first, if the person agrees. */
  private async setGroups(next: Groups): Promise<void> {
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
      if ((await vscode.window.showWarningMessage(text, { modal: true, detail }, go)) !== go) return;
      for (const { share, roots } of crossing) await this.notebook.unshare(share.id, roots, this.containers);
    }
    await vscode.workspace.getConfiguration("collie").update("groups", next, vscode.ConfigurationTarget.Global);
  }
}
