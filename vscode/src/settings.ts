// Collie's settings, as the person chose them. They can be typed by hand too, so each only counts for what it can be.

import * as os from "node:os";
import * as vscode from "vscode";
import { readFolders } from "./groups.ts";
import { readDays, readNotify, type Notify } from "./pane.ts";
import { readTheme, type Theme } from "./themes.ts";

export class Settings {
  /** While the setting is being written. */
  private newTheme: Theme | undefined;

  private get all() {
    return vscode.workspace.getConfiguration("collie");
  }

  private async set(name: string, value: unknown): Promise<void> {
    await this.all.update(name, value, vscode.ConfigurationTarget.Global);
  }

  /** How often Collie looks for what is new, in milliseconds. */
  get every(): number {
    return Math.max(1, this.all.get<number>("refreshSeconds", 3)) * 1000;
  }

  get claudePath(): string {
    return this.all.get("claudePath", "");
  }

  get looksInContainers(): boolean {
    return this.all.get("devContainers", true);
  }

  /** The projects someone chose. */
  get projects(): string[] {
    return readFolders(this.all.get("projects"), os.homedir());
  }

  setProjects(roots: string[]): Promise<void> {
    return this.set("projects", roots);
  }

  get theme(): Theme {
    return this.newTheme ?? readTheme(this.all.get("theme"));
  }

  /** Whoever presses the key quickly is ahead of the setting. Until it has caught up, the last press counts. */
  async setTheme(theme: Theme): Promise<void> {
    this.newTheme = theme;
    try {
      await this.set("theme", theme);
    } finally {
      if (this.newTheme === theme) this.newTheme = undefined;
    }
  }

  /** In days. 0 for never. */
  get archiveAfter(): number {
    return readDays(this.all.get("archiveAfterDays"));
  }

  setArchiveAfter(days: unknown): Promise<void> {
    return this.set("archiveAfterDays", readDays(days));
  }

  get isCalm(): boolean {
    return this.all.get("calm", true);
  }

  setCalm(isCalm: boolean): Promise<void> {
    return this.set("calm", isCalm);
  }

  get systemNotifications(): boolean {
    return this.all.get("systemNotifications", true);
  }

  setSystemNotifications(on: boolean): Promise<void> {
    return this.set("systemNotifications", on);
  }

  /** What the person chose for this project, or else for all of them. */
  notifyOf(root: string): Notify {
    return readNotify(this.all.get<Record<string, unknown>>("projectNotifications", {})[root], this.notifyForAll);
  }

  async setNotify(root: string, value: Notify): Promise<void> {
    const { [root]: _, ...others } = this.all.get<Record<string, unknown>>("projectNotifications", {});
    await this.set("projectNotifications", value === this.notifyForAll ? others : { ...others, [root]: value });
  }

  private get notifyForAll(): Notify {
    return readNotify(this.all.get("notifications"), "all");
  }
}
