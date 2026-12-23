// Says when a chat needs the person, or has finished, unless they are looking at it.

import * as path from "node:path";
import * as vscode from "vscode";
import { waitingText } from "./agents.ts";
import type { EventKind } from "./ledger.ts";
import { appOf, clickedOn, MacNotifier, showPlain } from "./macNotifier.ts";
import type { Parts } from "./parts.ts";
import { isLabelOf } from "./projects.ts";
import type { Row } from "./rows.ts";
import { speaker } from "./shared.ts";
import { ancestorsOf, whereIs } from "./where.ts";

/** A notification later than this is no longer news. */
const NEWS_MS = 30_000;

export class Notifications {
  private readonly collie: Parts;
  private readonly mac: MacNotifier | undefined;

  /** `icon` is for Collie's own app on a Mac. */
  constructor(collie: Parts, icon: string) {
    this.collie = collie;
    const app = process.platform === "darwin" ? appOf(vscode.env.appRoot) : undefined;
    this.mac = app ? new MacNotifier(path.join(collie.storage, "notifier"), icon, collie.shared.clicked, app) : undefined;
  }

  /** Called after each reading. One window speaks for all of them. */
  async tell(): Promise<void> {
    const { chats, chatPane, log, settings, shared, windows } = this.collie;
    const all = windows.all();
    if (speaker(all)?.pid !== process.pid) return;

    for (const row of chats.rows) {
      const wanted = settings.notifyOf(row.root);
      if (wanted === "off") continue;
      const event = row.entry.event;
      if (!event || Date.now() - event.at > NEWS_MS) continue;
      if (row.bucket !== "needs" && row.bucket !== "finished") continue;
      if (wanted === "needsYou" && event.kind === "finished") continue;
      if (!shared.claim(row.key, event.at)) continue;
      const inFront = vscode.window.state.focused && (await this.isInFront(row));
      const onShow = vscode.window.state.focused && row.key === chatPane.onShow.key;
      log.info(`“${row.title}” (${row.key}): ${event.kind}${inFront || onShow ? ", but you are looking at it" : ""}`);
      if (inFront && row.bucket === "finished") chats.see([row]);
      // Which chat the side bar shows is partly a guess, so there the list still says that it finished.
      else if (!inFront && !onShow) await this.say(row, event.kind, all.some((w) => w.focused));
    }
  }

  private async say(row: Row, kind: EventKind, vscodeInFront: boolean): Promise<void> {
    const { chats, navigation, settings, shared } = this.collie;
    const what = { needs: waitingText(row.entry.agent), finished: "has finished", failed: "stopped with an error" }[kind];
    void vscode.window.showInformationMessage(`${row.project}: “${row.title}” ${what}.`, "Show Me").then((choice) => {
      if (choice) void navigation.open(chats.rows.find((r) => r.key === row.key) ?? row);
    });
    if (vscodeInFront || !settings.systemNotifications) return;
    shared.notified(row.key);
    await this.sayOnMac(row.project, `${row.title} ${what}`);
  }

  /** Goes to the chat of the Mac notification that was just clicked, if there is one. */
  async checkClick(now: number): Promise<void> {
    const { chats, navigation, setUp, shared } = this.collie;
    const notified = shared.takeClick(now);
    if (!notified) return;
    const row = clickedOn(notified, chats.shown);
    // Whoever has something to say comes first there.
    await (row ? navigation.open(row) : setUp.showPane());
  }

  /** False if it isn't from Collie's own app, so that a click on it doesn't lead back here. */
  private async sayOnMac(title: string, text: string): Promise<boolean> {
    if (process.platform !== "darwin") return false;
    const { log } = this.collie;
    try {
      if (!this.mac) throw new Error("this VS Code isn't a Mac app");
      await this.mac.show(title, text);
      return true;
    } catch (e) {
      log.warn(`No notification from Collie's own app: ${(e as Error).message}`);
      await showPlain(title, text).catch((e: Error) => log.warn(`No macOS notification: ${e.message}`));
      return false;
    }
  }

  async test(): Promise<void> {
    if (await this.sayOnMac("Collie", "This is how it looks when a chat is done.")) return;
    const go = "Show Log";
    const text = "Collie couldn't send this notification itself, so it came from Script Editor, and a click on it doesn't lead back here. Collie's log says why.";
    if ((await vscode.window.showWarningMessage(text, go)) === go) this.collie.log.show();
  }

  /** Is the person looking at this agent right now? */
  private async isInFront(row: Row): Promise<boolean> {
    const { navigation, windows } = this.collie;
    const terminal = vscode.window.activeTerminal;
    // That is still the one when another tab is in front of it.
    if (terminal && navigation.tabOf(row.key) === terminal) return isTabInSight(terminal);
    if (this.isOpenTab(row)) return true;
    const where = whereIs(row.entry.agent, await ancestorsOf(row.entry.agent), await windows.me(), []);
    return where.in === "terminal" && (await terminal?.processId) === where.shell;
  }

  /** Claude Code doesn't say which chat a tab holds, but the tab carries the chat's title, as the one for reading does. The side bar has none. */
  private isOpenTab(row: Row): boolean {
    const tab = vscode.window.tabGroups.activeTabGroup.activeTab;
    if (!(tab?.input instanceof vscode.TabInputWebview) || !/claude|collie\.reading/i.test(tab.input.viewType)) return false;
    const { container, name } = row.entry.agent;
    return container?.folder === this.collie.windows.place && [row.title, name ?? row.title].some((t) => isLabelOf(tab.label, t));
  }

  /** A finished chat is no longer news once its tab is in front. */
  seeOpenTab(): void {
    if (!vscode.window.state.focused) return;
    const { chats } = this.collie;
    const open = chats.rows.filter((r) => r.bucket === "finished" && this.isOpenTab(r));
    if (open.length) chats.see(open);
  }
}

function isTabInSight({ name }: vscode.Terminal): boolean {
  return vscode.window.tabGroups.all.some(({ activeTab }) => activeTab?.input instanceof vscode.TabInputTerminal && activeTab.label === name);
}
