// Says when a chat needs the person, or has finished, unless they are looking at it. On a Mac, that is a notification of
// the Mac, wherever they are. In the corner of VS Code it only says so where the Mac can't. Once the person has dealt
// with what a Mac notification was about, Collie takes it away again.

import * as path from "node:path";
import * as vscode from "vscode";
import { waitingText } from "./agents.ts";
import type { EventKind } from "./ledger.ts";
import { appOf, clickedOn, MacNotifier, NotAllowed, openSystemSettings, playSound, showPlain } from "./macNotifier.ts";
import { inform, warn } from "./messages.ts";
import { cut, dealtWith, noticeOf, shortOf, type Told } from "./notice.ts";
import type { Parts } from "./parts.ts";
import type { Row } from "./rows.ts";
import { speaker } from "./shared.ts";
import { lasting } from "./waits.ts";
import { find } from "./where.ts";

/** A notification later than this is no longer news. */
const NEWS_MS = 30_000;
const MOST_LATE_MS = 30 * 60_000;
/** Of why a chat stopped. The rest is in the chat. */
const LONGEST_WHY = 120;

export class Notifications {
  private readonly collie: Parts;
  private readonly mac: MacNotifier | undefined;
  /** What a click on a notification about Collie's own work shows, by its key. */
  private readonly shows = new Map<string, () => void>();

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
      else if (!inFront && !onShow) this.say(row, event.kind).catch((e) => this.collie.failed(e));
    }
    if (settings.remindAfter) this.remind(settings.remindAfter * 60_000);
    this.clear(true);
  }

  /**
   * Takes the Mac's notifications away that are about something the person has dealt with: a question that has its
   * answer, a chat that they opened or ticked off. `isRead`: the list of chats has just been read.
   */
  clear(isRead = false): void {
    const { chats, log, shared, windows } = this.collie;
    if (!this.mac || !chats.isKnown) return;
    const told = shared.told;
    if ((!told.length && !isRead) || speaker(windows.all())?.pid !== process.pid) return;
    const open = chats.rows.filter((r) => r.bucket === "needs" || r.bucket === "finished").map(toldOf);
    const mine = dealtWith(told, open);
    // An older Collie left its notifications there, and kept no list of them. So this tries the chats it knows, once.
    const old = isRead && shared.hasOldNotifications() ? dealtWith([], open, chats.known.map((r) => r.key)).filter((key) => !mine.includes(key)) : [];
    if (!mine.length && !old.length) return;
    shared.told = told.filter(({ key }) => !mine.includes(key));
    const about = mine.length === 1 ? "a chat" : `${mine.length} chats`;
    this.mac.remove([...mine, ...old]).then(
      () => mine.length && log.info(`Took away the Mac's notification about ${about} that you have dealt with.`),
      (e: Error) => log.warn(`Couldn't take the Mac's notifications away: ${e.message}`),
    );
  }

  /** Once more, about a chat that has waited for so long without a look. */
  private remind(after: number): void {
    const { chatPane, chats, settings, shared } = this.collie;
    for (const row of chats.rows) {
      const { since } = row.entry;
      const wanted = settings.notifyOf(row.root);
      if (since === undefined || (row.bucket !== "needs" && row.bucket !== "finished")) continue;
      if (wanted === "off" || (wanted === "needsYou" && row.bucket === "finished" && !row.entry.failed)) continue;
      const late = Date.now() - since - after;
      // One that has waited since yesterday is no longer a reason to interrupt anyone.
      if (late < 0 || late > MOST_LATE_MS || row.key === chatPane.onShow.key) continue;
      if (!shared.claim(`${row.key}-again`, since)) continue;
      const kind = row.bucket === "needs" ? "needs" : row.entry.failed ? "failed" : "finished";
      this.say(row, kind, ` ${lasting(Date.now() - since)} ago`).catch((e) => this.collie.failed(e));
    }
  }

  /** A fresh chat has looked at its work. By now, that it finished is no longer news by itself. */
  async sayReviewed(row: Row): Promise<void> {
    const { chatPane, settings, shared } = this.collie;
    const isOnShow = vscode.window.state.focused && row.key === chatPane.onShow.key;
    if (settings.notifyOf(row.root) !== "all" || isOnShow) return;
    if (row.entry.event) shared.claim(row.key, row.entry.event.at); // or it would be said twice
    await this.say(row, "finished");
  }

  /** Collie itself is done with something. */
  async sayDone(title: string, text: string, show: () => void): Promise<void> {
    this.shows.set(title, show);
    if (await this.sayOnMac(title, title, text)) return;
    const go = "Show Me";
    void inform(`${title}: ${text}`, go).then((choice) => choice === go && show());
  }

  /** `when` is for one that it says again. On a Mac, it takes until the notification is there, so nobody waits for this. */
  private async say(row: Row, kind: EventKind, when = ""): Promise<void> {
    const { answers, asks, chats, handoffs, navigation, settings, shared } = this.collie;
    const ask = kind === "needs" ? asks.of(row.entry.agent.sessionId)?.ask : undefined;
    const now = { needs: ask ? shortOf(ask) : waitingText(row.entry.agent), finished: "has finished", failed: "stopped with an error" }[kind];
    const why = kind === "failed" ? handoffs.problemOf(row.entry.agent.sessionId) : undefined;
    const what = !when ? now : kind === "needs" ? `still ${now}` : `${kind === "finished" ? "finished" : now}${when}, and you haven't looked at it`;
    const text = why ? `${what}: ${cut(why, LONGEST_WHY)}` : what;
    // Noted before it is there: whoever looks for what to take away must not take this one for the last one about the chat.
    if (this.mac && settings.systemNotifications) shared.told = [...shared.told, toldOf(row)];
    if (await this.sayOnMac(row.key, row.project, noticeOf(row.title, text), kind !== "finished")) return;
    const [allow, deny, show] = ["Allow", "Deny", "Show Me"];
    void inform(`${row.project}: “${row.title}” ${text}${why ? "" : "."}`, ...(ask?.isWhole ? [allow, deny] : []), show).then((choice) => {
      if (choice === show) void navigation.open(chats.rows.find((r) => r.key === row.key) ?? row);
      // By now it can be another question.
      else if (choice && ask) void answers.reply(ask, choice === allow);
    });
  }

  /** Goes to the chat of the Mac notification that was just clicked, if there is one. */
  async checkClick(now: number): Promise<void> {
    const { chats, navigation, setUp, shared } = this.collie;
    const notified = shared.takeClick(now);
    if (!notified) return;
    const show = notified.length === 1 ? this.shows.get(notified[0]!) : undefined;
    if (show) return show();
    const row = clickedOn(notified, chats.shown);
    // Whoever has something to say comes first there.
    await (row ? navigation.open(row) : setUp.showPane());
  }

  /**
   * `key` is what a click on it leads to. If it `isUrgent`, it can come with a sound. False if it doesn't show up under
   * Collie's own name, so that VS Code has to say it.
   */
  private async sayOnMac(key: string, title: string, text: string, isUrgent = false): Promise<boolean> {
    if (process.platform !== "darwin") return false;
    const { log, settings, windows } = this.collie;
    if (settings.systemNotifications) {
      try {
        await this.showOnMac(key, title, text, isUrgent);
        return true;
      } catch (e) {
        log.warn(`No notification from Collie's own app: ${(e as Error).message}`);
        // Whoever is in another app doesn't see what VS Code says. But a no to Collie isn't a yes to Script Editor.
        const isUnseen = !(e instanceof NotAllowed) && !windows.all().some((w) => w.focused);
        if (isUnseen) await showPlain(title, text).catch((e: Error) => log.warn(`No macOS notification: ${e.message}`));
      }
    }
    if (isUrgent && settings.playsSound) await playSound().catch((e: Error) => log.warn(`No sound: ${e.message}`));
    return false;
  }

  private async showOnMac(key: string, title: string, text: string, isUrgent: boolean): Promise<void> {
    if (!this.mac) throw new Error("this VS Code isn't a Mac app");
    this.collie.shared.notified(key, Date.now());
    await this.mac.show(key, title, text, isUrgent && this.collie.settings.playsSound);
  }

  async test(): Promise<void> {
    try {
      await this.showOnMac("test", "Collie", "This is how it looks when a chat needs you.", true);
    } catch (e) {
      this.collie.log.warn(`No notification from Collie's own app: ${(e as Error).message}`);
      if (e instanceof NotAllowed) {
        const go = "Open System Settings";
        const text = "macOS doesn't show Collie's notifications, so VS Code tells you in this corner instead. You can allow them in System Settings, under Notifications and then Collie.";
        if ((await warn(text, go)) === go) await openSystemSettings();
        return;
      }
      const go = "Show Log";
      const text = "Collie couldn't send a notification of the Mac, so VS Code tells you in this corner instead. Collie's log says why.";
      if ((await warn(text, go)) === go) this.collie.log.show();
    }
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

/** What a notification about the chat says is so since then. */
const toldOf = ({ key, entry }: Row): Told => ({ key, since: entry.since ?? 0 });

function isTabInSight({ name }: vscode.Terminal): boolean {
  return vscode.window.tabGroups.all.some(({ activeTab }) => activeTab?.input instanceof vscode.TabInputTerminal && activeTab.label === name);
}
