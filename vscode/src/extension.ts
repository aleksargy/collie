import { execFile } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import * as vscode from "vscode";
import { waitingText } from "./agents.ts";
import { childEnv, findClaude, listAgents } from "./claude.ts";
import { step, type EventKind } from "./ledger.ts";
import { oneWindow } from "./oneWindow.ts";
import { isInside } from "./projects.ts";
import { Shared, speaker, type Win } from "./shared.ts";
import { AgentsView, toRow, type Row } from "./view.ts";
import { ancestorsOf, whereIs } from "./where.ts";

const CLAUDE_CODE = "anthropic.claude-code";
/** A notification later than this is no longer news. */
const NEWS_MS = 30_000;
/** One failed reading shouldn't empty the list. */
const HICCUP_MS = 30_000;

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  const collie = new Collie(context);
  context.subscriptions.push(collie);
  await collie.tick();
  // VS Code adds a new Explorer section folded up at the bottom, where nobody would find it.
  if (!context.globalState.get("introduced")) {
    await context.globalState.update("introduced", true);
    await vscode.commands.executeCommand("collie.agents.focus");
  }
}

class Collie implements vscode.Disposable {
  private readonly log = vscode.window.createOutputChannel("Collie", { log: true });
  private readonly shared: Shared;
  private readonly view = new AgentsView();
  private readonly tree: vscode.TreeView<unknown>;
  private readonly bar = vscode.window.createStatusBarItem("collie.status", vscode.StatusBarAlignment.Left, 50);
  private readonly attached = new Map<string, vscode.Terminal>();
  private readonly disposables: vscode.Disposable[] = [];
  private rows: Row[] = [];
  private timer: NodeJS.Timeout | undefined;
  private ticking = false;
  private gone = false;
  private lastProblem = "";

  constructor(context: vscode.ExtensionContext) {
    this.shared = new Shared(context.globalStorageUri.fsPath);
    this.tree = vscode.window.createTreeView("collie.agents", { treeDataProvider: this.view });
    this.bar.name = "Collie";
    this.bar.command = "collie.agents.focus";

    // The list hands over the row as it was last drawn. Its process may have changed since.
    const latest = (row?: Row) => this.rows.find((r) => r.key === row?.key) ?? row;
    const on = (id: string, run: (row: Row) => unknown) =>
      vscode.commands.registerCommand(id, (row?: Row) => run(latest(row)!));
    this.disposables.push(
      this.log,
      this.tree,
      this.bar,
      on("collie.open", (row) => this.open(row)),
      vscode.commands.registerCommand("collie.startAgent", () => this.startAgent()),
      vscode.commands.registerCommand("collie.startAgentHere", (folder: vscode.Uri) => this.startAgent(folder)),
      on("collie.markSeen", (row) => this.see([row])),
      on("collie.markAllSeen", () => this.see(this.rows.filter((r) => r.bucket === "finished"))),
      on("collie.addFolder", (row) => this.addFolder(row)),
      on("collie.oneWindow", () => oneWindow(this.knownProjects())),
      on("collie.refresh", () => this.tick(true)),
      on("collie.showLog", () => this.log.show()),
      vscode.window.onDidChangeWindowState(() => {
        void this.writeWindow();
        this.checkInbox();
      }),
      vscode.window.onDidOpenTerminal(() => void this.writeWindow()),
      vscode.window.onDidCloseTerminal(() => void this.writeWindow()),
    );
    const inbox = fs.watch(this.shared.inbox, () => this.checkInbox());
    this.disposables.push({ dispose: () => inbox.close() });
  }

  dispose(): void {
    this.gone = true;
    clearTimeout(this.timer);
    this.shared.removeWindow(process.pid);
    for (const d of this.disposables) d.dispose();
  }

  private get config() {
    return vscode.workspace.getConfiguration("collie");
  }

  /** One round: read the list, show it, say what's new. */
  async tick(now = false): Promise<void> {
    if (this.ticking || this.gone) return;
    this.ticking = true;
    clearTimeout(this.timer);
    const every = Math.max(1, this.config.get<number>("refreshSeconds", 3)) * 1000;
    try {
      await this.writeWindow();
      const age = Date.now() - (this.shared.state()?.polledAt ?? 0);
      const status = now || age > every * 0.8 ? await this.poll() : "ok";
      if (status) void vscode.commands.executeCommand("setContext", "collie.status", status);
      const recent = Date.now() - (this.shared.state()?.polledAt ?? 0) < HICCUP_MS;
      this.render(status === "ok" || status === undefined || (status === "error" && recent));
      await this.notify();
      this.checkInbox();
    } catch (e) {
      this.log.error(e as Error);
    } finally {
      this.ticking = false;
      if (!this.gone) this.timer = setTimeout(() => void this.tick(), every);
    }
  }

  private claude(): string | undefined {
    return findClaude(this.config.get("claudePath", ""), vscode.extensions.getExtension(CLAUDE_CODE)?.extensionPath);
  }

  /** Undefined when another window is already asking. */
  private async poll(): Promise<"ok" | "noClaude" | "error" | undefined> {
    const claude = this.claude();
    if (!claude) {
      this.problem("Can't find claude. Looked in the PATH, the usual folders and the Claude Code extension.");
      return "noClaude";
    }
    let status: "ok" | "error" | undefined;
    await this.shared.locked(async () => {
      try {
        const agents = await listAgents(claude);
        const state = step(this.shared.state(), agents, Date.now());
        this.shared.writeState(state);
        this.shared.tidy(Date.now(), new Set(Object.keys(state.entries)));
        if (this.lastProblem !== "") this.log.info("Working again.");
        this.lastProblem = "";
        status = "ok";
      } catch (e) {
        this.problem(`${claude}: ${(e as Error).message}`);
        status = "error";
      }
    });
    return status;
  }

  private problem(text: string): void {
    if (text !== this.lastProblem) this.log.error(text);
    this.lastProblem = text;
  }

  private render(ok: boolean): void {
    const entries = ok ? (this.shared.state()?.entries ?? {}) : {};
    this.rows = Object.entries(entries).map(([key, e]) => toRow(key, e, this.shared.seenAt(key)));
    this.view.show(this.rows);

    const count = (bucket: Row["bucket"]) => this.rows.filter((r) => r.bucket === bucket).length;
    const [needs, finished, working] = [count("needs"), count("finished"), count("working")];
    void vscode.commands.executeCommand("setContext", "collie.hasFinished", finished > 0);
    this.tree.badge = needs ? { value: needs, tooltip: needs === 1 ? "1 agent needs you" : `${needs} agents need you` } : undefined;

    const parts = [
      needs && `$(bell-dot) ${needs} ${needs === 1 ? "needs" : "need"} you`,
      finished && `$(pass) ${finished} finished`,
      working && `$(sync) ${working} working`,
    ].filter(Boolean);
    this.bar.text = parts.length ? parts.join("  ") : "$(circle-outline) No agents working";
    this.bar.tooltip = "Show the list of agents";
    this.bar.backgroundColor = needs ? new vscode.ThemeColor("statusBarItem.warningBackground") : undefined;
    if (ok) this.bar.show();
    else this.bar.hide();
  }

  // Notifications

  private async notify(): Promise<void> {
    const wanted = this.config.get<string>("notifications", "all");
    const windows = this.shared.windows(Date.now());
    if (wanted === "off" || speaker(windows)?.pid !== process.pid) return;

    for (const row of this.rows) {
      const event = row.entry.event;
      if (!event || Date.now() - event.at > NEWS_MS) continue;
      if (row.bucket !== "needs" && row.bucket !== "finished") continue;
      if (wanted === "needsYou" && event.kind === "finished") continue;
      if (!this.shared.claim(row.key, event.at)) continue;
      if (vscode.window.state.focused && (await this.isInFront(row))) {
        if (row.bucket === "finished") this.see([row]);
        continue;
      }
      this.say(row, event.kind, windows.some((w) => w.focused));
    }
  }

  private say(row: Row, kind: EventKind, vscodeInFront: boolean): void {
    const what = { needs: waitingText(row.entry.agent), finished: "has finished", failed: "stopped with an error" }[kind];
    void vscode.window.showInformationMessage(`${row.project}: “${row.title}” ${what}.`, "Show Me").then((choice) => {
      if (choice) void vscode.commands.executeCommand("collie.open", row);
    });
    if (vscodeInFront || process.platform !== "darwin" || !this.config.get("systemNotifications", true)) return;
    // The text goes in as arguments, never as part of the script.
    const script = ["on run argv", "display notification (item 2 of argv) with title (item 1 of argv)", "end run"];
    execFile("/usr/bin/osascript", [...script.flatMap((l) => ["-e", l]), row.project, `${row.title} ${what}`], (error) => {
      if (error) this.log.warn(`No macOS notification: ${error.message}`);
    });
  }

  /** Is the person looking at this agent right now? A chat tab doesn't say whose it is, so that part is a guess. */
  private async isInFront(row: Row): Promise<boolean> {
    const mine = this.attached.get(row.key);
    if (mine && vscode.window.activeTerminal === mine) return true;
    const where = whereIs(row.entry.agent, await ancestorsOf(row.entry.agent.pid), await this.me(), []);
    if (where.in === "terminal") return (await vscode.window.activeTerminal?.processId) === where.shell;
    if (where.in !== "chat") return false;
    const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
    if (!(input instanceof vscode.TabInputWebview) || !/claude/i.test(input.viewType)) return false;
    const claudeTabs = vscode.window.tabGroups.all
      .flatMap((g) => g.tabs)
      .filter((t) => t.input instanceof vscode.TabInputWebview && /claude/i.test(t.input.viewType));
    return claudeTabs.length === 1;
  }

  private see(rows: Row[]): void {
    for (const r of rows) this.shared.markSeen(r.key, Date.now());
    this.render(true);
  }

  // Going to an agent

  private async open(row: Row): Promise<void> {
    if (row.bucket === "finished") this.see([row]);
    const { agent } = row.entry;
    const me = await this.me();
    const where = whereIs(agent, await ancestorsOf(agent.pid), me, this.shared.windows(Date.now()));
    this.log.info(`Going to “${row.title}” (${row.key}), found in: ${where.in}`);

    switch (where.in) {
      case "background":
        this.attach(row, where.id);
        break;
      case "terminal":
        for (const t of vscode.window.terminals) if ((await t.processId) === where.shell) t.show();
        break;
      case "chat": {
        // https://code.claude.com/docs/en/vs-code-settings.md#launch-a-vs-code-tab-from-other-tools
        const query = `session=${encodeURIComponent(agent.sessionId ?? "")}`;
        await vscode.env.openExternal(vscode.Uri.from({ scheme: vscode.env.uriScheme, authority: CLAUDE_CODE, path: "/open", query }));
        break;
      }
      case "window":
        await this.goToWindow(row, where.window);
        return;
      case "outside": {
        const add = "Add the Project Here";
        const inside = this.isHere(row);
        const text = `“${row.title}” runs in a terminal outside VS Code, in ${agent.cwd}.`;
        const choice = await vscode.window.showInformationMessage(text, ...(inside ? [] : [add]));
        if (choice === add) await this.addFolder(row);
        break;
      }
    }
    this.revealFolder(row);
  }

  private attach(row: Row, id: string): void {
    let terminal = this.attached.get(row.key);
    if (!terminal || terminal.exitStatus !== undefined) {
      terminal = this.runClaude(row.title, row.entry.agent.cwd, ["attach", id]);
      if (terminal) this.attached.set(row.key, terminal);
    }
    terminal?.show();
  }

  /**
   * A new agent, in a tab beside the files. The Claude Code panel starts every chat in the window's first
   * folder (https://github.com/anthropics/claude-code/issues/104879), so it can't do this for the others.
   */
  private async startAgent(folder?: vscode.Uri): Promise<void> {
    const pick = async () => {
      const folders = vscode.workspace.workspaceFolders ?? [];
      if (folders.length < 2) return folders[0]?.uri;
      return (await vscode.window.showWorkspaceFolderPick({ placeHolder: "Which project should Claude work in?" }))?.uri;
    };
    const uri = folder ?? (await pick());
    if (uri) this.runClaude(`Claude: ${path.basename(uri.fsPath)}`, uri.fsPath, [])?.show();
    else if (!vscode.workspace.workspaceFolders?.length) void vscode.window.showInformationMessage("Open a folder first.");
  }

  private runClaude(name: string, cwd: string, args: string[]): vscode.Terminal | undefined {
    const claude = this.claude();
    if (!claude) {
      void vscode.window.showErrorMessage("Collie can't find Claude Code on this computer.");
      return undefined;
    }
    return vscode.window.createTerminal({
      name,
      shellPath: claude,
      shellArgs: args,
      env: { PATH: childEnv().PATH ?? null },
      iconPath: new vscode.ThemeIcon("hubot"),
      location: vscode.TerminalLocation.Editor,
      ...(fs.existsSync(cwd) ? { cwd } : {}),
    });
  }

  private async goToWindow(row: Row, w: Win): Promise<void> {
    const target = w.workspaceFile ?? w.folders[0];
    if (!target) {
      void vscode.window.showInformationMessage(`“${row.title}” is in another VS Code window that has no folder open.`);
      return;
    }
    this.shared.send(w.pid, row.key);
    // VS Code goes to the window that already has this open, and only opens one if there is none.
    await vscode.commands.executeCommand("vscode.openFolder", vscode.Uri.file(target), { forceNewWindow: true });
  }

  /** Another window sent the person here to see an agent. */
  private checkInbox(): void {
    // Claude Code opens a chat in whichever window has the focus, so wait until that is this one.
    if (!vscode.window.state.focused) return;
    const key = this.shared.receive(process.pid, Date.now());
    const row = this.rows.find((r) => r.key === key);
    if (row) void this.open(row);
  }

  private isHere(row: Row): boolean {
    return (vscode.workspace.workspaceFolders ?? []).some((f) => isInside(row.entry.agent.cwd, f.uri.fsPath));
  }

  /** Points the file explorer at the agent's folder, if this window has it. */
  private revealFolder(row: Row): void {
    const many = (vscode.workspace.workspaceFolders ?? []).length > 1;
    if (many && this.isHere(row)) void vscode.commands.executeCommand("revealInExplorer", vscode.Uri.file(row.entry.agent.cwd));
  }

  private async addFolder(row: Row): Promise<void> {
    const folders = vscode.workspace.workspaceFolders ?? [];
    if (vscode.workspace.workspaceFile) {
      vscode.workspace.updateWorkspaceFolders(folders.length, 0, { uri: vscode.Uri.file(row.root) });
      return;
    }
    // VS Code restarts a window that goes from one folder to several, and the chats in it with it.
    const go = "Choose Projects";
    const text = "This window holds a single folder. Collie can open a new window that holds several projects.";
    if ((await vscode.window.showInformationMessage(text, go)) === go) await oneWindow([row.root, ...this.knownProjects()]);
  }

  private knownProjects(): string[] {
    const open = this.shared.windows(Date.now()).flatMap((w) => w.folders);
    return [...open, ...this.rows.map((r) => r.root)];
  }

  // This window

  private async me(): Promise<Win> {
    // A terminal that never started has no process id to wait for.
    const giveUp = new Promise<undefined>((done) => setTimeout(() => done(undefined), 500));
    const shells = await Promise.all(vscode.window.terminals.map((t) => Promise.race([t.processId, giveUp])));
    const file = vscode.workspace.workspaceFile;
    return {
      pid: process.pid,
      shells: shells.filter((s) => s !== undefined),
      focused: vscode.window.state.focused,
      folders: (vscode.workspace.workspaceFolders ?? []).filter((f) => f.uri.scheme === "file").map((f) => f.uri.fsPath),
      ...(file?.scheme === "file" ? { workspaceFile: file.fsPath } : {}),
      at: Date.now(),
    };
  }

  private async writeWindow(): Promise<void> {
    const me = await this.me();
    if (!this.gone) this.shared.writeWindow(me);
  }
}
