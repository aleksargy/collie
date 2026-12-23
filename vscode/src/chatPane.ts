// Claude Code's chat on the right: which one it shows, and which one each project had on show the last time.

import * as fs from "node:fs";
import * as path from "node:path";
import * as vscode from "vscode";
import { childEnv } from "./claude.ts";
import { openChat, openChatBar } from "./layout.ts";
import { onShowNow, type OnShow } from "./onShow.ts";
import type { Parts } from "./parts.ts";
import { lastWordIn } from "./transcripts.ts";
import { ancestorsOf, whereIs } from "./where.ts";

export class ChatPane {
  onShow: OnShow = { at: Date.now() };
  private readonly collie: Parts;
  /** The chats that were opened in this window since it is there. */
  private readonly opened = new Set<string>();

  constructor(collie: Parts) {
    this.collie = collie;
  }

  /** Called whenever the chats were sorted. */
  follow(): void {
    this.onShow = onShowNow(this.onShow, this.collie.chats.all.filter((r) => r.root === this.collie.windows.here));
  }

  /** For when the person comes back to the project on show. */
  async remember(): Promise<void> {
    const { chats, memory, windows } = this.collie;
    const row = chats.rows.find((r) => r.key === this.onShow.key && r.root === windows.here);
    const session = row?.entry.agent.sessionId;
    if (session && memory.get(`chat:${row.root}`) !== session) await memory.update(`chat:${row.root}`, session);
  }

  /** The chat that was on show when the person was last in this project, or else the newest one, or a new one. */
  async showLast(): Promise<void> {
    const { chats, memory, one, shared, stage, windows } = this.collie;
    const { here } = windows;
    if (!here || !(await openChatBar())) return;
    const last = memory.get<string>(`chat:${here}`);
    const running = Object.entries(shared.state()?.entries ?? {}).filter(([, { agent }]) => agent.pid !== undefined);
    const find = (session: string) => running.find(([, e]) => e.agent.sessionId === session) ?? [];
    // Claude Code still has the chats that run in this window. Of others, it reads what is in the file.
    if (last === undefined || !this.opened.has(last) || !find(last).length) await stage.waitForChat(here, last);
    this.onShow = { at: Date.now() };
    for (const session of one.chatsIn(here, last)) {
      const move = shared.moveOf(session);
      if (move?.into && move.at >= (lastWordIn(chats.fileOf(here, session)) ?? 0)) continue;
      const [key, entry] = find(session);
      // A chat that runs somewhere else can't be here too.
      if (entry && !this.opened.has(session) && whereIs(entry.agent, await ancestorsOf(entry.agent), await windows.me(), []).in !== "chat") continue;
      await this.open(here, session, key);
      return;
    }
    await vscode.commands.executeCommand("claude-vscode.newConversation");
  }

  /** One that isn't running any more. */
  async showOld(session: string): Promise<void> {
    const { here } = this.collie.windows;
    if (!here || !(await openChatBar())) return;
    if (!this.opened.has(session)) await this.collie.stage.waitForChat(here, session);
    await this.open(here, session);
  }

  /** `key` is that of the chat's row, if it is running. */
  private async open(root: string, session: string, key?: string): Promise<void> {
    if (!(await openChat(session))) return;
    this.opened.add(session);
    this.onShow = { at: Date.now(), ...(key === undefined ? {} : { key }) };
    await this.collie.memory.update(`chat:${root}`, session);
  }

  /** One that runs in this window. False without Claude Code's extension. */
  async showRunning(key: string, session: string): Promise<boolean> {
    if (!(await openChat(session))) return false;
    this.onShow = { key, at: Date.now() };
    return true;
  }

  /** A new chat in this window's project. */
  async startNew(): Promise<void> {
    if (await openChatBar()) {
      await vscode.commands.executeCommand("claude-vscode.newConversation");
      return;
    }
    const folder = vscode.workspace.workspaceFolders?.at(this.collie.stage.isHere ? 1 : 0)?.uri;
    if (folder) this.runInTab(`Claude: ${path.basename(folder.path)}`, folder, [])?.show();
    else void vscode.window.showInformationMessage("Open a folder first.");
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
