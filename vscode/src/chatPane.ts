// Claude Code's chat on the right: which one it shows, and which one each project had on show the last time.

import * as fs from "node:fs";
import * as path from "node:path";
import * as vscode from "vscode";
import { childEnv } from "./claude.ts";
import { openChat, openChatBar } from "./layout.ts";
import { onShowNow, type OnShow } from "./onShow.ts";
import type { Parts } from "./parts.ts";
import { isBlank } from "./rows.ts";
import { lastWordIn } from "./transcripts.ts";
import { ancestorsOf, whereIs } from "./where.ts";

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
    const { chats, one, shared, stage, windows } = this.collie;
    const { here: root } = windows;
    if (!root || !(await openChatBar())) return;
    const last = await this.lastIn(root);
    const running = Object.entries(shared.state()?.entries ?? {}).filter(([, { agent }]) => agent.pid !== undefined);
    const find = (session: string) => running.find(([, e]) => e.agent.sessionId === session) ?? [];
    // Claude Code still has the chats that run in this window. Of others, it reads what is in the file.
    if (last === undefined || !this.opened.has(last) || !find(last).length) await stage.ways.waitForChat(root, last, PATIENCE_MS);
    for (const session of one.chatsIn(root, last)) {
      const move = shared.moveOf(session);
      if (move?.into && move.at >= (lastWordIn(chats.fileOf(root, session)) ?? 0)) continue;
      const [key, entry] = find(session);
      // A chat that runs somewhere else can't be here too.
      if (entry && !this.opened.has(session) && whereIs(entry.agent, await ancestorsOf(entry.agent), await windows.me(), []).in !== "chat") continue;
      await this.open(root, session, key);
      return;
    }
    await this.begin(root);
  }

  /** One that isn't running any more. */
  async showOld(session: string): Promise<void> {
    const { here } = this.collie.windows;
    if (!here || !(await openChatBar())) return;
    if (!this.opened.has(session)) await this.collie.stage.ways.waitForChat(here, session, PATIENCE_MS);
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
    this.hasStopped = false;
    this.onShow = { at: Date.now(), ...(key === undefined ? {} : { key }) };
  }

  hasOpened(session: string): boolean {
    return this.opened.has(session);
  }

  /**
   * Puts this into the box of the chat that is there. Claude Code's extension has no way to add to what someone has begun
   * to write in it, so this pastes. A chat that was opened only now isn't ready for that, but nobody has written in it yet.
   */
  async write(text: string, isJustOpened: boolean): Promise<void> {
    if (isJustOpened && this.session !== undefined) {
      await openChat(this.session, `${text}\n`);
      return;
    }
    const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
    const { clipboard } = vscode.env;
    const before = await clipboard.readText();
    // On lines of its own, whatever is there before and comes after.
    await clipboard.writeText(`\n${text}\n`);
    await this.focus();
    await pause(200);
    await vscode.commands.executeCommand("editor.action.clipboardPasteAction");
    await pause(300);
    await clipboard.writeText(before);
  }

  /** Brings the keyboard there. The project's files take it with them when they open. */
  async focus(): Promise<void> {
    await vscode.commands.executeCommand("claude-vscode.focus").then(undefined, () => {}); // without Claude Code's extension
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
    else void vscode.window.showInformationMessage("Open a folder first.");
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
      void vscode.window.showErrorMessage("Collie can't find Claude Code on this computer.");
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
