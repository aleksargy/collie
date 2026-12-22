import { execFile } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import * as vscode from "vscode";
import { waitingText } from "./agents.ts";
import { Changes, mergeChanges, type Change } from "./changes.ts";
import { childEnv, findClaude, listAgents, newestClaudeCode } from "./claude.ts";
import { cockpitOf, readNotify, type Click, type Drawing, type Notify } from "./cockpit.ts";
import { CockpitPane } from "./cockpitPane.ts";
import { ContainerAgents, findDocker, folderOfAuthority } from "./containers.ts";
import { canHide, isHidden, step, type EventKind } from "./ledger.ts";
import { NotebookPane } from "./notebookPane.ts";
import { oneWindow } from "./oneWindow.ts";
import { branchOf, isInside, isLabelOf, projectOf } from "./projects.ts";
import { Shared, speaker, type Win } from "./shared.ts";
import { sortRows, toRow, type Row } from "./rows.ts";
import { readTheme, type Theme } from "./themes.ts";
import { AgentsView, type FileNode, type Section } from "./view.ts";
import { ancestorsOf, whereIs } from "./where.ts";

const CLAUDE_CODE = "anthropic.claude-code";
/** Addresses of files as they were before an agent changed them. */
const BEFORE = "collie-before";
/** A notification later than this is no longer news. */
const NEWS_MS = 30_000;
/** One failed reading shouldn't empty the list. */
const HICCUP_MS = 30_000;
/** Looking for changed files costs a few processes for each chat, and quiet chats rarely change any. */
const COUNT_MS = 10_000;
const COUNT_QUIET_MS = 60_000;
/** In front of a project's folder, this asks another window to start Claude there. */
const START = "start:";
/** What the tab of a chat is called, before the project or the title. */
const CHAT = "Claude: ";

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
  private readonly containers = new ContainerAgents((problem) => this.log.warn(problem));
  private readonly place = placeOfThisWindow();
  private readonly extensions: string;
  private readonly changes = new Changes();
  private readonly view = new AgentsView((row) => this.filesOf(row));
  /** The agents whose files are unfolded, with the files as last drawn. */
  private readonly unfolded = new Map<string, string>();
  /** The same list twice: under the files, and behind Collie's own icon. */
  private readonly underFiles = vscode.window.createTreeView("collie.agents", { treeDataProvider: this.view });
  private readonly behindIcon = vscode.window.createTreeView("collie.agentsBar", { treeDataProvider: this.view });
  private readonly trees = [this.underFiles, this.behindIcon];
  private readonly notebook: NotebookPane;
  private readonly cockpit: CockpitPane;
  /** The files each chat changed, for the cockpit. */
  private readonly counted = new Map<string, { files: string[]; at: number }>();
  private counting = false;
  /** While the setting is being written. */
  private newTheme: Theme | undefined;
  private readonly bar = vscode.window.createStatusBarItem("collie.status", vscode.StatusBarAlignment.Left, 50);
  private readonly attached = new Map<string, vscode.Terminal>();
  private readonly disposables: vscode.Disposable[] = [];
  private rows: Row[] = [];
  private hidden: Row[] = [];
  private timer: NodeJS.Timeout | undefined;
  private ticking = false;
  private gone = false;
  private lastProblem = "";
  private status: "ok" | "noClaude" | "error" = "ok";

  constructor(context: vscode.ExtensionContext) {
    // After an update, windows run the old Collie until they are reloaded. The number keeps the two from
    // reading each other's files: raise it when what they share changes.
    this.shared = new Shared(path.join(context.globalStorageUri.fsPath, "2"));
    this.extensions = path.dirname(context.extensionPath);
    this.log.info(`This window's files are ${this.place === undefined ? "on this computer" : `in the container of ${this.place}`}.`);
    this.notebook = new NotebookPane({
      folder: path.join(context.globalStorageUri.fsPath, "notebook"),
      log: this.log,
      place: this.place,
      containers: async () => {
        const docker = this.docker();
        return docker ? this.containers.open(docker, Date.now()) : [];
      },
      openFolders: () => this.knownProjects(),
      isWatched: () => this.cockpit.visible,
      onRead: () => this.cockpit.draw(),
      isSpeaker: () => speaker(this.shared.windows(Date.now()))?.pid === process.pid,
    });
    this.cockpit = new CockpitPane({
      extension: context.extensionUri,
      drawing: () => this.drawing(),
      click: (click) => this.clicked(click),
    });
    this.bar.name = "Collie";
    this.bar.command = "collie.agents.focus";

    // The list hands over the row as it was last drawn. Its process may have changed since.
    const latest = (row?: Row) => this.rows.find((r) => r.key === row?.key) ?? row;
    const on = (id: string, run: (row: Row) => unknown) =>
      vscode.commands.registerCommand(id, (row?: Row) => run(latest(row)!));
    this.disposables.push(
      this.log,
      ...this.trees,
      this.notebook,
      this.cockpit,
      this.bar,
      on("collie.open", (row) => this.open(row)),
      vscode.commands.registerCommand("collie.startAgent", () => this.startAgent()),
      vscode.commands.registerCommand("collie.startAgentHere", (folder: vscode.Uri) => this.startAgent(folder)),
      on("collie.markSeen", (row) => this.see([row])),
      on("collie.markAllSeen", () => this.see(this.rows.filter((r) => r.bucket === "finished"))),
      on("collie.hideChat", (row) => this.hide([row])),
      vscode.commands.registerCommand("collie.hideAll", (section: Section) => this.hide(this.view.rowsIn(section))),
      on("collie.showHidden", () => this.showHidden()),
      on("collie.addFolder", (row) => this.addFolder(row)),
      on("collie.oneWindow", () => oneWindow(this.knownProjects())),
      on("collie.showChanges", (row) => this.showChanges([row], `“${row.title}”`)),
      on("collie.openCockpit", () => this.openCockpit()),
      vscode.commands.registerCommand("collie.openChange", (node: FileNode) => this.openChange(node)),
      vscode.commands.registerCommand("collie.openFile", (node: FileNode) => vscode.commands.executeCommand("vscode.open", node.uri)),
      vscode.workspace.registerTextDocumentContentProvider(BEFORE, {
        provideTextDocumentContent: (uri) => this.textBefore(uri),
      }),
      on("collie.refresh", () => this.tick(true)),
      on("collie.showLog", () => this.log.show()),
      vscode.window.onDidChangeWindowState(() => {
        void this.writeWindow();
        this.seeOpenChat();
        this.checkInbox();
      }),
      vscode.window.tabGroups.onDidChangeTabs(() => this.seeOpenChat()),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (!e.affectsConfiguration("collie")) return;
        this.view.show(this.rows, this.notebook.groups);
        this.notebook.draw();
        this.cockpit.draw();
      }),
      vscode.window.onDidOpenTerminal(() => void this.writeWindow()),
      vscode.window.onDidCloseTerminal(() => void this.writeWindow()),
    );
    const rowOf = (node: unknown) => (node && typeof node === "object" && "bucket" in node ? (node as Row) : undefined);
    for (const tree of this.trees) {
      this.disposables.push(
        tree.onDidExpandElement(({ element }) => {
          const row = rowOf(element);
          if (row) this.unfolded.set(row.key, "");
        }),
        tree.onDidCollapseElement(({ element }) => void this.unfolded.delete(rowOf(element)?.key ?? "")),
      );
    }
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
      this.status = status === "error" && recent ? "ok" : (status ?? this.status);
      this.render(status === "ok" || status === undefined || (status === "error" && recent));
      await this.notify();
      await this.refreshFiles();
      this.seeOpenChat();
      this.checkInbox();
      this.notebook.tick();
      this.cockpit.draw();
      void this.countFiles();
    } catch (e) {
      this.log.error(e as Error);
    } finally {
      this.ticking = false;
      if (!this.gone) this.timer = setTimeout(() => void this.tick(), every);
    }
  }

  private claude(): string | undefined {
    const bundled = vscode.extensions.getExtension(CLAUDE_CODE)?.extensionPath ?? newestClaudeCode(this.extensions);
    return findClaude(this.config.get("claudePath", ""), bundled);
  }

  private docker(): string | undefined {
    return this.config.get("devContainers", true) ? findDocker() : undefined;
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
        const docker = this.docker();
        const [here, inside] = await Promise.all([
          listAgents(claude),
          docker ? this.containers.list(docker, Date.now()) : [],
        ]);
        const state = step(this.shared.state(), [...here, ...inside], Date.now());
        this.shared.writeState(state);
        this.shared.tidy(Date.now(), state.entries);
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
    const all = Object.entries(entries).map(([key, e]) => toRow(key, e, this.shared.seenAt(key)));
    this.hidden = all.filter((r) => isHidden(r.entry, this.shared.hiddenAt(r.key)));
    this.rows = all.filter((r) => !this.hidden.includes(r));
    this.view.show(this.rows, this.notebook.groups);

    const count = (bucket: Row["bucket"]) => this.rows.filter((r) => r.bucket === bucket).length;
    const [needs, finished, working] = [count("needs"), count("finished"), count("working")];
    void vscode.commands.executeCommand("setContext", "collie.hasFinished", finished > 0);
    void vscode.commands.executeCommand("setContext", "collie.hasHidden", this.hidden.length > 0);
    this.behindIcon.badge = needs ? { value: needs, tooltip: needs === 1 ? "1 agent needs you" : `${needs} agents need you` } : undefined;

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
    const windows = this.shared.windows(Date.now());
    if (speaker(windows)?.pid !== process.pid) return;

    for (const row of this.rows) {
      const wanted = this.notifyOf(row.root);
      if (wanted === "off") continue;
      const event = row.entry.event;
      if (!event || Date.now() - event.at > NEWS_MS) continue;
      if (row.bucket !== "needs" && row.bucket !== "finished") continue;
      if (wanted === "needsYou" && event.kind === "finished") continue;
      if (!this.shared.claim(row.key, event.at)) continue;
      const inFront = vscode.window.state.focused && (await this.isInFront(row));
      this.log.info(`“${row.title}” (${row.key}): ${event.kind}${inFront ? ", but you are looking at it" : ""}`);
      if (!inFront) this.say(row, event.kind, windows.some((w) => w.focused));
      else if (row.bucket === "finished") this.see([row]);
    }
  }

  /** What the person chose for this project, or else for all of them. */
  private notifyOf(root: string): Notify {
    const forAll = readNotify(this.config.get("notifications"), "all");
    return readNotify(this.config.get<Record<string, unknown>>("projectNotifications", {})[root], forAll);
  }

  private async setNotify(root: string, value: Notify): Promise<void> {
    const { [root]: _, ...others } = this.config.get<Record<string, unknown>>("projectNotifications", {});
    const next = value === readNotify(this.config.get("notifications"), "all") ? others : { ...others, [root]: value };
    await this.config.update("projectNotifications", next, vscode.ConfigurationTarget.Global);
  }

  /** Whoever presses the key quickly is ahead of the setting. Until it has caught up, the last press counts. */
  private async setTheme(theme: Theme): Promise<void> {
    this.newTheme = theme;
    try {
      await this.config.update("theme", theme, vscode.ConfigurationTarget.Global);
    } finally {
      if (this.newTheme === theme) this.newTheme = undefined;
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

  /** Is the person looking at this agent right now? */
  private async isInFront(row: Row): Promise<boolean> {
    const terminal = vscode.window.activeTerminal;
    if (terminal && this.attached.get(row.key) === terminal) return true;
    if (this.isOpenChat(row)) return true;
    const where = whereIs(row.entry.agent, await ancestorsOf(row.entry.agent), await this.me(), []);
    return where.in === "terminal" && (await terminal?.processId) === where.shell;
  }

  /** Claude Code doesn't say which chat a tab holds, but the tab carries the chat's title. The side bar has none. */
  private isOpenChat(row: Row): boolean {
    const tab = vscode.window.tabGroups.activeTabGroup.activeTab;
    if (!(tab?.input instanceof vscode.TabInputWebview) || !/claude/i.test(tab.input.viewType)) return false;
    const { container, name } = row.entry.agent;
    return container?.folder === this.place && [row.title, name ?? row.title].some((t) => isLabelOf(tab.label, t));
  }

  /** A finished chat is no longer news once its tab is in front. */
  private seeOpenChat(): void {
    if (!vscode.window.state.focused) return;
    const open = this.rows.filter((r) => r.bucket === "finished" && this.isOpenChat(r));
    if (open.length) this.see(open);
  }

  private see(rows: Row[]): void {
    for (const r of rows) this.shared.markSeen(r.key, Date.now());
    this.render(true);
  }

  // Hidden chats

  private hide(rows: Row[]): void {
    for (const r of rows) if (canHide(r.entry)) this.shared.hide(r.key, Date.now());
    this.render(true);
    this.cockpit.draw();
  }

  private async showHidden(): Promise<void> {
    const items = sortRows([...this.hidden]).map((row) => ({ label: row.title, description: row.project, row }));
    const picked = await vscode.window.showQuickPick(items, { canPickMany: true, title: "Hidden Chats", placeHolder: "Which ones should be on the list again?" });
    for (const { row } of picked ?? []) this.shared.unhide(row.key);
    this.render(true);
    this.cockpit.draw();
  }

  // What an agent changed

  private async filesOf(row: Row): Promise<FileNode[]> {
    try {
      const changes = await this.changes.of(row.key, row.entry.agent);
      return changes.map((change) => ({ row, change, uri: this.uriOf(row, change) }));
    } catch (e) {
      this.log.warn(`No list of files for “${row.title}”: ${(e as Error).message}`);
      return [];
    }
  }

  /** Draws the list again when an unfolded agent has changed something. */
  private async refreshFiles(): Promise<void> {
    this.changes.forgetAllBut(new Set(this.rows.map((r) => r.key)));
    if (!this.trees.some((t) => t.visible)) return;
    const rows = this.rows.filter((r) => this.unfolded.has(r.key));
    const drawings = await Promise.all(rows.map(async (r) => JSON.stringify((await this.filesOf(r)).map((f) => [f.change?.file, f.change?.kind]))));
    const changed = rows.filter((r, i) => this.unfolded.get(r.key) !== drawings[i]);
    rows.forEach((r, i) => this.unfolded.set(r.key, drawings[i]!));
    if (changed.length) this.view.redraw();
  }

  /** The file as this window knows it, so that it opens like any other file of the project. */
  private uriOf(row: Row, change: Change): vscode.Uri {
    const folder = vscode.workspace.workspaceFolders?.find((f) => f.uri.scheme === "vscode-remote");
    const { container } = row.entry.agent;
    if (folder && container && container.folder === this.place) return folder.uri.with({ path: change.inner });
    return vscode.Uri.file(change.file);
  }

  private uriBefore(row: Row, change: Change): vscode.Uri {
    return vscode.Uri.from({ scheme: BEFORE, path: vscode.Uri.file(change.file).path, query: row.key });
  }

  private async textBefore(uri: vscode.Uri): Promise<string> {
    const row = this.rows.find((r) => r.key === uri.query);
    const files = row ? await this.filesOf(row) : [];
    return files.find((f) => this.uriBefore(f.row, f.change!).path === uri.path)?.change?.before ?? "";
  }

  private async openChange({ row, change, uri }: FileNode): Promise<void> {
    if (!change || !uri) return;
    if (change.before === undefined) {
      await vscode.commands.executeCommand("vscode.open", uri);
      void vscode.window.setStatusBarMessage("Collie doesn't know what this file looked like before.", 5000);
      return;
    }
    const before = this.uriBefore(row, change);
    if (change.kind === "deleted") await vscode.commands.executeCommand("vscode.open", before);
    else await vscode.commands.executeCommand("vscode.diff", before, uri, `${path.basename(change.file)} (${row.title})`);
  }

  private async showChanges(rows: Row[], who: string): Promise<void> {
    const all = mergeChanges((await Promise.all(rows.map((r) => this.filesOf(r)))).flat() as Required<FileNode>[]);
    const files = all.filter((f) => f.change.before !== undefined);
    const unknown = all.filter((f) => f.change.before === undefined).map((f) => path.basename(f.change.file));
    if (unknown.length) {
      void vscode.window.showInformationMessage(
        `Collie can't show what changed in ${unknown.join(", ")}, because there is no earlier version to compare with. ` +
          "To open a file, unfold its chat under Agents.",
      );
    } else if (!files.length) {
      void vscode.window.showInformationMessage(`${who[0]!.toUpperCase()}${who.slice(1)} left no changed files.`);
    }
    if (!files.length) return;
    const list = files.map(({ row, change, uri }) => [
      uri,
      change.kind === "new" ? undefined : this.uriBefore(row, change),
      change.kind === "deleted" ? undefined : uri,
    ]);
    await vscode.commands.executeCommand("vscode.changes", `Changes by ${who}`, list);
  }

  // The cockpit

  private openCockpit(): void {
    this.cockpit.open();
    this.notebook.tick();
    void this.countFiles();
  }

  private drawing(): Drawing {
    const theme = this.newTheme ?? readTheme(this.config.get("theme"));
    if (this.status === "noClaude") return { theme, problem: "Collie can't find Claude Code on this computer. The list of agents says what to do." };
    if (this.status === "error") return { theme, problem: "Collie couldn't read the list of agents. Run “Collie: Show Log” to see why." };
    const files = new Map<string, Set<string>>();
    for (const r of this.rows) {
      const counted = this.counted.get(r.key);
      if (counted) files.set(r.root, new Set([...(files.get(r.root) ?? []), ...counted.files]));
    }
    // A project without chats has nothing to count.
    const roots = new Set(this.rows.map((r) => r.root));
    const notebook = this.notebook.content();
    const counts = [...notebook.projects, ...Object.values(notebook.groups).flat(), ...files.keys()]
      .filter((root) => files.has(root) || !roots.has(root))
      .map((root): [string, number] => [root, files.get(root)?.size ?? 0]);
    return {
      theme,
      cockpit: cockpitOf({ rows: this.rows, notebook, files: new Map(counts), branchOf, notifyOf: (root) => this.notifyOf(root), now: Date.now() }),
    };
  }

  private async countFiles(): Promise<void> {
    if (this.counting || !this.cockpit.visible) return;
    this.counting = true;
    for (const key of this.counted.keys()) if (!this.rows.some((r) => r.key === key)) this.counted.delete(key);
    const isDue = (r: Row) => Date.now() - (this.counted.get(r.key)?.at ?? 0) > (r.bucket === "quiet" ? COUNT_QUIET_MS : COUNT_MS);
    const due = this.rows.filter(isDue);
    await Promise.all(
      due.map(async (r) => {
        const files = (await this.filesOf(r)).map((f) => f.change!.file);
        this.counted.set(r.key, { files, at: Date.now() });
      }),
    );
    this.counting = false;
    if (due.length) this.cockpit.draw();
  }

  /** Someone clicked in the cockpit. Projects and chats that Collie doesn't know are ignored. */
  private async clicked(click: Click): Promise<void> {
    try {
      if ("root" in click && !this.drawing().cockpit?.columns.some((c) => c.cards.some((card) => card.root === click.root))) return;
      switch (click.do) {
        case "open": {
          const row = this.rows.find((r) => r.key === click.key);
          if (row) await this.open(row);
          break;
        }
        case "changes": {
          const rows = this.rows.filter((r) => r.root === click.root);
          await this.showChanges(rows, `all chats in ${projectOf(click.root).name}`);
          break;
        }
        case "notes":
          await this.notebook.reveal(click.root);
          break;
        case "updateNotes":
          await this.notebook.updateAll(click.root);
          break;
        case "start":
          await this.startIn(click.root);
          break;
        case "notify":
          await this.setNotify(click.root, readNotify(click.value, "all"));
          break;
        case "theme":
          await this.setTheme(readTheme(click.value));
          break;
        case "newGroup":
          await vscode.commands.executeCommand("collie.newGroup");
          break;
        case "oneWindow":
          await vscode.commands.executeCommand("collie.oneWindow");
          break;
        case "settings":
          await vscode.commands.executeCommand("workbench.action.openSettings", "@ext:aleksargy.collie");
          break;
        case "refresh":
          this.counted.clear();
          await Promise.all([this.tick(true), vscode.commands.executeCommand("collie.refreshNotebook")]);
          break;
      }
    } catch (e) {
      this.log.error(e as Error);
      void vscode.window.showErrorMessage(`That didn't work: ${(e as Error).message}`);
    }
  }

  /** A window with a container can only start Claude in its own folder. */
  private async startHere(root: string): Promise<void> {
    await this.startAgent(this.place === undefined ? vscode.Uri.file(root) : vscode.workspace.workspaceFolders?.[0]?.uri);
  }

  /** Starts Claude for a project where it belongs: in its dev container if it has one, else on this computer. */
  private async startIn(root: string, inContainer = this.notebook.content().running.includes(root)): Promise<void> {
    const { name } = projectOf(root);
    const isRight = (place: string | undefined) => (inContainer ? place !== undefined && projectOf(place).root === root : place === undefined);
    if (isRight(this.place)) {
      await this.startHere(root);
      return;
    }
    const others = this.shared.windows(Date.now()).filter((w) => isRight(w.place) && (w.workspaceFile ?? w.folders[0]));
    const other = others.find((w) => w.folders.some((f) => vscode.Uri.parse(f).fsPath === root)) ?? others[0];
    if (other) {
      await this.goToWindow(other, `${START}${root}`);
      return;
    }
    if (!inContainer) {
      void vscode.window.showInformationMessage(`${name} is on this computer, and this window is in a container. Open ${name} in a window of its own first.`);
      return;
    }
    const go = "Start on This Computer";
    const text = `${name} has a dev container, but no window has it open. Open the project in VS Code and choose “Reopen in Container”, or start Claude outside the container.`;
    if ((await vscode.window.showInformationMessage(text, go)) === go) await this.startIn(root, false);
  }

  // Going to an agent

  private async open(row: Row): Promise<void> {
    if (row.bucket === "finished") this.see([row]);
    const { agent } = row.entry;
    const me = await this.me();
    const where = whereIs(agent, await ancestorsOf(agent), me, this.shared.windows(Date.now()));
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
        const link = vscode.Uri.from({ scheme: vscode.env.uriScheme, authority: CLAUDE_CODE, path: "/open", query });
        // Claude Code goes to the tab a chat is open in, but only knows about its own window. In another
        // one it would open the chat a second time. asExternalUri ties the link to this window.
        await vscode.env.openExternal(await vscode.env.asExternalUri(link));
        break;
      }
      case "window":
        if (!(await this.goToWindow(where.window, row.key))) {
          void vscode.window.showInformationMessage(`“${row.title}” is in another VS Code window that has no folder open.`);
        }
        return;
      case "container":
        void vscode.window.showInformationMessage(
          `“${row.title}” runs in the dev container of ${row.project}, which isn't open in any window. Open that project in VS Code and choose “Reopen in Container”.`,
        );
        return;
      case "outside": {
        if (agent.kind === "background") {
          void vscode.window.showInformationMessage(`“${row.title}” runs in the background, outside this container. Open a normal VS Code window to see it.`);
          return;
        }
        const add = "Add the Project Here";
        const inside = this.place !== undefined || this.isHere(row);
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
      terminal = this.runClaude(row.title, vscode.Uri.file(row.entry.agent.cwd), ["attach", id]);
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
    if (uri) this.runClaude(`${CHAT}${path.basename(uri.path)}`, uri, [])?.show();
    else if (!vscode.workspace.workspaceFolders?.length) void vscode.window.showInformationMessage("Open a folder first.");
  }

  /** Chats go where other chats are, and never into the cockpit's pane. */
  private columnForChats(): vscode.ViewColumn {
    const names = [...this.attached.values()].map((t) => t.name);
    const isWebview = ({ input }: vscode.Tab, type: RegExp) => input instanceof vscode.TabInputWebview && type.test(input.viewType);
    const isChat = (tab: vscode.Tab) =>
      isWebview(tab, /claude/i) || (tab.input instanceof vscode.TabInputTerminal && (tab.label.startsWith(CHAT) || names.includes(tab.label)));
    const { all, activeTabGroup: active } = vscode.window.tabGroups;
    const pane = [active, ...all].find((g) => g.tabs.some(isChat));
    if (pane) return pane.viewColumn;
    return active.tabs.some((t) => isWebview(t, /collie\.cockpit$/)) ? vscode.ViewColumn.Beside : vscode.ViewColumn.Active;
  }

  private runClaude(name: string, folder: vscode.Uri, args: string[]): vscode.Terminal | undefined {
    const look = { name, iconPath: new vscode.ThemeIcon("hubot"), location: { viewColumn: this.columnForChats() } };
    if (this.place !== undefined) {
      // Terminals in this window run in the container, where only a shell knows the way to claude.
      const terminal = vscode.window.createTerminal({ ...look, ...(folder.scheme === "file" ? {} : { cwd: folder }) });
      terminal.sendText(["claude", ...args.map((a) => a.replace(/[^\w-]/g, ""))].join(" "));
      return terminal;
    }
    const claude = this.claude();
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

  /** Brings a window to the front, and tells the Collie in there what to do. False when it has nothing open to find it by. */
  private async goToWindow(w: Win, message: string): Promise<boolean> {
    const target = w.workspaceFile ?? w.folders[0];
    if (!target) return false;
    this.shared.send(w.pid, message);
    // VS Code goes to the window that already has this open, and only opens one if there is none.
    await vscode.commands.executeCommand("vscode.openFolder", vscode.Uri.parse(target), { forceNewWindow: true });
    return true;
  }

  /** Another window sent the person here, to see an agent or to start one. */
  private checkInbox(): void {
    // Claude Code opens a chat in whichever window has the focus, so wait until that is this one.
    if (!vscode.window.state.focused) return;
    const message = this.shared.receive(process.pid, Date.now());
    if (message?.startsWith(START)) void this.startHere(message.slice(START.length));
    const row = this.rows.find((r) => r.key === message);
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
    const open = this.shared.windows(Date.now()).flatMap((w) => {
      if (w.place !== undefined) return [w.place];
      return w.folders.map((f) => vscode.Uri.parse(f).fsPath);
    });
    return [...open, ...[...this.rows, ...this.hidden].map((r) => r.root)];
  }

  // This window

  private async me(): Promise<Win> {
    // A terminal that never started has no process id to wait for.
    const giveUp = new Promise<undefined>((done) => setTimeout(() => done(undefined), 500));
    const shells = await Promise.all(vscode.window.terminals.map((t) => Promise.race([t.processId, giveUp])));
    const file = vscode.workspace.workspaceFile;
    const saved = file && file.scheme !== "untitled";
    return {
      pid: process.pid,
      shells: shells.filter((s) => s !== undefined),
      focused: vscode.window.state.focused,
      folders: (vscode.workspace.workspaceFolders ?? []).map((f) => f.uri.toString()),
      ...(saved ? { workspaceFile: file.toString() } : {}),
      ...(this.place === undefined ? {} : { place: this.place }),
      at: Date.now(),
    };
  }

  private async writeWindow(): Promise<void> {
    const me = await this.me();
    if (!this.gone) this.shared.writeWindow(me);
  }
}

/** See `Win.place`. Collie itself runs on this computer, also when the window's files are in a container. */
function placeOfThisWindow(): string | undefined {
  const open = [vscode.workspace.workspaceFile, ...(vscode.workspace.workspaceFolders ?? []).map((f) => f.uri)];
  const address = open.find((uri) => uri?.scheme === "vscode-remote")?.authority;
  return address && (folderOfAuthority(address) ?? address);
}
