// Collie's settings, as the person chose them. They can be typed by hand too, so each only counts for what it can be.

import * as os from "node:os";
import * as vscode from "vscode";
import { readFolders, readGroups, type Groups } from "./groups.ts";
import { readDays, readNotify, readSeconds, type Notify } from "./pane.ts";
import { readTheme, type Theme } from "./themes.ts";

/** What the switch in Collie's panel sets. */
export const REMIND_MIN = 10;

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
    return readSeconds(this.all.get("refreshSeconds")) * 1000;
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

  get groups(): Groups {
    return readGroups(this.all.get("groups"), os.homedir());
  }

  setGroups(groups: Groups): Promise<void> {
    return this.set("groups", groups);
  }

  get theme(): Theme {
    return this.newTheme ?? readTheme(this.all.get("theme"));
  }

  /** Whether someone chose one of Collie's own looks. */
  get hasOwnTheme(): boolean {
    return this.all.inspect("theme")?.globalValue !== undefined && this.theme !== "vscode";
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

  /** Whether Collie asks Claude Code how much of the plan is used. */
  get asksPlan(): boolean {
    return this.all.get("planUsage", true);
  }

  setAsksPlan(on: boolean): Promise<void> {
    return this.set("planUsage", on);
  }

  /** Whether a fresh chat compares finished work with what the person asked for. */
  get comparesWork(): boolean {
    return this.all.get("compareWork", true);
  }

  setComparesWork(on: boolean): Promise<void> {
    return this.set("compareWork", on);
  }

  /** In minutes. 0 for never. */
  get remindAfter(): number {
    return Math.max(0, Number(this.all.get("remindAfterMinutes")) || 0);
  }

  setReminds(on: boolean): Promise<void> {
    return this.set("remindAfterMinutes", on ? REMIND_MIN : 0);
  }

  /** Whether Claude reads once a week what the person keeps saying. */
  get findsLessons(): boolean {
    return this.all.get("findLessons", true);
  }

  setFindsLessons(on: boolean): Promise<void> {
    return this.set("findLessons", on);
  }

  /** Whether Claude reads the last month on the first of the next one. */
  get writesMonth(): boolean {
    return this.all.get("writeMonth", false);
  }

  setWritesMonth(on: boolean): Promise<void> {
    return this.set("writeMonth", on);
  }

  /** Whether the box for a new chat is always there, at the bottom of Collie's panel. */
  get hasLine(): boolean {
    return this.all.get("alwaysShowBox", false);
  }

  setHasLine(on: boolean): Promise<void> {
    return this.set("alwaysShowBox", on);
  }

  /** Whether the chats are sheep, with the dog and the field above the tabs. */
  get hasFlock(): boolean {
    return this.all.get("flock", true);
  }

  setHasFlock(on: boolean): Promise<void> {
    return this.set("flock", on);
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

  /** Whether there is a sound when a chat needs the person or has failed. */
  get playsSound(): boolean {
    return this.all.get("sound", true);
  }

  setPlaysSound(on: boolean): Promise<void> {
    return this.set("sound", on);
  }

  /** Whether the Mac stays awake while a chat is at work. */
  get keepsAwake(): boolean {
    return this.all.get("keepAwake", true);
  }

  setKeepsAwake(on: boolean): Promise<void> {
    return this.set("keepAwake", on);
  }

  /** What the person chose for this project, or else for all of them. */
  notifyOf(root: string): Notify {
    return readNotify(this.notifications[root], this.notifyForAll);
  }

  async setNotify(root: string, value: Notify): Promise<void> {
    const { [root]: _, ...others } = this.notifications;
    await this.set("projectNotifications", value === this.notifyForAll ? others : { ...others, [root]: value });
  }

  /** Those of single projects. */
  private get notifications(): Record<string, unknown> {
    return this.all.get<Record<string, unknown> | null>("projectNotifications") ?? {};
  }

  private get notifyForAll(): Notify {
    return readNotify(this.all.get("notifications"), "all");
  }
}
