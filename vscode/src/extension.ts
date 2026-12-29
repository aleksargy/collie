import * as fs from "node:fs";
import * as path from "node:path";
import * as vscode from "vscode";
import { isInterrupted, waitingText } from "./agents.ts";
import { Answers } from "./answers.ts";
import { Asks } from "./asks.ts";
import { Awake } from "./awake.ts";
import { ChangedFiles } from "./changedFiles.ts";
import { ChatPane } from "./chatPane.ts";
import { Chats } from "./chats.ts";
import { ClaudeCode } from "./claudeCode.ts";
import { obey } from "./clicks.ts";
import { Comments } from "./comments.ts";
import { ContainerAgents, findDocker } from "./containers.ts";
import { GroupDialogs } from "./groupDialogs.ts";
import { Handoffs } from "./handoffs.ts";
import { Inspection } from "./inspection.ts";
import { RoomForFiles } from "./layout.ts";
import { Exams } from "./exams.ts";
import { History } from "./history.ts";
import { Lessons } from "./lessons.ts";
import { complain } from "./messages.ts";
import { Meter } from "./meter.ts";
import { Months } from "./months.ts";
import { Navigation } from "./navigation.ts";
import { Notifications } from "./notifications.ts";
import { OneWindow } from "./oneWindow.ts";
import { OpenFiles } from "./openFiles.ts";
import { paintFor } from "./paint.ts";
import { skillIn, type Skill } from "./transcripts.ts";
import { HISTORY_MS, listedProjects, paneOf, type About, type Click, type Drawing, type Order } from "./pane.ts";
import { askToReload, PaneView } from "./paneView.ts";
import type { Parts } from "./parts.ts";
import { PopOut } from "./popOut.ts";
import { ProjectList } from "./projectList.ts";
import { ProjectNotes } from "./projectNotes.ts";
import { Reading } from "./reading.ts";
import type { Row } from "./rows.ts";
import { Runs } from "./runs.ts";
import { Settings } from "./settings.ts";
import { SetUp } from "./setUp.ts";
import { RUNS, Shared, speaker } from "./shared.ts";
import { Stage } from "./stage.ts";
import { Terminals } from "./terminals.ts";
import { Times } from "./times.ts";
import { dayLines, today } from "./waitLines.ts";
import { Windows } from "./windows.ts";
import { Work } from "./work.ts";

/** How often Collie looks for what is new while nobody looks at VS Code, and no chat is at work or waits. */
const CALM_MS = 15_000;
/** How often while something has just begun, and for how long. */
const SOON_MS = 1000;
const FOR_MS = 5000;

export async function activate(context: vscode.ExtensionContext): Promise<void> {
  if (isHalfUpdated(context)) {
    context.subscriptions.push(askToReload());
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
  private window!: OneWindow;
  readonly stage: Stage;
  readonly terminals: Terminals;
  readonly openFiles: OpenFiles;
  readonly room: RoomForFiles;
  readonly chats: Chats;
  readonly chatPane: ChatPane;
  readonly projectList: ProjectList;
  readonly groups: GroupDialogs;
  readonly notes: ProjectNotes;
  readonly reading: Reading;
  readonly changedFiles: ChangedFiles;
  readonly work = new Work();
  readonly runs: Runs;
  readonly handoffs: Handoffs;
  readonly inspection: Inspection;
  readonly times: Times;
  readonly lessons: Lessons;
  readonly exams: Exams;
  readonly months: Months;
  readonly history: History;
  readonly asks = new Asks((problem) => this.log.warn(`Questions: ${problem}`));
  readonly answers: Answers;
  readonly meter: Meter;
  readonly notifications: Notifications;
  /** Only a Mac has what it takes. In a container, this isn't the computer that would go to sleep. */
  private readonly awake = process.platform === "darwin" ? new Awake((text) => this.log.info(text)) : undefined;
  readonly navigation: Navigation;
  readonly setUp: SetUp;
  readonly windows: Windows;
  private readonly pane: PaneView;
  private readonly bar = vscode.window.createStatusBarItem("collie.status", vscode.StatusBarAlignment.Left, 50);
  private readonly disposables: vscode.Disposable[] = [];
  private timer: NodeJS.Timeout | undefined;
  private isTicking = false;
  /** Until then, Collie looks more often. */
  private soonUntil = 0;
  private isGone = false;

  get one(): OneWindow {
    return this.window;
  }

  set one(one: OneWindow) {
    one.isOwn = (session) => {
      const run = this.runs.get(session);
      return run !== undefined && !run.reviews;
    };
    this.window = one;
  }

  constructor(context: vscode.ExtensionContext) {
    // After an update, windows run the old Collie until they are reloaded. The number keeps the two from
    // reading each other's files: raise it when what they share changes.
    this.storage = context.globalStorageUri.fsPath;
    const isFirst = !fs.existsSync(path.join(this.storage, "3"));
    this.shared = new Shared(path.join(this.storage, "3"));
    if (isFirst && fs.existsSync(path.join(this.storage, "2", "set-up"))) this.shared.panes = "old";
    this.memory = context.workspaceState;
    this.runs = new Runs(path.join(this.shared.dir, RUNS), this.asks, { begins: (session, pid) => this.one.begins(session, pid), ends: (session) => this.one.ends(session) }, () => this.lookAgain());
    this.one = OneWindow.in(this.storage);
    this.windows = new Windows(this);
    this.claudeCode = new ClaudeCode(this, path.dirname(context.extensionPath));
    this.room = new RoomForFiles(this.memory, () => this.stage.isHere && this.shared.panes === "inPlace", () => this.stage.isBusy);
    this.stage = new Stage(this);
    this.windows.isReady = !this.stage.isHere;
    this.terminals = new Terminals(this);
    this.openFiles = new OpenFiles(this);
    this.handoffs = new Handoffs(this);
    this.inspection = new Inspection(this);
    this.times = new Times(this);
    this.lessons = new Lessons(this);
    this.exams = new Exams(this, context.extensionUri);
    this.months = new Months(this, context.extensionUri);
    this.history = new History(this);
    this.answers = new Answers(this);
    this.meter = new Meter(this);
    this.chats = new Chats(this);
    this.chatPane = new ChatPane(this);
    this.projectList = new ProjectList(this);
    this.changedFiles = new ChangedFiles(this);
    this.notifications = new Notifications(this, vscode.Uri.joinPath(context.extensionUri, "media", "collie.icns").fsPath);
    this.navigation = new Navigation(this);
    this.setUp = new SetUp(this, settingsOf(context));
    const { place } = this.windows;
    this.log.info(`This window's files are ${place === undefined ? "on this computer" : `in the container of ${place}`}.`);
    this.groups = new GroupDialogs(this);
    this.notes = new ProjectNotes({
      log: this.log,
      place,
      roots: () => this.projectList.roots,
      settingOf: (root) => this.projectList.folderOf(root).notes,
      containers: async () => {
        const docker = this.docker();
        const now = Date.now();
        return docker ? this.containers.open(docker, now, now - this.settings.every) : [];
      },
      isWatched: () => this.pane.visible,
      onChange: () => this.draw(),
    });
    this.pane = new PaneView({
      extension: context.extensionUri,
      drawing: () => this.drawing(),
      click: (click) => this.clicked(click),
      onShow: () => {
        this.notes.tick();
        this.meter.look();
      },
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
      askOf: (session) => this.asks.of(session)?.ask,
      saysNext: (session) => this.answers.saysNext(session),
      answer: (ask, isYes) => this.answers.reply(ask, isYes),
      choose: (session, title) => this.answers.choose(session, title, false),
      isAtWork: (session) => this.runs.isAtWork(session),
      open: async (key) => {
        const row = this.chats.known.find((r) => r.key === key);
        if (row) await this.navigation.open(row);
      },
      failed: (e) => this.failed(e),
      onChange: () => this.redraw(),
    });
    this.bar.name = "Collie";
    this.bar.command = "collie.show";
    this.bar.tooltip = "Show Collie";

    const on = (id: string, run: () => unknown) => vscode.commands.registerCommand(id, run);
    this.disposables.push(
      this.windows,
      this.room,
      this.log,
      this.notes,
      this.pane,
      this.reading,
      this.exams,
      this.months,
      this.history,
      this.changedFiles,
      new Comments(this),
      new PopOut(this),
      this.terminals,
      this.bar,
      on("collie.show", () => this.setUp.showPane()),
      on("collie.startChat", () => this.write()),
      on("collie.settings", async () => {
        await this.setUp.showPane();
        this.order({ show: "Settings" });
      }),
      on("collie.next", () => this.navigation.openNext().catch((e) => this.failed(e))),
      on("collie.newChat", () => this.navigation.newChat()),
      on("collie.pickProjects", () => this.projectList.pick()),
      on("collie.newGroup", () => this.groups.create().catch((e) => this.failed(e))),
      on("collie.setUp", () => this.setUp.start()),
      on("collie.undoSetUp", () => this.setUp.undo()),
      on("collie.startOver", () => this.setUp.startOver()),
      on("collie.refresh", () => Promise.all([this.tick(true), this.notes.refresh()])),
      on("collie.showLog", () => this.log.show()),
      vscode.window.onDidChangeWindowState(({ focused }) => {
        void this.windows.write();
        this.notifications.seeOpenTab();
        this.windows.checkInbox();
        if (focused) void this.tick(); // the last look may be a while ago
      }),
      vscode.window.tabGroups.onDidChangeTabs(() => this.notifications.seeOpenTab()),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration("collie.projects") || e.affectsConfiguration("collie.groups")) this.followList();
        else if (e.affectsConfiguration("collie")) this.draw();
        if (e.affectsConfiguration("collie.calm")) void this.setUp.calmDown().catch((e: Error) => this.log.error(e));
      }),
      // Someone installed Claude Code only now, for example.
      vscode.extensions.onDidChange(() => {
        if (this.stage.isHere && !this.claudeCode.isConnected) void this.claudeCode.connect().catch((e: Error) => this.log.warn(e.message));
      }),
      vscode.window.onDidOpenTerminal(() => void this.windows.write()),
      vscode.window.onDidCloseTerminal(() => void this.windows.write()),
    );
    this.watch(this.shared.inbox, () => this.windows.checkInbox(), "Messages from other windows");
    this.watch(Asks.folder(), () => this.lookAgain(), "Questions of chats");
  }

  private watch(folder: string, run: () => void, what: string): void {
    try {
      const watcher = fs.watch(folder, run);
      this.disposables.push({ dispose: () => watcher.close() });
    } catch (e) {
      this.log.warn(`${what} take a few seconds: ${(e as Error).message}`); // Linux only lets one watch so many folders
    }
  }

  stop(): void {
    this.isGone = true;
    clearTimeout(this.timer);
    this.awake?.release("Collie no longer looks at the chats here");
  }

  start(): void {
    this.isGone = false;
    void this.tick();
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
    const start = Date.now();
    const { every } = this.settings;
    try {
      void this.projectList.look();
      await this.windows.write();
      await this.chats.read(now ? 0 : every * 0.8);
      await this.lookInto();
      this.showSums();
      this.stayAwake();
      await this.notifications.tell();
      this.notifications.seeOpenTab();
      this.windows.checkInbox();
      if (this.stage.isHere) await this.chatPane.remember();
      await this.setUp.follow();
      this.notes.tick();
      if (this.pane.visible) this.meter.look();
      if (this.stage.isHere) this.chats.readFolders(this.projectList.roots).catch((e: Error) => this.log.error(e));
      this.draw();
      await this.reading.draw();
      const docker = this.stage.isHere && this.docker();
      if (docker) {
        const running = await this.containers.open(docker, Date.now(), start);
        // It can take a while, and the list goes on meanwhile.
        this.stage.look(running).catch((e: Error) => this.log.error(e));
      }
      if (this.stage.isHere && this.windows.isReady) void this.stage.prepare(this.projectList.roots);
    } catch (e) {
      this.log.error(e as Error);
    } finally {
      this.isTicking = false;
      const isSoon = Date.now() < this.soonUntil;
      const wait = isSoon ? SOON_MS : this.isAwaited ? every : Math.max(every, CALM_MS);
      if (!this.isGone) this.timer = setTimeout(() => void this.tick(isSoon), wait);
    }
  }

  /** While a chat of the projects on the list is at work, the Mac must not go to sleep over it. */
  private stayAwake(): void {
    if (!this.awake) return;
    if (!this.settings.keepsAwake) return this.awake.release("You turned that off");
    this.awake.follow(this.chats.shown.filter((r) => r.bucket === "working").length, Date.now());
  }

  /** What the chats ask, what they have changed, and whether another chat should go on with it. */
  private async lookInto(): Promise<void> {
    const { all } = this.chats;
    const waiting = all.filter((r) => r.bucket === "needs").flatMap((r) => r.entry.agent.container ?? []);
    await this.asks.read([...new Map(waiting.map((c) => [c.id, c])).values()]);
    const goneOn = new Set(this.chats.agents.filter((a) => a.status !== "waiting").map((a) => a.sessionId));
    await this.asks.tidy((session) => goneOn.has(session), this.chats.readAt);
    // The quiet ones of the last days too, for what the Lines tab shows of them.
    const now = Date.now();
    await this.work.look(all.filter((r) => r.bucket !== "quiet" || now - r.at < HISTORY_MS));
    await this.handoffs.follow();
    await this.inspection.look();
    await this.times.look();
    this.lessons.look();
    this.exams.look();
    this.months.look();
    this.history.look();
  }

  lookAgain(): void {
    this.soonUntil = Date.now() + FOR_MS;
    if (!this.isTicking) void this.tick(true);
  }

  /** Whether someone looks at VS Code, or waits for something to happen. */
  private get isAwaited(): boolean {
    const isActive = ({ bucket, entry }: Row) => bucket === "working" || (bucket === "needs" && !isInterrupted(entry.agent));
    return this.windows.all().some((w) => w.focused) || this.chats.all.some(isActive);
  }

  async welcome(): Promise<void> {
    try {
      await this.setUp.takeNewLook();
      await this.setUp.prepareWindow();
    } catch (e) {
      this.failed(e);
    } finally {
      this.windows.isReady = true;
      this.windows.checkInbox();
      await this.setUp.widen();
    }
  }

  docker(): string | undefined {
    return this.settings.looksInContainers ? findDocker() : undefined;
  }

  failed(e: unknown): void {
    this.log.error(e as Error);
    void complain(`That didn't work: ${(e as Error).message}`);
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

  order(order: Order): void {
    this.pane.order(order);
  }

  async write(root?: string, text?: string): Promise<void> {
    await this.setUp.showPane();
    this.order({ write: true, root, text });
  }

  redraw(): void {
    this.chats.sort();
    this.showSums();
    this.notifications.clear(); // someone may just have ticked a chat off
    this.draw();
  }

  /** Someone put a project on the list, or took one off it. */
  private followList(): void {
    this.projectList.follow();
    void this.notes.refresh(true);
    this.redraw();
  }

  /** How many chats need the person, have failed or finished and are at work: above the pane, on Collie's icon and in the status bar. */
  private showSums(): void {
    this.chatPane.follow();
    // Only the projects on the list count, as in the Inbox.
    const { rows, isKnown } = this.chats;
    const count = (among: Row[], bucket: Row["bucket"]) => among.filter((r) => r.bucket === bucket).length;
    const [needs, working] = (["needs", "working"] as const).map((b) => count(rows, b)) as [number, number];
    const failed = count(rows.filter((r) => r.entry.failed), "finished");
    const finished = count(rows, "finished") - failed;
    void vscode.commands.executeCommand("setContext", "collie.isSetUp", this.shared.isSetUp);
    void vscode.commands.executeCommand("setContext", "collie.isBare", this.setUp.isBare);

    const parts = [
      [needs, "bell-dot", `${needs} ${needs === 1 ? "needs" : "need"} you`],
      [failed, "error", `${failed} failed`],
      [finished, "pass", `${finished} finished`],
      [working, "sync", `${working} working`],
    ].filter(([n]) => n);
    if (!parts.length) parts.push([0, "circle-outline", isKnown ? "No chats working" : "Can't read the list of chats"]);
    this.pane.sayHowMany(needs, parts.map(([, , text]) => text).join(" · "));
    this.bar.text = parts.map(([, icon, text]) => `$(${icon}) ${text}`).join("  ");
    this.bar.backgroundColor = needs ? new vscode.ThemeColor("statusBarItem.warningBackground") : undefined;
    if (isKnown) this.bar.show();
    else this.bar.hide();
  }

  /** `key` is that of the chat's row, if it has one. */
  private aboutOf(session: string | undefined, key?: string): About {
    const { answers, asks, chatPane, chats, handoffs, inspection, reading, stage, work } = this;
    const row = key === undefined ? undefined : chats.known.find((r) => r.key === key);
    return {
      ask: asks.of(session)?.ask,
      next: answers.saysNext(session),
      handoff: handoffs.of(session),
      done: key === undefined ? undefined : work.doneBy(key),
      findings: row && inspection.of(row),
      file: row && work.lastFile(row.key, row.root),
      canStop: handoffs.atWorkFor(session) !== undefined,
      isOnShow: key === undefined ? stage.isHere && session !== undefined && chatPane.session === session : (reading.inSight ?? chatPane.onShow.key) === key,
    };
  }

  /** `key` is that of the chat's row, if it has one. */
  private skillOf(root: string, session: string | undefined, key?: string): Skill | undefined {
    const row = key === undefined ? undefined : this.chats.known.find((r) => r.key === key);
    if (row) return this.handoffs.skillOf(row);
    return session === undefined ? undefined : skillIn(this.chats.fileOf(root, session));
  }

  /** The paint of each project on the list. Whichever had some keeps it, also after it was off the list for a while. */
  private paint(): Record<string, number> {
    const known = this.shared.paint;
    const now = paintFor(listedProjects(this.settings.projects, this.settings.groups), known);
    if (Object.entries(now).some(([root, paint]) => known[root] !== paint)) this.shared.paint = { ...known, ...now };
    return now;
  }

  private drawing(): Drawing {
    const { chats, projectList, settings, stage, windows } = this;
    const { theme } = settings;
    const times = today(this.times.all(), Date.now());
    const problem = {
      ok: undefined,
      noClaude: "Collie can't find Claude Code on this computer. Install the Claude Code extension or the claude command. If you have it, put its path in the setting “Collie: Claude Path”.",
      error: "Collie found Claude Code, but couldn't read its list of chats. Updating Claude Code often fixes this. “Show Log”, under the three dots above, says what went wrong.",
    }[chats.status];
    return {
      theme,
      ...(problem ? { problem } : {}),
      pane: paneOf({
        aboutOf: (session, key) => this.aboutOf(session, key),
        lookedAt: chats.lookedAt,
        skillOf: (root, session, key) => this.skillOf(root, session, key),
        paint: this.paint(),
        hasFlock: settings.hasFlock,
        overlaps: this.work.overlaps,
        plan: this.meter.plan(),
        asksPlan: settings.asksPlan,
        points: this.inspection.open(),
        left: this.inspection.left,
        comparesWork: settings.comparesWork,
        times,
        day: times && dayLines(times),
        reasons: this.times.reasons(),
        reminds: settings.remindAfter > 0,
        lessons: this.lessons.page(),
        exam: this.exams.line(),
        findsLessons: settings.findsLessons,
        months: this.months.line(),
        shifts: this.history.list,
        writesMonth: settings.writesMonth,
        hasLine: settings.hasLine,
        rows: chats.rows,
        archived: chats.archived,
        groups: settings.groups,
        notes: this.notes.all,
        keeperOf: (root) => this.notes.keeperOf(root),
        running: this.notes.running,
        chosen: settings.projects,
        here: this.navigation.going ?? windows.here,
        old: stage.isHere ? chats.old(projectList.roots) : [],
        folderOf: (root) => projectList.folderOf(root),
        notifyOf: (root) => settings.notifyOf(root),
        isDown: (root) => stage.isHere && stage.ways.isDown(root),
        now: Date.now(),
        archiveAfter: settings.archiveAfter,
        // One that has finished stays while it is open for reading.
        elsewhere: chats.elsewhere.filter((r) => r.bucket !== "quiet" || r.key === this.reading.key),
        systemNotifications: settings.systemNotifications,
        playsSound: settings.playsSound,
        keepsAwake: settings.keepsAwake,
        isKeptAwake: this.awake?.isHolding ?? false,
        isMac: process.platform === "darwin",
        panes: this.shared.panes,
        isCalm: settings.isCalm,
        isRestricted: stage.isHere && !vscode.workspace.isTrusted,
      }),
    };
  }
}
