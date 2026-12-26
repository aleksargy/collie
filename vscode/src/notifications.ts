// Says when a chat needs the person, or has finished, unless they are looking at it.

import * as path from "node:path";
import * as vscode from "vscode";
import { waitingText } from "./agents.ts";
import { sentenceOf } from "./asks.ts";
import type { EventKind } from "./ledger.ts";
import { appOf, clickedOn, MacNotifier, showPlain } from "./macNotifier.ts";
import { inform, warn } from "./messages.ts";
import type { Parts } from "./parts.ts";
import type { Row } from "./rows.ts";
import { speaker } from "./shared.ts";
import { lasting } from "./waits.ts";
import { find } from "./where.ts";

/** A notification later than this is no longer news. */
const NEWS_MS = 30_000;
const MOST_LATE_MS = 30 * 60_000;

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
    if (settings.remindAfter) await this.remind(settings.remindAfter * 60_000, all.some((w) => w.focused));
  }

  /** Once more, about a chat that has waited for so long without a look. */
  private async remind(after: number, vscodeInFront: boolean): Promise<void> {
    const { chatPane, chats, settings, shared } = this.collie;
    for (const row of chats.rows) {
      const { since } = row.entry;
      const wanted = settings.notifyOf(row.root);
      if (since === undefined || (row.bucket !== "needs" && row.bucket !== "finished")) continue;
      if (wanted === "off" || (wanted === "needsYou" && row.bucket === "finished" && !row.entry.failed)) continue;
      const late = Date.now() - since - after;
      // One that has waited since yesterday is no longer a reason to interrupt anyone.
      if (late < 0 || late > MOST_LATE_MS || row.key === chatPane.onShow.key) continue;
      if (shared.claim(`${row.key}-again`, since)) await this.say(row, row.bucket === "needs" ? "needs" : row.entry.failed ? "failed" : "finished", vscodeInFront, ` ${lasting(Date.now() - since)} ago`);
    }
  }

  /** A fresh chat has looked at its work. By now, that it finished is no longer news by itself. */
  async sayReviewed(row: Row): Promise<void> {
    const { chatPane, settings, shared, windows } = this.collie;
    const isOnShow = vscode.window.state.focused && row.key === chatPane.onShow.key;
    if (settings.notifyOf(row.root) !== "all" || isOnShow) return;
    if (row.entry.event) shared.claim(row.key, row.entry.event.at); // or it would be said twice
    await this.say(row, "finished", windows.all().some((w) => w.focused));
  }

  /** Collie itself is done with something. */
  async sayDone(title: string, text: string, show: () => void): Promise<void> {
    const go = "Show Me";
    void inform(`${title}: ${text}`, go).then((choice) => choice === go && show());
    if (!this.collie.windows.all().some((w) => w.focused) && this.collie.settings.systemNotifications) await this.sayOnMac(title, text);
  }

  /** `when` is for one that it says again. */
  private async say(row: Row, kind: EventKind, vscodeInFront: boolean, when = ""): Promise<void> {
    const { answers, asks, chats, navigation, settings, shared } = this.collie;
    const ask = kind === "needs" ? asks.of(row.entry.agent.sessionId)?.ask : undefined;
    const now = { needs: ask ? sentenceOf(ask) : waitingText(row.entry.agent), finished: "has finished", failed: "stopped with an error" }[kind];
    const what = !when ? now : kind === "needs" ? `still ${now}` : `${kind === "finished" ? "finished" : now}${when}, and you haven't looked at it`;
    const [allow, deny, show] = ["Allow", "Deny", "Show Me"];
    void inform(`${row.project}: “${row.title}” ${what}.`, ...(ask?.isWhole ? [allow, deny] : []), show).then((choice) => {
      if (choice === show) void navigation.open(chats.rows.find((r) => r.key === row.key) ?? row);
      // By now it can be another question.
      else if (choice && ask) void answers.reply(ask, choice === allow);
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
    if ((await warn(text, go)) === go) this.collie.log.show();
  }

  /** Is the person looking at this agent right now? */
  private async isInFront(row: Row): Promise<boolean> {
    const { chatPane, navigation, windows } = this.collie;
    const terminal = vscode.window.activeTerminal;
    // That is still the one when another tab is in front of it.
    if (terminal && navigation.tabOf(row.key) === terminal) return isTabInSight(terminal);
    if (chatPane.isOpenTab(row)) return true;
    const where = await find(row.entry.agent, await windows.me(), []);
    return where.in === "terminal" && (await terminal?.processId) === where.shell;
  }

  /** A finished chat is no longer news once its tab is in front. */
  seeOpenTab(): void {
    if (!vscode.window.state.focused) return;
    const { chatPane, chats } = this.collie;
    const open = chats.rows.filter((r) => r.bucket === "finished" && chatPane.isOpenTab(r));
    if (open.length) chats.see(open);
  }
}

function isTabInSight({ name }: vscode.Terminal): boolean {
  return vscode.window.tabGroups.all.some(({ activeTab }) => activeTab?.input instanceof vscode.TabInputTerminal && activeTab.label === name);
}
