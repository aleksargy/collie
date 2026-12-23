import * as fs from "node:fs";
import * as path from "node:path";
import * as vscode from "vscode";
import { waitingText } from "./agents.ts";
import { ChangedFiles } from "./changedFiles.ts";
import { ChatPane } from "./chatPane.ts";
import { Chats } from "./chats.ts";
import { ClaudeCode } from "./claudeCode.ts";
import { obey } from "./clicks.ts";
import { ContainerAgents, findDocker } from "./containers.ts";
import { RoomForFiles } from "./layout.ts";
import { Navigation } from "./navigation.ts";
import { NotebookPane } from "./notebookPane.ts";
import { Notifications } from "./notifications.ts";
import { OneWindow } from "./oneWindow.ts";
import { paneOf, type Click, type Drawing } from "./pane.ts";
import { PaneView } from "./paneView.ts";
import type { Parts } from "./parts.ts";
import { ProjectList } from "./projectList.ts";
import { branchOf } from "./projects.ts";
import { Reading } from "./reading.ts";
import type { Row } from "./rows.ts";
import { Settings } from "./settings.ts";
import { SetUp } from "./setUp.ts";
import { Shared, speaker } from "./shared.ts";
import { Stage } from "./stage.ts";
import { Windows } from "./windows.ts";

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
  const known = vscode.workspace.getConfiguration();
  return settingsOf(context).some((s) => known.inspect(s)?.defaultValue === undefined);
}

const settingsOf = (context: vscode.ExtensionContext) => Object.keys(context.extension.packageJSON.contributes.configuration.properties);

/** Collie in one window. Looks every few seconds what is new. What it does then is in the parts. */
class Collie implements vscode.Disposable, Parts {
  readonly log = vscode.window.createOutputChannel("Collie", { log: true });
  readonly settings = new Settings();
  readonly shared: Shared;
  readonly containers = new ContainerAgents((problem) => this.log.warn(problem));
  readonly claudeCode: ClaudeCode;
  readonly memory: vscode.Memento;
  readonly storage: string;
  one: OneWindow;
  readonly stage: Stage;
  readonly room: RoomForFiles;
  readonly chats: Chats;
  readonly chatPane: ChatPane;
  readonly projectList: ProjectList;
  readonly notebook: NotebookPane;
  readonly reading: Reading;
  readonly changedFiles: ChangedFiles;
  readonly notifications: Notifications;
  readonly navigation: Navigation;
  readonly setUp: SetUp;
  readonly windows: Windows;
  private readonly pane: PaneView;
  private readonly bar = vscode.window.createStatusBarItem("collie.status", vscode.StatusBarAlignment.Left, 50);
  private readonly disposables: vscode.Disposable[] = [];
  private timer: NodeJS.Timeout | undefined;
  private isTicking = false;
  private isGone = false;

  constructor(context: vscode.ExtensionContext) {
    // After an update, windows run the old Collie until they are reloaded. The number keeps the two from
    // reading each other's files: raise it when what they share changes.
    this.storage = context.globalStorageUri.fsPath;
    const isFirst = !fs.existsSync(path.join(this.storage, "3"));
    this.shared = new Shared(path.join(this.storage, "3"));
    if (isFirst && fs.existsSync(path.join(this.storage, "2", "set-up"))) this.shared.panes = "old";
    this.memory = context.workspaceState;
    this.one = OneWindow.in(this.storage);
    this.windows = new Windows(this);
    this.claudeCode = new ClaudeCode(this, path.dirname(context.extensionPath));
    this.room = new RoomForFiles(this.memory, () => this.stage.isHere && !this.stage.isBusy && this.shared.panes === "inPlace");
    this.stage = new Stage(this);
    this.windows.isReady = !this.stage.isHere;
    this.chats = new Chats(this);
    this.chatPane = new ChatPane(this);
    this.projectList = new ProjectList(this);
    this.changedFiles = new ChangedFiles(this);
    this.notifications = new Notifications(this, vscode.Uri.joinPath(context.extensionUri, "media", "collie.icns").fsPath);
    this.navigation = new Navigation(this);
    this.setUp = new SetUp(this, settingsOf(context));
    const { place } = this.windows;
    this.log.info(`This window's files are ${place === undefined ? "on this computer" : `in the container of ${place}`}.`);
    this.notebook = new NotebookPane({
      folder: path.join(this.storage, "notebook"),
      log: this.log,
      place,
      containers: async () => {
        const docker = this.docker();
        return docker ? this.containers.open(docker, Date.now()) : [];
      },
      openFolders: () => this.projectList.known(),
      isWatched: () => this.pane.visible,
      onRead: () => this.draw(),
      isSpeaker: () => speaker(this.windows.all())?.pid === process.pid,
    });
    this.pane = new PaneView({
      extension: context.extensionUri,
      drawing: () => this.drawing(),
      click: (click) => this.clicked(click),
      onShow: () => this.notebook.tick(),
    });
    this.reading = new Reading({
      extension: context.extensionUri,
      theme: () => this.settings.theme,
      stateOf: (key) => {
        const row = this.chats.known.find((r) => r.key === key);
        if (!row) return undefined;
        const { bucket, entry } = row;
        return `Claude ${{ needs: waitingText(entry.agent), working: "is working", finished: "is done", quiet: "is done" }[bucket]}.`;
      },
    });
    this.bar.name = "Collie";
    this.bar.command = "collie.show";
    this.bar.tooltip = "Show Collie";

    const on = (id: string, run: () => unknown) => vscode.commands.registerCommand(id, run);
    this.disposables.push(
      this.windows,
      this.room,
      this.log,
      this.notebook,
      this.pane,
      this.reading,
      this.changedFiles,
      this.stage,
      this.bar,
      on("collie.show", () => this.setUp.showPane()),
      on("collie.newChat", () => this.chatPane.startNew()),
      on("collie.pickProjects", () => this.projectList.pick()),
      on("collie.setUp", () => this.setUp.start()),
      on("collie.undoSetUp", () => this.setUp.undo()),
      on("collie.startOver", () => this.setUp.startOver()),
      on("collie.refresh", () => Promise.all([this.tick(true), this.notebook.refresh()])),
      on("collie.showLog", () => this.log.show()),
      vscode.window.onDidChangeWindowState(() => {
        void this.windows.write();
        this.notifications.seeOpenTab();
        this.windows.checkInbox();
      }),
      vscode.window.tabGroups.onDidChangeTabs(() => this.notifications.seeOpenTab()),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration("collie")) this.draw();
        if (e.affectsConfiguration("collie.calm") && this.shared.isSetUp) void this.setUp.calmDown().catch((e: Error) => this.log.error(e));
      }),
      vscode.window.onDidOpenTerminal(() => void this.windows.write()),
      vscode.window.onDidCloseTerminal(() => void this.windows.write()),
    );
    const inbox = fs.watch(this.shared.inbox, () => this.windows.checkInbox());
    this.disposables.push({ dispose: () => inbox.close() });
  }

  stop(): void {
    this.isGone = true;
    clearTimeout(this.timer);
  }

  dispose(): void {
    this.stop();
    for (const d of this.disposables) d.dispose();
  }

  /** One round: read the list, show it, say what's new. */
  async tick(now = false): Promise<void> {
    if (this.isTicking || this.isGone) return;
    this.isTicking = true;
    clearTimeout(this.timer);
    const { every } = this.settings;
    try {
      await this.windows.write();
      await this.chats.read(now ? 0 : every * 0.8);
      this.showSums();
      await this.notifications.tell();
      this.notifications.seeOpenTab();
      this.windows.checkInbox();
      if (this.stage.isHere) await this.chatPane.remember();
      this.notebook.tick();
      this.draw();
      await this.reading.draw();
      const docker = this.stage.isHere && this.docker();
      if (docker) await this.stage.look(await this.containers.open(docker, Date.now()));
      if (this.stage.isHere && this.windows.isReady) void this.stage.prepare(this.projectList.roots);
    } catch (e) {
      this.log.error(e as Error);
    } finally {
      this.isTicking = false;
      if (!this.isGone) this.timer = setTimeout(() => void this.tick(), every);
    }
  }

  async welcome(): Promise<void> {
    try {
      await this.setUp.prepareWindow();
    } catch (e) {
      this.failed(e);
    } finally {
      this.windows.isReady = true;
      this.windows.checkInbox();
    }
  }

  docker(): string | undefined {
    return this.settings.looksInContainers ? findDocker() : undefined;
  }

  failed(e: unknown): void {
    this.log.error(e as Error);
    void vscode.window.showErrorMessage(`That didn't work: ${(e as Error).message}`);
  }

  private async clicked(click: Click): Promise<void> {
    try {
      await obey(click, this);
    } catch (e) {
      this.failed(e);
    }
  }

  // What the person sees

  draw(): void {
    this.pane.draw();
  }

  redraw(): void {
    this.chats.sort();
    this.showSums();
    this.draw();
  }

  /** How many chats need the person, have finished and are at work: above the pane, on Collie's icon and in the status bar. */
  private showSums(): void {
    this.chatPane.follow();
    const count = (bucket: Row["bucket"]) => this.chats.rows.filter((r) => r.bucket === bucket).length;
    const [needs, finished, working] = [count("needs"), count("finished"), count("working")];
    void vscode.commands.executeCommand("setContext", "collie.isSetUp", this.shared.isSetUp);
    void vscode.commands.executeCommand("setContext", "collie.isBare", this.setUp.isBare);

    const parts = [
      [needs, "bell-dot", `${needs} ${needs === 1 ? "needs" : "need"} you`],
      [finished, "pass", `${finished} finished`],
      [working, "sync", `${working} working`],
    ].filter(([n]) => n);
    if (!parts.length) parts.push([0, "circle-outline", "No chats working"]);
    this.pane.sayHowMany(needs, parts.map(([, , text]) => text).join(" · "));
    this.bar.text = parts.map(([, icon, text]) => `$(${icon}) ${text}`).join("  ");
    this.bar.backgroundColor = needs ? new vscode.ThemeColor("statusBarItem.warningBackground") : undefined;
    if (this.chats.isKnown) this.bar.show();
    else this.bar.hide();
  }

  private drawing(): Drawing {
    const { chats, projectList, settings, stage, windows } = this;
    const { theme } = settings;
    if (chats.status === "noClaude") {
      return { theme, problem: "Collie can't find Claude Code on this computer. Install the Claude Code extension or the claude command. If you have it, put its path in the setting “Collie: Claude Path”." };
    }
    if (chats.status === "error") {
      return { theme, problem: "Collie found Claude Code, but couldn't read its list of chats. Updating Claude Code often fixes this. “Show Log”, under the three dots above, says what went wrong." };
    }
    return {
      theme,
      pane: paneOf({
        rows: chats.rows,
        archived: chats.archived,
        notebook: this.notebook.content(),
        chosen: settings.projects,
        here: this.navigation.going ?? windows.here,
        old: stage.isHere ? chats.old(projectList.roots) : [],
        branchOf,
        notifyOf: (root) => settings.notifyOf(root),
        now: Date.now(),
        archiveAfter: settings.archiveAfter,
        // One that has finished stays while it is open for reading.
        elsewhere: chats.elsewhere.filter((r) => r.bucket !== "quiet" || r.key === this.reading.key),
        systemNotifications: settings.systemNotifications,
        isMac: process.platform === "darwin",
        panes: this.shared.panes,
        isCalm: settings.isCalm,
        isRestricted: stage.isHere && !vscode.workspace.isTrusted,
      }),
    };
  }
}
