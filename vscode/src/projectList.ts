// Which projects Collie's pane lists.

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import * as vscode from "vscode";
import { groupOf, withProject } from "./groups.ts";
import { warn } from "./messages.ts";
import { listedProjects } from "./pane.ts";
import type { Parts } from "./parts.ts";
import { pickProjects } from "./pickProjects.ts";
import { ProjectFolders, type Folder } from "./projectFolders.ts";
import { projectOf, useList } from "./projects.ts";

export class ProjectList {
  private readonly collie: Pick<Parts, "settings" | "notes" | "shared" | "chats" | "draw" | "redraw">;
  private readonly folders = new ProjectFolders();

  constructor(collie: ProjectList["collie"]) {
    this.collie = collie;
    this.follow();
  }

  /** The folders of the projects on the list. */
  get roots(): string[] {
    const { projects, groups } = this.collie.settings;
    return listedProjects(projects, groups);
  }

  /** Called when the list has changed, because that decides which project a folder belongs to. */
  follow(): void {
    useList(this.roots);
    void this.look().then(() => this.collie.draw());
  }

  /** Finds out what is new in the folders. Nobody has to wait for it. */
  look(): Promise<void> {
    return this.folders.look(this.roots);
  }

  folderOf(root: string): Folder {
    return this.folders.of(root);
  }

  has(root: string): boolean {
    return this.roots.includes(root);
  }

  /** The person ticks which ones they want. */
  async pick(): Promise<void> {
    const { settings, notes } = this.collie;
    const listed = this.roots;
    const picked = await pickProjects(listed, [...this.known(), ...notes.all.map((n) => n.root)]);
    if (!picked) return;
    await settings.setProjects(picked);
    await this.leaveGroups(listed.filter((r) => !picked.includes(r)));
    this.collie.redraw();
  }

  async add(root: string): Promise<void> {
    if (this.has(root)) return;
    await this.collie.settings.setProjects([...this.collie.settings.projects, root]);
    this.collie.redraw();
  }

  async takeOff(root: string): Promise<void> {
    const { settings } = this.collie;
    await settings.setProjects(settings.projects.filter((r) => r !== root));
    await this.leaveGroups([root]);
    this.collie.redraw();
  }

  /** A project in a group is on the list, too. */
  private async leaveGroups(roots: string[]): Promise<void> {
    const { settings } = this.collie;
    if (roots.some((r) => groupOf(settings.groups, r) !== undefined)) await settings.setGroups(roots.reduce((groups, r) => withProject(groups, r, undefined), settings.groups));
  }

  /** Whether the project can be shown. If its folder is gone, says so. */
  async isThere(root: string): Promise<boolean> {
    await this.folders.look([root]);
    if (!this.has(root) || !this.folders.of(root).isGone) return true;
    this.collie.draw();
    const go = "Take Off the List";
    const text = `${projectOf(root).name} isn't in ${path.dirname(root).replace(os.homedir(), "~")} right now. Was its folder moved or renamed, or is its disk not connected?`;
    void warn(text, go).then((choice) => (choice ? this.takeOff(root) : undefined));
    return false;
  }

  /** Those that have a chat or are open in a window. */
  known(): string[] {
    return [...this.open(), ...this.collie.chats.known.map((r) => r.root)];
  }

  private open(): string[] {
    const windows = this.collie.shared.windows(Date.now());
    const folders = windows.flatMap((w) => (w.place === undefined ? w.folders.map((f) => vscode.Uri.parse(f).fsPath) : [w.place]));
    return [...new Set(folders.map((f) => projectOf(f).root))].filter((r) => fs.existsSync(r));
  }
}
