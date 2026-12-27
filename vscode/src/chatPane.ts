// Claude Code's chat on the right: which one it shows, and which one each project had on show the last time.

import * as fs from "node:fs";
import * as path from "node:path";
import * as vscode from "vscode";
import { childEnv } from "./claude.ts";
import { focusChat, openChat, openChatBar } from "./layout.ts";
import { complain, inform } from "./messages.ts";
import { chatsToTry, onShowNow, type OnShow } from "./onShow.ts";
import type { Parts } from "./parts.ts";
import { isLabelOf } from "./projects.ts";
import { isBlank, type Row } from "./rows.ts";
import { lastWordIn, titleIn } from "./transcripts.ts";
import { find } from "./where.ts";

/** Claude Code reads an old chat, and once more this long after it has started its program. */
const READ_MS = 300;
/** Longer than this, nobody waits for that, or for a chat that is on its way out of a container. */
const PATIENCE_MS = 3000;

export class ChatPane {
  onShow: OnShow = { at: Date.now() };
  /** In Collie's window, the project whose chat is there. */
  root: string | undefined;
  /** The chat that Collie opened last. Someone may have gone to another one since. */
  session: string | undefined;
  /** The program of the chat that is there has ended, for example with its container. It starts again when the chat is opened. */
  hasStopped = false;
  /** False for a new chat that Claude hasn't answered in yet. Whatever is written in it is nowhere else. */
  hasBegun = true;
  private readonly collie: Parts;
  /** The chats that were opened in this window since it is there. */
  private readonly opened = new Set<string>();
  /** The old chat that Claude Code may still be reading. */
  private opening: { session: string; at: number } | undefined;
  /** What each project had on show when the person left it. */
  private readonly left = new Map<string, { onShow: OnShow; at: number }>();

  constructor(collie: Parts) {
    this.collie = collie;
  }

  /** Called whenever the chats were sorted. */
  follow(): void {
    const { chats, stage, windows } = this.collie;
    const root = stage.isHere ? this.root : windows.here;
    this.onShow = onShowNow(this.onShow, chats.all.filter((r) => r.root === root));
    this.hasBegun ||= chats.all.some((r) => r.key === this.onShow.key && !isBlank(r));
  }

  /** For when the person comes back to the project on show. */
  async remember(): Promise<void> {
    const { chats, memory } = this.collie;
    const row = chats.rows.find((r) => r.key === this.onShow.key && r.root === this.root);
    const session = row?.entry.agent.sessionId;
    if (session && memory.get(`chat:${row.root}`) !== session) await memory.update(`chat:${row.root}`, session);
  }

  /** Called when another project comes on show. */
  async leave(): Promise<void> {
    await this.remember();
    if (this.root !== undefined) this.left.set(this.root, { onShow: this.onShow, at: Date.now() });
    this.root = undefined;
    this.onShow = { at: Date.now() };
  }

  /** The chat that was on show when the person was last in the project. */
  private async lastIn(root: string): Promise<string | undefined> {
    const { chats, memory, one, shared } = this.collie;
    const left = this.left.get(root);
    if (left) {
      // One that they started right before they went may not be in the list yet.
      const readAt = shared.state()?.polledAt ?? 0;
      if (one.begunAt > left.onShow.at && readAt < left.at) await chats.read(0);
      const { key } = onShowNow(left.onShow, chats.all.filter((r) => r.root === root && r.entry.agent.startedAt <= left.at && !isBlank(r)));
      const session = chats.all.find((r) => r.key === key)?.entry.agent.sessionId;
      if (session) return session;
    }
    return memory.get<string>(`chat:${root}`);
  }

  /** The chat that was on show when the person was last in this project, or else the newest one, or a new one. */
  async showLast(): Promise<void> {
    const { chats, one, runs, shared, stage, windows } = this.collie;
    const { here: root } = windows;
    if (!root || !(await openChatBar())) return;
    const last = await this.lastIn(root);
    const running = Object.entries(shared.state()?.entries ?? {}).filter(([, { agent }]) => agent.pid !== undefined);
    const entryOf = (session: string) => running.find(([, e]) => e.agent.sessionId === session) ?? [];
    const isHere = async (session: string) => {
      const [, entry] = entryOf(session);
      return entry !== undefined && (this.opened.has(session) || (await find(entry.agent, await windows.me(), windows.all())).in === "chat");
    };
    const known = last === undefined ? undefined : { session: last, isHere: await isHere(last) };
    // Claude Code still has the chats that run in this window. Of others, it reads what is in the file.
    if (!known?.isHere) await stage.ways.waitForChat(root, last, PATIENCE_MS, runs.get(last)?.endedAt);
    for (const session of chatsToTry(known, one.chatsIn(root, last), (s) => this.isInTab(root, s))) {
      const move = shared.moveOf(session);
      if (move?.into && move.at >= (lastWordIn(chats.fileOf(root, session)) ?? 0)) continue;
      const [key, entry] = entryOf(session);
      // A chat that runs somewhere else can't be here too, and neither can one that Collie runs.
      if (runs.isAtWork(session) || (entry && !(await isHere(session)))) continue;
      await this.open(root, session, key);
      return;
    }
    await this.begin(root);
  }

  // Chats in tabs. Claude Code doesn't say which one a tab holds, but the tab carries the chat's title.

  isInTab(root: string, session: string): boolean {
    const { chats } = this.collie;
    const row = chats.all.find((r) => r.entry.agent.sessionId === session);
    const titles = row ? titlesOf(row) : [titleIn(chats.fileOf(root, session))];
    return vscode.window.tabGroups.all.some((g) => g.tabs.some((t) => isTabOf(t, titles)));
  }

  /** Whether the person is looking at the chat's tab. That can be the one for reading, too. */
  isOpenTab(row: Row): boolean {
    const { stage, windows } = this.collie;
    const tab = vscode.window.tabGroups.activeTabGroup.activeTab;
    return tab !== undefined && (stage.isHere || row.entry.agent.container?.folder === windows.place) && isTabOf(tab, titlesOf(row), /claude|collie\.reading/i);
  }

  /** One that isn't running any more. */
  async showOld(session: string): Promise<void> {
    const { runs, stage, windows } = this.collie;
    const { here } = windows;
    if (!here || !(await openChatBar())) return;
    if (!this.opened.has(session)) await stage.ways.waitForChat(here, session, PATIENCE_MS, runs.get(session)?.endedAt);
    await this.open(here, session);
  }

  /** `key` is that of the chat's row, if it is running. */
  private async open(root: string, session: string, key?: string): Promise<void> {
    const isNews = key === undefined && (this.hasStopped || !this.opened.has(session));
    this.opening = isNews ? { session, at: Date.now() } : undefined;
    if (!(await openChat(session))) return;
    this.opened.add(session);
    this.isNow(root, session, key);
    await this.collie.memory.update(`chat:${root}`, session);
  }

  private isNow(root: string | undefined, session?: string, key?: string): void {
    this.root = root;
    this.session = session;
    this.collie.reading.leave(session); // it is here now
    this.hasStopped = false;
    this.hasBegun = session !== undefined;
    this.onShow = { at: Date.now(), ...(key === undefined ? {} : { key }) };
  }

  hasOpened(session: string): boolean {
    return this.opened.has(session);
  }

  /**
   * Puts this into the box of the chat that is there. Claude Code's extension has no way to add to what someone has begun
   * to write in it, so this pastes. A chat that was opened only now isn't ready for that, but nobody has written in it yet.
   * False if `isWanted` said no before it was there.
   */
  async write(text: string, isJustOpened: boolean, isWanted: () => boolean): Promise<boolean> {
    if (isJustOpened && this.session !== undefined) return openChat(this.session, `${text}\n`);
    const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
    const { clipboard } = vscode.env;
    const before = await clipboard.readText();
    // On lines of its own, whatever is there before and comes after.
    await clipboard.writeText(`\n${text}\n`);
    try {
      await this.focus();
      await pause(200);
      if (!isWanted()) return false;
      await vscode.commands.executeCommand("editor.action.clipboardPasteAction");
      await pause(300);
      return true;
    } finally {
      await clipboard.writeText(before);
    }
  }

  /** Brings the keyboard there. */
  async focus(): Promise<void> {
    await focusChat();
  }

  /** Resolves once Claude Code has read the old chat that was opened last. */
  async hasRead(): Promise<void> {
    const { opening } = this;
    if (!opening) return;
    for (;;) {
      const startedAt = this.collie.one.resumedAt(opening.session) ?? 0;
      const readAt = startedAt >= opening.at ? startedAt + READ_MS : Infinity;
      const left = Math.min(readAt, opening.at + PATIENCE_MS) - Date.now();
      if (left <= 0) break;
      await new Promise((done) => setTimeout(done, Math.min(left, 50)));
    }
    this.opening = undefined;
  }

  /** One that runs in this window. False without Claude Code's extension. */
  async showRunning(key: string, session: string): Promise<boolean> {
    if (!(await openChat(session))) return false;
    this.isNow(this.collie.windows.here, session, key);
    return true;
  }

  /** A new chat in this window's project. */
  async startNew(): Promise<void> {
    if (await openChatBar()) return this.begin(this.collie.windows.here);
    const folder = vscode.workspace.workspaceFolders?.at(this.collie.stage.isHere ? 1 : 0)?.uri;
    if (folder) this.runInTab(`Claude: ${path.basename(folder.path)}`, folder, [])?.show();
    else void inform("Open a folder first.");
  }

  private async begin(root: string | undefined): Promise<void> {
    this.isNow(root);
    await vscode.commands.executeCommand("claude-vscode.newConversation");
  }

  /** Claude Code in a tab with its terminal look: for background chats, and for those without its extension. */
  runInTab(name: string, folder: vscode.Uri, args: string[]): vscode.Terminal | undefined {
    const { claudeCode, stage, windows } = this.collie;
    const look = {
      name,
      iconPath: new vscode.ThemeIcon("hubot"),
      location: { viewColumn: vscode.ViewColumn.Active },
      // After a restart, VS Code would bring the tab back with an empty shell in it.
      isTransient: true,
    };
    if (windows.place !== undefined) {
      // Terminals in this window run in the container, where only a shell knows the way to claude.
      const terminal = vscode.window.createTerminal({ ...look, ...(folder.scheme === "file" ? {} : { cwd: folder }) });
      terminal.sendText(["claude", ...args.map((a) => a.replace(/[^\w-]/g, ""))].join(" "));
      return terminal;
    }
    const [docker, ...inside] = stage.claudeInside() ?? [];
    if (docker) return vscode.window.createTerminal({ ...look, shellPath: docker, shellArgs: [...inside, ...args] });
    const claude = claudeCode.find();
    if (!claude) {
      void complain("Collie can't find Claude Code on this computer.");
      return undefined;
    }
    return vscode.window.createTerminal({
      ...look,
      shellPath: claude,
      shellArgs: args,
      env: { PATH: childEnv().PATH ?? null },
      ...(fs.existsSync(folder.fsPath) ? { cwd: folder } : {}),
    });
  }
}

const titlesOf = ({ title, entry }: Row) => [title, entry.agent.name ?? title];

function isTabOf({ input, label }: vscode.Tab, titles: string[], type = /claude/i): boolean {
  return input instanceof vscode.TabInputWebview && type.test(input.viewType) && titles.some((t) => isLabelOf(label, t));
}
