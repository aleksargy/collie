import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import * as vscode from "vscode";
import { waitingText, type Agent } from "./agents.ts";
import { Changes, mergeChanges, type Change } from "./changes.ts";
import { childEnv, findClaude, listAgents, newestClaudeCode } from "./claude.ts";
import { ContainerAgents, findDocker, folderOfAuthority } from "./containers.ts";
import { readFolders } from "./groups.ts";
import { changesFor } from "./calm.ts";
import { CLAUDE_CODE, RoomForFiles, WRAPPER, keepInPlace, openChat, openChatBar, putBack, putInPlace, readLayout, type Layout } from "./layout.ts";
import { canHide, isHidden, step, type EventKind } from "./ledger.ts";
import { appOf, MacNotifier, showPlain } from "./macNotifier.ts";
import { NotebookPane } from "./notebookPane.ts";
import { onShowNow, type OnShow } from "./onShow.ts";
import { OneWindow, TITLE } from "./oneWindow.ts";
import { listedProjects, paneOf, readNotify, type ChangedFile, type Click, type Drawing, type Notify, type OldChat } from "./pane.ts";
import { PaneView } from "./paneView.ts";
import { pickProjects } from "./pickProjects.ts";
import { branchOf, isInside, isLabelOf, projectOf } from "./projects.ts";
import { isBlank, sortRows, toRow, type Row } from "./rows.ts";
import { OPENING_KEEP_MS, Shared, speaker, type Win } from "./shared.ts";
import { Stage } from "./stage.ts";
import { readTheme, type Theme } from "./themes.ts";
import { titleIn } from "./transcripts.ts";
import { readTrust, recordTrust } from "./trust.ts";
import { ancestorsOf, whereIs } from "./where.ts";

/** Addresses of files as they were before an agent changed them. */
const BEFORE = "collie-before";
/** A notification later than this is no longer news. */
const NEWS_MS = 30_000;
/** One failed reading shouldn't empty the list. */
const HICCUP_MS = 30_000;
/** Looking for changed files costs a few processes for each chat, and quiet chats rarely change any. */
const COUNT_MS = 10_000;
const COUNT_QUIET_MS = 60_000;
/** How many chats that aren't running any more a project lists. */
const MOST_OLD = 20;
/** What one window can ask of another. Anything else in a message is the key of a chat to go to. */
const START = "start:";
const SHOW = "show:";
const SET_UP = "set-up:";
const RESET = "reset:";

/** A file that a chat changed. */
interface FileNode {
  row: Row;
  change: Change;
  uri: vscode.Uri;
}

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  if (isHalfUpdated(context)) {
    const go = "Reload Window";
    const text = "Collie was updated, but this window still has half of the old version. Reload it as soon as no chat in it is working.";
    if ((await vscode.window.showWarningMessage(text, go)) === go) await vscode.commands.executeCommand("workbench.action.reloadWindow");
    return;
  }
  const collie = new Collie(context);
  context.subscriptions.push(collie);
  await collie.tick();
  // VS Code opens the window's first terminal through Collie, and waits until Collie has started.
  void collie.welcome();
}

/**
 * "Restart Extensions" starts the new version of an extension, but the window keeps the old version's list of
 * panes and settings until it is reloaded (seen in VS Code 1.151).
 */
function isHalfUpdated(context: vscode.ExtensionContext): boolean {
  const settings = Object.keys(context.extension.packageJSON.contributes.configuration.properties);
  const known = vscode.workspace.getConfiguration();
  return settings.some((s) => known.inspect(s)?.defaultValue === undefined);
}

class Collie implements vscode.Disposable {
  private readonly log = vscode.window.createOutputChannel("Collie", { log: true });
  private readonly shared: Shared;
  private readonly containers = new ContainerAgents((problem) => this.log.warn(problem));
  private readonly place = placeOfThisWindow();
  private readonly extensions: string;
  private readonly changes = new Changes();
  private readonly notebook: NotebookPane;
  private readonly pane: PaneView;
  private readonly memory: vscode.Memento;
  private readonly settings: string[];
  private one: OneWindow;
  private readonly storage: string;
  private readonly stage: Stage;
  private readonly mac: MacNotifier | undefined;
  /** The files that each chat in this window's project changed. */
  private readonly found = new Map<string, { files: FileNode[]; at: number }>();
  private looking = false;
  /** While the setting is being written. */
  private newTheme: Theme | undefined;
  private readonly room = new RoomForFiles(() => this.stage.isHere && !this.stage.isBusy && this.shared.layout === "middle");
  private readonly bar = vscode.window.createStatusBarItem("collie.status", vscode.StatusBarAlignment.Left, 50);
  private readonly attached = new Map<string, vscode.Terminal>();
  private onShow: OnShow = { at: Date.now() };
  private readonly disposables: vscode.Disposable[] = [];
  private rows: Row[] = [];
  private hidden: Row[] = [];
  /** Those of projects that aren't listed. */
  private elsewhere: Row[] = [];
  /** Changing the project takes a moment. Of several clicks in that time, only the last one counts. */
  private turn = Promise.resolve();
  private turns = 0;
  /** Until then, messages for this window's project are for another window. */
  private deafUntil = 0;
  /** The project that is about to come on show. */
  private going: string | undefined;
  /** The chats that were opened in this window since it is there. */
  private readonly opened = new Set<string>();
  /** The titles of old chats, by file and time. */
  private readonly oldTitles = new Map<string, string>();
  /** False while Collie's window is still opening. */
  private isReady: boolean;
  private timer: NodeJS.Timeout | undefined;
  private ticking = false;
  private gone = false;
  private lastProblem = "";
  private status: "ok" | "noClaude" | "error" = "ok";

  constructor(context: vscode.ExtensionContext) {
    // After an update, windows run the old Collie until they are reloaded. The number keeps the two from
    // reading each other's files: raise it when what they share changes.
    this.storage = context.globalStorageUri.fsPath;
    const isFirst = !fs.existsSync(path.join(this.storage, "3"));
    this.shared = new Shared(path.join(this.storage, "3"));
    // Collie 0.5 put the panes in the same places.
    if (isFirst && fs.existsSync(path.join(this.storage, "2", "set-up"))) this.shared.layout = "side";
    this.extensions = path.dirname(context.extensionPath);
    this.memory = context.workspaceState;
    this.settings = Object.keys(context.extension.packageJSON.contributes.configuration.properties);
    this.one = OneWindow.in(this.storage);
    this.stage = new Stage({
      one: this.one,
      memory: this.memory,
      log: this.log,
      docker: () => this.docker(),
      claude: () => this.bundledClaude(),
      isSetUp: () => this.shared.isSetUp,
      onReachable: () => void this.showLastChat(),
    });
    this.isReady = !this.stage.isHere;
    const app = process.platform === "darwin" ? appOf(vscode.env.appRoot) : undefined;
    const icon = vscode.Uri.joinPath(context.extensionUri, "media", "collie.icns").fsPath;
    this.mac = app ? new MacNotifier(path.join(this.storage, "notifier"), icon, this.shared.clicked, app) : undefined;
    this.log.info(`This window's files are ${this.place === undefined ? "on this computer" : `in the container of ${this.place}`}.`);
    this.notebook = new NotebookPane({
      folder: path.join(this.storage, "notebook"),
      log: this.log,
      place: this.place,
      containers: async () => {
        const docker = this.docker();
        return docker ? this.containers.open(docker, Date.now()) : [];
      },
      openFolders: () => this.knownProjects(),
      isWatched: () => this.pane.visible,
      onRead: () => this.pane.draw(),
      isSpeaker: () => speaker(this.shared.windows(Date.now()))?.pid === process.pid,
    });
    this.pane = new PaneView({
      extension: context.extensionUri,
      drawing: () => this.drawing(),
      click: (click) => this.clicked(click),
      onShow: () => {
        this.notebook.tick();
        void this.lookForFiles();
      },
    });
    this.bar.name = "Collie";
    this.bar.command = "collie.show";

    const on = (id: string, run: () => unknown) => vscode.commands.registerCommand(id, run);
    /** For the right-click on a chat or a project. */
    const onChat = (id: string, run: (row: Row) => unknown) =>
      vscode.commands.registerCommand(id, ({ key }: { key: string }) => {
        const row = this.rows.find((r) => r.key === key);
        return row && run(row);
      });
    const onProject = (id: string, run: (root: string) => unknown) =>
      vscode.commands.registerCommand(id, ({ root }: { root: string }) => run(root));
    this.disposables.push(
      this.room,
      this.log,
      this.notebook,
      this.pane,
      this.stage,
      this.bar,
      on("collie.show", () => this.showPane()),
      on("collie.newChat", () => this.newChat()),
      on("collie.pickProjects", () => this.pickProjects()),
      on("collie.showHidden", () => this.showHidden()),
      on("collie.setUp", () => this.setUp()),
      on("collie.undoSetUp", () => this.undoSetUp()),
      on("collie.startOver", () => this.startOver()),
      on("collie.refresh", () => this.refresh()),
      on("collie.showLog", () => this.log.show()),
      onChat("collie.showChanges", (row) => this.showChanges([row], `“${row.title}”`)),
      onChat("collie.markSeen", (row) => this.see([row])),
      onChat("collie.hideChat", (row) => this.hide([row])),
      onProject("collie.newChatIn", (root) => this.go(root, START)),
      onProject("collie.openAlone", (root) => this.openAlone(root)),
      onProject("collie.takeOff", (root) => this.takeOff(root)),
      vscode.workspace.registerTextDocumentContentProvider(BEFORE, {
        provideTextDocumentContent: (uri) => this.textBefore(uri),
      }),
      vscode.window.onDidChangeWindowState(() => {
        void this.writeWindow();
        this.seeOpenChat();
        this.checkInbox();
      }),
      vscode.window.tabGroups.onDidChangeTabs(() => this.seeOpenChat()),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration("collie")) this.pane.draw();
        if (e.affectsConfiguration("collie.calm") && this.shared.isSetUp) void this.calmDown().catch((e: Error) => this.log.error(e));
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

  /** The project this window is for. A window with several projects isn't for any one of them. */
  private get here(): string | undefined {
    return projectOfWindow({ folders: this.folders, ...(this.place === undefined ? {} : { place: this.place }) });
  }

  /** Without the empty one that Collie's window needs. */
  private get folders(): string[] {
    return (vscode.workspace.workspaceFolders ?? []).filter((f) => f.uri.fsPath !== this.one.home).map((f) => f.uri.toString());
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
      const recent = Date.now() - (this.shared.state()?.polledAt ?? 0) < HICCUP_MS;
      this.status = status === "error" && recent ? "ok" : (status ?? this.status);
      this.render(status === "ok" || status === undefined || (status === "error" && recent));
      await this.notify();
      this.changes.forgetAllBut(new Set(this.rows.map((r) => r.key)));
      this.seeOpenChat();
      this.checkInbox();
      if (this.stage.isHere) await this.rememberChat();
      this.notebook.tick();
      this.pane.draw();
      const docker = this.stage.isHere && this.docker();
      if (docker) await this.stage.look(await this.containers.open(docker, Date.now()));
      if (this.stage.isHere && this.isReady) void this.stage.prepare(this.listed());
      void this.lookForFiles();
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

  /** The one that Claude Code's extension runs. */
  private bundledClaude(): string | undefined {
    const extension = vscode.extensions.getExtension(CLAUDE_CODE)?.extensionPath;
    return extension && findClaude("", extension, "");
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
    const started = Object.entries(entries).map(([key, e]) => toRow(key, e, this.shared.seenAt(key), this.transcriptOf(e.agent)));
    this.onShow = onShowNow(this.onShow, started.filter((r) => r.root === this.here));
    const listed = this.listed();
    const [all, elsewhere] = [true, false].map((yes) => started.filter((r) => !isBlank(r) && listed.includes(r.root) === yes)) as [Row[], Row[]];
    this.elsewhere = elsewhere;
    this.hidden = all.filter((r) => isHidden(r.entry, this.shared.hiddenAt(r.key)));
    this.rows = all.filter((r) => !this.hidden.includes(r));

    const count = (bucket: Row["bucket"]) => this.rows.filter((r) => r.bucket === bucket).length;
    const [needs, finished, working] = [count("needs"), count("finished"), count("working")];
    void vscode.commands.executeCommand("setContext", "collie.hasHidden", this.hidden.length > 0);
    void vscode.commands.executeCommand("setContext", "collie.isSetUp", this.shared.isSetUp);
    void vscode.commands.executeCommand("setContext", "collie.isBare", this.isBare);
    this.pane.count(needs);

    const parts = [
      needs && `$(bell-dot) ${needs} ${needs === 1 ? "needs" : "need"} you`,
      finished && `$(pass) ${finished} finished`,
      working && `$(sync) ${working} working`,
    ].filter(Boolean);
    this.bar.text = parts.length ? parts.join("  ") : "$(circle-outline) No chats working";
    this.bar.tooltip = "Show Collie";
    this.bar.backgroundColor = needs ? new vscode.ThemeColor("statusBarItem.warningBackground") : undefined;
    if (ok) this.bar.show();
    else this.bar.hide();
  }

  /** Collie keeps copies of the chats in containers. */
  private transcriptOf({ container, cwd, sessionId }: Agent): string | undefined {
    return container && path.join(this.one.chatsOf(projectOf(cwd).root), `${sessionId}.jsonl`);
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
      const onShow = vscode.window.state.focused && row.key === this.onShow.key;
      this.log.info(`“${row.title}” (${row.key}): ${event.kind}${inFront || onShow ? ", but you are looking at it" : ""}`);
      if (inFront && row.bucket === "finished") this.see([row]);
      // Which chat the side bar shows is partly a guess, so there the list still says that it finished.
      else if (!inFront && !onShow) await this.say(row, event.kind, windows.some((w) => w.focused));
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

  private async say(row: Row, kind: EventKind, vscodeInFront: boolean): Promise<void> {
    const what = { needs: waitingText(row.entry.agent), finished: "has finished", failed: "stopped with an error" }[kind];
    void vscode.window.showInformationMessage(`${row.project}: “${row.title}” ${what}.`, "Show Me").then((choice) => {
      if (choice) void this.open(this.rows.find((r) => r.key === row.key) ?? row);
    });
    if (vscodeInFront || !this.config.get("systemNotifications", true)) return;
    this.shared.notified(row.key);
    await this.sayOnMac(row.project, `${row.title} ${what}`);
  }

  private async sayOnMac(title: string, text: string): Promise<void> {
    if (process.platform !== "darwin") return;
    try {
      if (!this.mac) throw new Error("this VS Code isn't a Mac app");
      await this.mac.show(title, text);
    } catch (e) {
      this.log.warn(`No notification from Collie's own app: ${(e as Error).message}`);
      await showPlain(title, text).catch((e: Error) => this.log.warn(`No macOS notification: ${e.message}`));
    }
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
    this.pane.draw();
  }

  // Hidden chats

  private hide(rows: Row[]): void {
    for (const r of rows) if (canHide(r.entry)) this.shared.hide(r.key, Date.now());
    this.render(true);
    this.pane.draw();
  }

  private async showHidden(): Promise<void> {
    const items = sortRows([...this.hidden]).map((row) => ({ label: row.title, description: row.project, row }));
    const picked = await vscode.window.showQuickPick(items, { canPickMany: true, title: "Hidden Chats", placeHolder: "Which ones should be on the list again?" });
    for (const { row } of picked ?? []) this.shared.unhide(row.key);
    this.render(true);
    this.pane.draw();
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
    return files.find((f) => this.uriBefore(f.row, f.change).path === uri.path)?.change.before ?? "";
  }

  private async openChange({ row, change, uri }: FileNode): Promise<void> {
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
    const all = mergeChanges((await Promise.all(rows.map((r) => this.filesOf(r)))).flat());
    const files = all.filter((f) => f.change.before !== undefined);
    const unknown = all.filter((f) => f.change.before === undefined).map((f) => path.basename(f.change.file));
    if (unknown.length) {
      void vscode.window.showInformationMessage(
        `Collie can't show what changed in ${unknown.join(", ")}, because there is no earlier version to compare with. ` +
          "To open a file, click it in Collie's list.",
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

  // The pane

  /** The projects someone chose. */
  private get chosen(): string[] {
    return readFolders(this.config.get("projects"), os.homedir());
  }

  private drawing(): Drawing {
    const theme = this.newTheme ?? readTheme(this.config.get("theme"));
    if (this.status === "noClaude") {
      return { theme, problem: "Collie can't find Claude Code on this computer. Install the Claude Code extension or the claude command. If you have it, put its path in the setting “Collie: Claude Path”." };
    }
    if (this.status === "error") {
      return { theme, problem: "Collie found Claude Code, but couldn't read its list of chats. Updating Claude Code often fixes this. “Show Log”, under the three dots above, says what went wrong." };
    }
    const here = this.going ?? this.here;
    const isGoing = here !== this.here;
    return {
      theme,
      pane: paneOf({
        rows: this.rows,
        notebook: this.notebook.content(),
        chosen: this.chosen,
        here,
        files: isGoing ? undefined : this.filesHere()?.map((f) => fileLine(f, here!)),
        old: isGoing || !this.stage.isHere || !here ? [] : this.oldChats(here),
        branchOf,
        notifyOf: (root) => this.notifyOf(root),
        now: Date.now(),
        hidden: this.hidden.length,
        elsewhere: this.elsewhere.filter((r) => r.bucket !== "quiet").length,
        systemNotifications: this.config.get("systemNotifications", true),
        isMac: process.platform === "darwin",
        layout: this.shared.layout,
        wantedLayout: this.wantedLayout,
        isCalm: this.isCalm,
        isBare: this.isBare,
        isRestricted: this.stage.isHere && !vscode.workspace.isTrusted,
      }),
    };
  }

  /** Chats that someone had before and that aren't running any more, the newest first. */
  private oldChats(root: string): OldChat[] {
    const listed = new Set([...this.rows, ...this.hidden].map((r) => r.entry.agent.sessionId));
    const found: OldChat[] = [];
    for (const session of this.one.chatsIn(root)) {
      if (listed.has(session)) continue;
      const file = path.join(this.one.chatsOf(root), `${session}.jsonl`);
      const at = fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0;
      const key = `${file} ${at}`;
      const title = this.oldTitles.get(key) ?? titleIn(file);
      this.oldTitles.set(key, title);
      if (title) found.push({ session, title, at });
      if (found.length === MOST_OLD) break;
    }
    return found;
  }

  /** What the chats of this window's project changed. Undefined until every chat has been looked at. */
  private filesHere(): FileNode[] | undefined {
    const found = this.rows.filter((r) => r.root === this.here).map((r) => this.found.get(r.key)?.files);
    return found.every((f) => f !== undefined) ? mergeChanges(found.flat()) : undefined;
  }

  private async lookForFiles(): Promise<void> {
    if (this.looking || !this.pane.visible) return;
    this.looking = true;
    for (const key of this.found.keys()) if (!this.rows.some((r) => r.key === key)) this.found.delete(key);
    const isDue = (r: Row) => Date.now() - (this.found.get(r.key)?.at ?? 0) > (r.bucket === "quiet" ? COUNT_QUIET_MS : COUNT_MS);
    const due = this.rows.filter((r) => r.root === this.here && isDue(r));
    await Promise.all(due.map(async (r) => this.found.set(r.key, { files: await this.filesOf(r), at: Date.now() })));
    this.looking = false;
    if (due.length) this.pane.draw();
  }

  /** Someone clicked in the pane. Projects and chats that Collie doesn't know are ignored. */
  private async clicked(click: Click): Promise<void> {
    try {
      if ("root" in click && !this.listed().includes(click.root)) return;
      switch (click.do) {
        case "open": {
          const row = this.rows.find((r) => r.key === click.key);
          if (row) await this.open(row);
          break;
        }
        case "openOld":
          if (this.here && [...this.one.chatsIn(this.here)].includes(click.session)) await this.openHere(this.here, click.session);
          break;
        case "go":
          await this.go(click.root);
          break;
        case "newChat":
          await this.go(click.root, START);
          break;
        case "changes":
          await this.showChanges(this.rows.filter((r) => r.root === click.root), `all chats in ${projectOf(click.root).name}`);
          break;
        case "file": {
          const file = this.filesHere()?.find((f) => f.change.file === click.file);
          if (file) await this.openChange(file);
          break;
        }
        case "openNote":
          await this.notebook.openNote(click.root, click.id);
          break;
        case "shareNote":
          await this.notebook.shareWith(click.root, click.id, click.to, click.on);
          break;
        case "stopCopy":
          await this.notebook.stopCopy(click.root, click.id);
          break;
        case "updateNotes":
          await this.notebook.updateAll(click.root);
          break;
        case "notify":
          await this.setNotify(click.root, readNotify(click.value, "all"));
          break;
        case "theme":
          await this.setTheme(readTheme(click.value));
          break;
        case "layout":
          await this.setLayout(readLayout(click.value));
          break;
        case "calm":
          await this.config.update("calm", click.value === true, vscode.ConfigurationTarget.Global);
          break;
        case "sourceControl":
          await vscode.commands.executeCommand("workbench.view.scm");
          break;
        case "systemNotifications":
          await this.config.update("systemNotifications", click.value === true, vscode.ConfigurationTarget.Global);
          break;
        case "testNotification":
          await this.sayOnMac("Collie", "This is how it looks when a chat is done.");
          break;
        case "editGroup":
          await this.notebook.editGroup(click.group);
          break;
        case "newGroup":
          await vscode.commands.executeCommand("collie.newGroup");
          break;
        case "pickProjects":
          await this.pickProjects();
          break;
        case "showHidden":
          await this.showHidden();
          break;
        case "setUp":
          await this.setUp();
          break;
        case "trust":
          askForTrust();
          break;
        case "startOver":
          await this.startOver();
          break;
        case "allSettings":
          await vscode.commands.executeCommand("workbench.action.openSettings", "@ext:aleksargy.collie");
          break;
      }
    } catch (e) {
      this.failed(e);
    }
  }

  private failed(e: unknown): void {
    this.log.error(e as Error);
    void vscode.window.showErrorMessage(`That didn't work: ${(e as Error).message}`);
  }

  private async refresh(): Promise<void> {
    this.found.clear();
    await Promise.all([this.tick(true), this.notebook.refresh()]);
  }

  // Which projects are listed

  private listed(): string[] {
    return listedProjects(this.chosen, this.notebook.groups);
  }

  private openProjects(): string[] {
    const folders = this.shared.windows(Date.now()).flatMap((w) => (w.place === undefined ? w.folders.map((f) => vscode.Uri.parse(f).fsPath) : [w.place]));
    return [...new Set(folders.map((f) => projectOf(f).root))].filter((r) => fs.existsSync(r));
  }

  private async pickProjects(): Promise<void> {
    const ticked = this.listed();
    const known = [...this.knownProjects(), ...this.notebook.content().notes.map((n) => n.root)];
    const picked = await pickProjects(ticked, known);
    if (!picked) return;
    await this.setChosen(picked);
    for (const root of ticked) if (!picked.includes(root)) await this.notebook.leaveGroup(root);
    this.render(true);
    this.pane.draw();
  }

  private async setChosen(roots: string[]): Promise<void> {
    await this.config.update("projects", roots, vscode.ConfigurationTarget.Global);
  }

  private async takeOff(root: string): Promise<void> {
    await this.setChosen(this.chosen.filter((r) => r !== root));
    await this.notebook.leaveGroup(root);
    this.render(true);
    this.pane.draw();
  }

  private knownProjects(): string[] {
    return [...this.openProjects(), ...[...this.rows, ...this.hidden, ...this.elsewhere].map((r) => r.root)];
  }

  // Putting the panes in place

  private async showPane(): Promise<void> {
    await vscode.commands.executeCommand("collie.pane.focus");
  }

  /** False if the person doesn't want it after all. */
  private async setUp(): Promise<boolean> {
    if (!this.listed().length) await this.pickProjects();
    const listed = this.listed();
    const root = this.here && listed.includes(this.here) ? this.here : listed[0];
    if (root === undefined) return false;
    if (!this.stage.isHere) {
      // Collie's window does it: a window without a folder has no list of files to move.
      if (!(await this.mayLeave())) return false;
      await this.toCollies(root, SET_UP);
      return true;
    }
    await isTrusted();
    const [layout, before] = [this.wantedLayout, this.shared.layout];
    const isMoving = before !== undefined && before !== layout;
    if ((isMoving || this.one.hasOldName) && !(await this.mayMoveChat())) return false;
    if (this.one.hasOldName) {
      this.one.takeNewName();
      await this.openCollies(root, SET_UP);
      return true;
    }
    await this.room.bring();
    await putInPlace(layout, before);
    this.shared.layout = layout;
    await this.calmDown();
    this.render(true);
    await this.stage.showTerminal(root);
    await this.arrange();
    this.room.isBack();
    if (isMoving) await this.showLastChat();
    return true;
  }

  private get wantedLayout(): Layout {
    return readLayout(this.config.get("layout"));
  }

  private get isCalm(): boolean {
    return this.config.get("calm", true);
  }

  private get isBare(): boolean {
    return this.stage.isHere && this.shared.isSetUp && this.isCalm;
  }

  private async setLayout(layout: Layout): Promise<void> {
    const before = this.shared.layout;
    const set = (to: Layout) => this.config.update("layout", to, vscode.ConfigurationTarget.Global);
    await set(layout);
    if (before !== undefined && before !== layout && !(await this.setUp())) await set(before);
    this.pane.draw();
  }

  /** Hides what VS Code shows around the work, or brings it back. Only in Collie's window. */
  private async calmDown(isCalm = this.isCalm): Promise<void> {
    if (!this.stage.isHere) return;
    const settings = vscode.workspace.getConfiguration();
    for (const [name, value] of changesFor(isCalm, (n) => settings.inspect(n)?.workspaceValue)) {
      // Not every version of VS Code has them all.
      await settings.update(name, value, vscode.ConfigurationTarget.Workspace).then(undefined, (e: Error) => this.log.info(e.message));
    }
  }

  /** VS Code has words like "activeRepositoryName" for this, but they can stay at the last project. */
  private async nameWindow(root: string): Promise<void> {
    const settings = vscode.workspace.getConfiguration();
    const { name } = projectOf(root);
    if (settings.inspect(TITLE)?.workspaceValue === name) return;
    await settings.update(TITLE, name, vscode.ConfigurationTarget.Workspace).then(undefined, (e: Error) => this.log.info(e.message));
  }

  private async undoSetUp(): Promise<void> {
    await this.room.bring();
    await putBack(this.shared.layout);
    this.shared.layout = undefined;
    this.render(true);
    await this.calmDown(false); // the icon bar is the way back to Collie
    await this.showPane();
    this.pane.draw();
  }

  /** Opens the panes that every project's window should have: Collie on the left, and the chat on the right. */
  private async arrange(): Promise<void> {
    if (await openChatBar()) await keepInPlace(this.shared.layout ?? "side");
    await this.showPane();
    this.pane.draw();
  }

  async welcome(): Promise<void> {
    try {
      await this.prepareWindow();
    } catch (e) {
      this.failed(e);
    } finally {
      this.isReady = true;
      this.checkInbox();
    }
  }

  /** A window that VS Code opens or restores may show other panes, or none. */
  private async prepareWindow(): Promise<void> {
    if (this.stage.isHere && !vscode.workspace.isTrusted) await this.showPane();
    else if (this.shared.isSetUp) await this.arrange();
    else if (this.shared.welcome() || this.stage.isHere) await this.showPane();
    const { here } = this;
    if (!this.stage.isHere || !here) return;
    if (!vscode.workspace.isTrusted) {
      await isTrusted();
      if (this.shared.isSetUp) {
        await this.arrange();
        if (this.shared.layout === "side") await vscode.commands.executeCommand("workbench.action.closePanel");
      }
    }
    await this.connect().catch((e: Error) => void vscode.window.showErrorMessage(e.message));
    if (this.shared.isSetUp) await this.calmDown(); // a window from an older Collie doesn't have these settings yet
    await this.nameWindow(here);
    const { isUnsettled } = this.stage;
    const hadToWait = await this.stage.point(here);
    if (isUnsettled) await this.stage.bringTabs(here);
    await this.stage.showTerminal(here);
    // Otherwise Claude Code has brought back the last chat by itself.
    if (isUnsettled || hadToWait) await this.showLastChat();
    else if (this.shared.layout === "middle") await openChatBar(); // the terminal is in the same place there, and in front now
  }

  /** Has Claude Code start its chats through Collie's program, which starts them in the right project. */
  private async connect(): Promise<void> {
    const extension = vscode.extensions.getExtension(CLAUDE_CODE);
    // In a container's window, this would go to the settings in there.
    if (!extension || this.place !== undefined) return;
    const settings = vscode.workspace.getConfiguration("claudeCode");
    const now = settings.inspect<string>(WRAPPER)?.globalValue;
    await this.trustHome();
    if (now === this.one.program) return;
    if (now) throw new Error("Claude Code already starts through another program, which is named in the setting “Claude Code: Claude Process Wrapper”. Collie needs that setting to change between projects.");
    this.one.prepare();
    await settings.update(WRAPPER, this.one.program, vscode.ConfigurationTarget.Global);
  }

  /** Otherwise Claude Code's extension asks about the empty folder of Collie's window. Collie made it, and asks for each project. */
  private async trustHome(): Promise<void> {
    const claude = this.bundledClaude();
    if (!claude) return;
    this.one.prepare();
    const trust = await readTrust([claude], this.one.home);
    if (trust && !trust.trusted) await recordTrust([claude], this.one.home, trust);
  }

  // Starting over

  private async startOver(): Promise<void> {
    const collies = this.shared.windows(Date.now()).find((w) => w.isCollies && w.pid !== process.pid);
    if (collies) {
      await this.goToWindow(collies, RESET);
      return;
    }
    const go = "Reset Everything";
    const notes = this.notebook.shared;
    const parts = [
      "This resets Collie's settings, and forgets your list of projects, your groups and which chats you hid. VS Code's panes go back to their old places.",
      notes > 0 && `The copies of the ${notes === 1 ? "note" : `${notes} notes`} you shared are deleted. The originals stay.`,
      this.stage.isHere && "This window closes its project. Chats that are at work in it stop.",
      "Your projects and your chats stay. You can't undo this.",
    ];
    const detail = parts.filter(Boolean).join("\n\n");
    if ((await vscode.window.showWarningMessage("Start over with Collie, as if it were new?", { modal: true, detail }, go)) !== go) return;

    this.gone = true; // so that nothing is written again
    clearTimeout(this.timer);
    this.one = OneWindow.in(this.storage);
    await this.notebook.clear();
    const update = (name: string) => vscode.workspace.getConfiguration().update(name, undefined, vscode.ConfigurationTarget.Global);
    for (const name of this.settings) await update(name);
    const valueOf = (name: string) => vscode.workspace.getConfiguration().inspect(name)?.globalValue;
    if (valueOf(`claudeCode.${WRAPPER}`) === this.one.program) await update(`claudeCode.${WRAPPER}`);
    // Collie 0.5 set this.
    if (valueOf("window.newWindowDimensions") === "inherit") await update("window.newWindowDimensions");
    await this.room.bring();
    if (this.shared.isSetUp) await putBack(this.shared.layout);
    for (const key of this.memory.keys()) await this.memory.update(key, undefined);
    this.shared.clear();
    for (const old of ["1", "2"]) fs.rmSync(path.join(this.storage, old), { recursive: true, force: true });
    this.one.remove();
    await vscode.commands.executeCommand(this.stage.isHere ? "workbench.action.closeFolder" : "workbench.action.reloadWindow");
  }

  // Going to a project

  /** Shows the project in Collie's window. Then that window does what the message says. */
  private async go(root: string, message?: string): Promise<void> {
    if (root === this.here) {
      const isNew = this.stage.isHere && (await this.stage.askForTrust(root));
      if (message) await this.obey(message);
      else if (isNew) await this.showLastChat();
    } else if (process.platform === "win32") await this.openAlone(root, message); // Collie's window needs a Unix shell
    else if (this.stage.isHere) await this.change(root, message);
    else if (await this.mayLeave()) await this.toCollies(root, message);
  }

  /** In Collie's window: puts another project in the place of the one on show. */
  private change(root: string, message?: string): Promise<void> {
    const mine = ++this.turns;
    this.going = root;
    this.pane.draw();
    this.turn = this.turn.then(async () => {
      if (mine !== this.turns) return;
      const start = Date.now();
      try {
        await this.rememberChat();
        const isThere = await this.stage.show(root);
        if (mine === this.turns) this.going = undefined;
        if (!isThere) return;
        this.room.settleSoon();
        void this.nameWindow(root);
        this.render(true);
        this.pane.draw();
        if (message) await this.obey(message);
        else await this.showLastChat();
        this.log.info(`${projectOf(root).name} is on show after ${Date.now() - start} ms.`);
        void this.lookForFiles();
      } catch (e) {
        this.log.error(e as Error);
        void vscode.window.showErrorMessage(`Collie couldn't change to ${projectOf(root).name}: ${(e as Error).message}`);
      } finally {
        if (mine === this.turns) this.going = undefined;
        this.pane.draw();
      }
    });
    return this.turn;
  }

  private async rememberChat(): Promise<void> {
    const row = this.rows.find((r) => r.key === this.onShow.key && r.root === this.here);
    const session = row?.entry.agent.sessionId;
    if (session && this.memory.get(`chat:${row.root}`) !== session) await this.memory.update(`chat:${row.root}`, session);
  }

  /** The chat that was on show when the person was last in this project, or else the newest one, or a new one. */
  private async showLastChat(): Promise<void> {
    const { here } = this;
    if (!here || !(await openChatBar())) return;
    const last = this.memory.get<string>(`chat:${here}`);
    const running = Object.entries(this.shared.state()?.entries ?? {}).filter(([, { agent }]) => agent.pid !== undefined);
    const find = (session: string) => running.find(([, e]) => e.agent.sessionId === session) ?? [];
    // Claude Code still has the chats that run in this window. Of others, it reads what is in the file.
    if (last === undefined || !this.opened.has(last) || !find(last).length) await this.stage.waitForChat(here, last);
    this.onShow = { at: Date.now() };
    for (const session of this.one.chatsIn(here, last)) {
      const [key, entry] = find(session);
      // A chat that runs somewhere else can't be here too.
      if (entry && !this.opened.has(session) && whereIs(entry.agent, await ancestorsOf(entry.agent), await this.me(), []).in !== "chat") continue;
      await this.openHere(here, session, key);
      return;
    }
    await vscode.commands.executeCommand("claude-vscode.newConversation");
  }

  /** `key` is that of the chat's row, if it is running. */
  private async openHere(root: string, session: string, key?: string): Promise<void> {
    if (!(await openChat(session))) return;
    this.opened.add(session);
    this.onShow = { at: Date.now(), ...(key === undefined ? {} : { key }) };
    await this.memory.update(`chat:${root}`, session);
  }

  /** Goes to Collie's window. If there is none, this window becomes it, unless it is a container's. */
  private async toCollies(root: string, message?: string): Promise<void> {
    const open = this.shared.windows(Date.now()).find((w) => w.isCollies);
    if (open) {
      this.sendAway(root, message);
      await this.goToWindow(open, SHOW + root);
      return;
    }
    this.one = OneWindow.in(this.storage); // another window may have made it since
    await this.openCollies(root, message);
  }

  /** Opens Collie's window anew, in the place of this one if it can be. */
  private async openCollies(root: string, message?: string): Promise<void> {
    await this.connect();
    this.one.write(root, this.isCalm);
    this.one.showAsBefore(root);
    this.sendAway(root, message);
    const how = this.place === undefined ? { forceReuseWindow: true } : { forceNewWindow: true };
    await vscode.commands.executeCommand("vscode.openFolder", vscode.Uri.file(this.one.file), how);
  }

  /** For the window that will show the project. This one may be for the same project, and would do it all again if it took the message. */
  private sendAway(root: string, message: string | undefined): void {
    if (!message) return;
    this.deafUntil = Date.now() + OPENING_KEEP_MS;
    this.shared.send(root, message);
  }

  /** When this window becomes Collie's, the chats in it stop. */
  private async mayLeave(): Promise<boolean> {
    if (this.stage.isHere || this.place !== undefined || this.shared.windows(Date.now()).some((w) => w.isCollies)) return true;
    return this.mayStop(["chat", "terminal"], "Collie shows all your projects in one window, and this window becomes that one. What is at work in it stops. You can carry on with it there.");
  }

  /** VS Code loads the chat anew when it gets another place. */
  private mayMoveChat(): Promise<boolean> {
    return this.mayStop(["chat"], "Moving the chat stops what is at work in it. You can carry on right after.");
  }

  /** Asks before something stops the chats that are at work in this window. */
  private async mayStop(kinds: string[], detail: string): Promise<boolean> {
    const me = await this.me();
    const active = [...this.rows, ...this.elsewhere].filter((r) => r.bucket === "working" || r.bucket === "needs");
    const places = await Promise.all(active.map(async (r) => whereIs(r.entry.agent, await ancestorsOf(r.entry.agent), me, []).in));
    const mine = active.filter((_, i) => kinds.includes(places[i]!));
    if (!mine.length) return true;
    const go = "Go On";
    const text = `${mine.map((r) => `“${r.title}”`).join(" and ")} ${mine.length === 1 ? "is" : "are"} still at work in this window.`;
    return (await vscode.window.showWarningMessage(text, { modal: true, detail }, go)) === go;
  }

  /** Brings the project's own window to the front, or opens one. */
  private async openAlone(root: string, message?: string): Promise<void> {
    const own = this.shared.windows(Date.now()).filter((w) => !w.isCollies && projectOfWindow(w) === root);
    // With a dev container, that is where the work is.
    const window = own.find((w) => w.place !== undefined) ?? own[0];
    if (window) {
      await this.goToWindow(window, message);
      return;
    }
    if (message) this.shared.send(root, message);
    const address = vscode.Uri.parse(this.shared.addressOf(root) ?? "");
    const isThere = address.scheme === "vscode-remote" || (address.scheme === "file" && address.path !== "/" && fs.existsSync(address.fsPath));
    await vscode.commands.executeCommand("vscode.openFolder", isThere ? address : vscode.Uri.file(root), { forceNewWindow: true });
  }

  /** What another window, or a click on a Mac notification, asked for. */
  private async obey(message: string): Promise<void> {
    if (message === START) await this.newChat();
    else if (message === SET_UP) await this.setUp();
    else if (message === RESET) await this.startOver();
    else if (message.startsWith(SHOW)) {
      const root = message.slice(SHOW.length);
      await this.go(root, this.shared.receive(root, Date.now()));
    } else {
      const row = this.rows.find((r) => r.key === message);
      if (row) await this.open(row);
    }
  }

  // Going to a chat

  private async open(row: Row): Promise<void> {
    if (row.bucket === "finished") this.see([row]);
    const { agent } = row.entry;
    const me = await this.me();
    const where = whereIs(agent, await ancestorsOf(agent), me, this.shared.windows(Date.now()));
    this.log.info(`Going to “${row.title}” (${row.key}), found in: ${where.in}`);
    // A background chat can be opened anywhere, so open it with the rest of its project.
    if (row.root !== this.here && (where.in === "background" || (this.stage.isHere && (where.in === "chat" || where.in === "terminal")))) {
      await this.go(row.root, row.key);
      return;
    }

    switch (where.in) {
      case "background":
        this.attach(row, where.id);
        break;
      case "terminal":
        for (const t of vscode.window.terminals) if ((await t.processId) === where.shell) t.show();
        break;
      case "chat":
        if (await openChat(agent.sessionId ?? "")) this.onShow = { key: row.key, at: Date.now() };
        else void vscode.window.showErrorMessage("Collie needs the Claude Code extension to show this chat.");
        break;
      case "window":
        if (!(await this.goToWindow(where.window, row.key))) {
          void vscode.window.showInformationMessage(`“${row.title}” is in another VS Code window that has no folder open.`);
        }
        return;
      case "container":
        await this.go(row.root);
        void vscode.window.showInformationMessage(`“${row.title}” runs in the dev container of ${row.project}, in a terminal or a window that Collie can't find.`);
        return;
      case "outside": {
        if (agent.kind === "background") {
          void vscode.window.showInformationMessage(`“${row.title}” runs in the background, outside this container. Open a normal VS Code window to see it.`);
          return;
        }
        const go = "Open the Project";
        const text = `“${row.title}” runs in a terminal outside VS Code, in ${agent.cwd}.`;
        const isHere = row.root === this.here;
        if ((await vscode.window.showInformationMessage(text, ...(isHere ? [] : [go]))) === go) await this.go(row.root);
        break;
      }
    }
  }

  private attach(row: Row, id: string): void {
    let terminal = this.attached.get(row.key);
    if (!terminal || terminal.exitStatus !== undefined) {
      terminal = this.runClaude(row.title, vscode.Uri.file(row.entry.agent.cwd), ["attach", id]);
      if (terminal) this.attached.set(row.key, terminal);
    }
    terminal?.show();
  }

  /** A new chat in this window's project. */
  private async newChat(): Promise<void> {
    if (await openChatBar()) {
      await vscode.commands.executeCommand("claude-vscode.newConversation");
      return;
    }
    const folder = vscode.workspace.workspaceFolders?.at(this.stage.isHere ? 1 : 0)?.uri;
    if (folder) this.runClaude(`Claude: ${path.basename(folder.path)}`, folder, [])?.show();
    else void vscode.window.showInformationMessage("Open a folder first.");
  }

  /** Claude Code in a tab with its terminal look: for background chats, and for those without its extension. */
  private runClaude(name: string, folder: vscode.Uri, args: string[]): vscode.Terminal | undefined {
    const look = {
      name,
      iconPath: new vscode.ThemeIcon("hubot"),
      location: { viewColumn: vscode.ViewColumn.Active },
      // After a restart, VS Code would bring the tab back with an empty shell in it.
      isTransient: true,
    };
    if (this.place !== undefined) {
      // Terminals in this window run in the container, where only a shell knows the way to claude.
      const terminal = vscode.window.createTerminal({ ...look, ...(folder.scheme === "file" ? {} : { cwd: folder }) });
      terminal.sendText(["claude", ...args.map((a) => a.replace(/[^\w-]/g, ""))].join(" "));
      return terminal;
    }
    const [docker, ...inside] = this.stage.claudeInside() ?? [];
    if (docker) return vscode.window.createTerminal({ ...look, shellPath: docker, shellArgs: [...inside, ...args] });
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
  private async goToWindow(w: Win, message?: string): Promise<boolean> {
    const target = w.workspaceFile ?? w.folders[0];
    if (!target) return false;
    if (message) this.shared.send(w.pid, message);
    // VS Code goes to the window that already has this open, and only opens one if there is none.
    await vscode.commands.executeCommand("vscode.openFolder", vscode.Uri.parse(target), { forceNewWindow: true });
    return true;
  }

  /** Another window sent the person here, or they clicked a notification of the Mac. */
  private checkInbox(): void {
    // Claude Code opens a chat in whichever window has the focus, so wait until that is this one.
    if (!vscode.window.state.focused || !this.isReady) return;
    const now = Date.now();
    const isDeaf = now < this.deafUntil;
    const messages = [this.shared.receive(process.pid, now), !isDeaf && this.here && this.shared.receive(this.here, now), this.shared.takeClick(now)];
    for (const m of messages) if (m) this.obey(m).catch((e) => this.failed(e));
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
      folders: this.folders,
      ...(this.stage.isHere ? { isCollies: true } : {}),
      ...(saved ? { workspaceFile: file.toString() } : {}),
      ...(this.place === undefined ? {} : { place: this.place }),
      at: Date.now(),
    };
  }

  private async writeWindow(): Promise<void> {
    const me = await this.me();
    if (this.gone) return;
    this.shared.writeWindow(me);
    if (this.here && me.folders[0] && !me.isCollies) this.shared.rememberAddress(this.here, me.workspaceFile ?? me.folders[0]);
  }
}

/** Until the person trusts the files in the window, Claude Code is off, and there are no terminals. */
async function isTrusted(): Promise<void> {
  if (vscode.workspace.isTrusted) return;
  await new Promise<void>((done) => {
    const listener = vscode.workspace.onDidGrantWorkspaceTrust(() => {
      listener.dispose();
      done();
    });
    askForTrust();
  });
}

/** Extensions can't ask for trust. But VS Code itself asks before it opens a terminal. */
function askForTrust(): void {
  const terminal = vscode.window.createTerminal({ name: "Collie", isTransient: true });
  const listener = vscode.workspace.onDidGrantWorkspaceTrust(() => {
    listener.dispose();
    terminal.dispose();
  });
}

/** See `Win.place`. Collie itself runs on this computer, also when the window's files are in a container. */
function placeOfThisWindow(): string | undefined {
  const open = [vscode.workspace.workspaceFile, ...(vscode.workspace.workspaceFolders ?? []).map((f) => f.uri)];
  const address = open.find((uri) => uri?.scheme === "vscode-remote")?.authority;
  return address && (folderOfAuthority(address) ?? address);
}

/** Undefined for a window with no project, or with several. */
function projectOfWindow(w: Pick<Win, "folders" | "place">): string | undefined {
  if (w.place !== undefined) return projectOf(w.place).root;
  const [folder, second] = w.folders.map((f) => vscode.Uri.parse(f));
  return folder?.scheme === "file" && !second ? projectOf(folder.fsPath).root : undefined;
}

function fileLine({ change }: FileNode, root: string): ChangedFile {
  const dir = path.dirname(isInside(change.file, root) ? path.relative(root, change.file) : change.file);
  const text = [change.kind === "edited" ? "" : change.kind, dir === "." ? "" : dir].filter(Boolean).join(" · ");
  return { file: change.file, name: path.basename(change.file), text };
}
