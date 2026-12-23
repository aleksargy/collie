// Which projects Collie's pane lists.

import * as fs from "node:fs";
import * as vscode from "vscode";
import { listedProjects } from "./pane.ts";
import type { Parts } from "./parts.ts";
import { pickProjects } from "./pickProjects.ts";
import { projectOf } from "./projects.ts";

export class ProjectList {
  private readonly collie: Pick<Parts, "settings" | "notebook" | "shared" | "chats" | "redraw">;

  constructor(collie: ProjectList["collie"]) {
    this.collie = collie;
  }

  /** The folders of the projects on the list. */
  get roots(): string[] {
    return listedProjects(this.collie.settings.projects, this.collie.notebook.groups);
  }

  has(root: string): boolean {
    return this.roots.includes(root);
  }

  /** The person ticks which ones they want. */
  async pick(): Promise<void> {
    const { settings, notebook } = this.collie;
    const ticked = this.roots;
    const picked = await pickProjects(ticked, [...this.known(), ...notebook.content().notes.map((n) => n.root)]);
    if (!picked) return;
    await settings.setProjects(picked);
    for (const root of ticked) if (!picked.includes(root)) await notebook.leaveGroup(root);
    this.collie.redraw();
  }

  async add(root: string): Promise<void> {
    if (this.has(root)) return;
    await this.collie.settings.setProjects([...this.collie.settings.projects, root]);
    this.collie.redraw();
  }

  async takeOff(root: string): Promise<void> {
    const { settings, notebook } = this.collie;
    await settings.setProjects(settings.projects.filter((r) => r !== root));
    await notebook.leaveGroup(root);
    this.collie.redraw();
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
