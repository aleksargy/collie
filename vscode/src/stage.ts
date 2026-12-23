// Collie's window at work: shows a project's files, open tabs and terminal in place of another's. See oneWindow.ts.

import * as fs from "node:fs";
import * as vscode from "vscode";
import type { Container } from "./containers.ts";
import { claudeIn, copyChats, findEntrance, nameLikeHere, shellIn, startContainer, wantsContainer, type Entrance } from "./entrance.ts";
import { startScript, type OneWindow } from "./oneWindow.ts";
import { projectOf } from "./projects.ts";
import { showOnlyThoseOf } from "./repositories.ts";
import { bringBack, putAway, type Tabs } from "./tabs.ts";
import { readTrust, recordTrust, type Trust } from "./trust.ts";

const TABS = "tabs:";
const COPY_MS = 20_000;
/** What starts the terminal of a project in a container. */
const IN_CONTAINER = "/bin/sh";
/** The first time, copy the chats of the last 30 days. Claude Code deletes older ones, unless someone changed that. */
const FIRST_MINUTES = 30 * 24 * 60;

/** Chats on their way out of a container. */
interface Copying {
  /** The ids of those that have arrived. */
  arrived: Set<string>;
  /** Called each time that one has. */
  listeners: Set<() => void>;
  all: Promise<void>;
}

export interface Surroundings {
  one: OneWindow;
  memory: vscode.Memento;
  log: vscode.LogOutputChannel;
  docker: () => string | undefined;
  /** The claude that Claude Code's extension runs. */
  claude: () => string | undefined;
  /** Whether the person wants the terminal next to the chat. */
  isSetUp: () => boolean;
  /** The projects on the list. */
  listed: () => string[];
  /** The project on show can be reached again, so its chat can be too. */
  onReachable: () => void;
}

export class Stage implements vscode.Disposable {
  /** Whether this window is Collie's. */
  readonly isHere: boolean;
  private readonly around: Surroundings;
  private readonly disposables: vscode.Disposable[];
  /** The project of each terminal, and the last one used in each project. */
  private readonly homes = new Map<vscode.Terminal, string>();
  private readonly latest = new Map<string, vscode.Terminal>();
  /** VS Code has asked for a terminal that isn't there yet. */
  private isExpected = false;
  /** The way into the dev container of the project on show. */
  private entrance: Entrance | undefined;
  /** What Collie found out before about the way into each project, so that it needn't ask docker again. Undefined for one without a container. */
  private readonly ways = new Map<string, Entrance | undefined>();
  /** The dev containers that were running a moment ago. */
  private running: Container[] = [];
  /** The containers that know the project's folder by its name on this computer. */
  private readonly named = new Set<string>();
  /** The projects that Claude Code was asked about, whether the person trusts them. Its extension asks once per window too. */
  private readonly asked = new Set<string>();
  private readonly prepared = new Set<string>();
  /** When each project's chats were last copied, and what is being copied now. */
  private readonly copiedAt = new Map<string, number>();
  private readonly copying = new Map<string, Copying>();
  /** Puts Source Control in order after a change of the project. */
  private sorting = Promise.resolve();
  /** While one project takes the place of another. */
  isBusy = false;
  private isReady = false;
  /** VS Code asks for the window's first terminal early. This resolves once Collie knows where terminals belong. */
  private readonly knowsWay: Promise<void>;
  private setOut = () => {};

  constructor(around: Surroundings) {
    this.around = around;
    this.isHere = vscode.workspace.workspaceFile?.fsPath === around.one.file;
    this.knowsWay = this.root === undefined ? Promise.resolve() : new Promise((resolve) => (this.setOut = resolve));
    const provideTerminalProfile = async () => {
      this.isExpected = this.root !== undefined;
      await this.knowsWay;
      return new vscode.TerminalProfile(this.terminalHere());
    };
    this.disposables = [vscode.window.registerTerminalProfileProvider("collie.terminal", { provideTerminalProfile })];
    if (!this.isHere) return;
    this.disposables.push(
      // Those that are there before Collie is ready are looked at then.
      vscode.window.onDidOpenTerminal((t) => {
        if (this.root === undefined || !this.isReady || isHidden(t)) return;
        this.homes.set(t, this.root);
        this.isExpected = false;
      }),
      vscode.window.onDidChangeActiveTerminal((t) => t && this.latest.set(this.homes.get(t) ?? "", t)),
      vscode.window.onDidCloseTerminal((t) => {
        for (const [root, last] of this.latest) if (last === t) this.latest.delete(root);
        this.homes.delete(t);
      }),
    );
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
  }

  /** The project on show. */
  get root(): string | undefined {
    const folder = this.isHere ? vscode.workspace.workspaceFolders?.[1]?.uri.fsPath : undefined;
    return folder === undefined ? undefined : projectOf(folder).root;
  }

  /** Puts this project in the place of the one on show. False if VS Code refuses. */
  async show(root: string): Promise<boolean> {
    this.isBusy = true;
    try {
      const { root: before } = this;
      // First the tabs, then the folder: with a file of a project still open, VS Code keeps that project in Source Control.
      const tabs = before === undefined ? undefined : await putAway();
      if (!(await changeFolder(root))) {
        if (tabs) await bringBack(tabs);
        return false;
      }
      if (tabs) await this.around.memory.update(TABS + before, tabs);
      // Nobody waits for it, but one after the other.
      this.sorting = this.sorting.then(() => showOnlyThoseOf(root, before, this.around.memory)).catch((e: Error) => this.around.log.warn(`Source Control: ${e.message}`));
      await Promise.all([this.point(root), this.bringTabs(root)]);
      await this.showTerminal(root);
      return true;
    } finally {
      this.isBusy = false;
    }
  }

  /** From now on, new chats start in this project. True if they couldn't until now: its container was stopped, or the person hadn't said that they trust it. */
  async point(root: string): Promise<boolean> {
    const { one } = this.around;
    if (!this.isReady) for (const t of vscode.window.terminals) this.recognize(t);
    this.isReady = true;
    const way = await this.enter(root);
    this.entrance = way === "unreachable" ? undefined : way;
    this.setOut();
    if (way === "unreachable" && one.isInContainer(root)) one.showAsBefore(root);
    else one.show(root, this.entrance && startScript(claudeIn(this.entrance, "-i")));
    if (way !== "unreachable") this.copyChats(root);
    const isNew = way !== "unreachable" && (await this.askForTrust(root));
    return isNew || (typeof way === "object" && !way.isRunning);
  }

  /** Asks whether the person trusts the project, unless they said so before. True if they say yes now. */
  async askForTrust(root: string): Promise<boolean> {
    const { one } = this.around;
    const claude = this.around.claude();
    if (!claude) return false;
    if (one.isTrusted(root)) {
      // Only to make sure, so nobody has to wait for it.
      if (!this.asked.has(root)) void this.readTrust(root, claude);
      return false;
    }
    const trust = await this.readTrust(root, claude);
    if (!trust || trust.trusted) return false;
    const go = "Trust Project";
    const detail = "Before each chat, Claude Code reads the project's own settings. They can run programs: hooks, helper commands and MCP servers. Say yes only if you made this project or know who did.";
    if ((await vscode.window.showWarningMessage(`Do you trust ${projectOf(root).name}, so that Claude Code can work in it?`, { modal: true, detail }, go)) !== go) return false;
    await recordTrust([one.startOf(root), claude], root, trust);
    one.setTrusted(root, true);
    return true;
  }

  private async readTrust(root: string, claude: string): Promise<Trust | undefined> {
    const { one } = this.around;
    this.asked.add(root);
    const trust = await readTrust([one.startOf(root), claude], root);
    one.setTrusted(root, trust?.trusted ?? false);
    return trust;
  }

  /** Shows the files that were open in the project the last time. */
  async bringTabs(root: string): Promise<void> {
    await this.around.memory.update("shown", root);
    const tabs = this.around.memory.get<Tabs>(TABS + root);
    if (tabs) await bringBack(tabs);
  }

  /** Finds out now what showing these projects will need, so that it is quick when someone wants to see them. Once for each. */
  async prepare(roots: string[]): Promise<void> {
    const { one, log } = this.around;
    const [docker, claude] = [this.around.docker(), this.around.claude()];
    for (const root of roots) {
      if (this.prepared.has(root) || this.ways.has(root) || root === this.root || !fs.existsSync(root)) continue;
      this.prepared.add(root);
      try {
        const way = docker ? await findEntrance(docker, root) : undefined;
        if (this.ways.has(root) || (way && !way.isRunning)) continue;
        if (way) await this.nameLikeHere(way);
        one.know(root, way && startScript(claudeIn(way, "-i")));
        this.ways.set(root, way);
        if (claude) await this.readTrust(root, claude);
        this.copyChats(root);
        await this.copying.get(root)?.all;
      } catch (e) {
        log.warn(`Nothing prepared for ${root}: ${(e as Error).message}`);
      }
    }
  }

  /** Whether the tabs in this window are those of another project: VS Code brought them back, and another project came on show while the window was closed. */
  get isUnsettled(): boolean {
    return this.root !== undefined && this.around.memory.get("shown") !== this.root;
  }

  // Terminals

  async showTerminal(root: string): Promise<void> {
    const find = () => this.latest.get(root) ?? [...this.homes].find(([t, home]) => home === root && t.exitStatus === undefined)?.[0];
    if (!find() && !this.around.isSetUp()) return;
    if (!find() && this.isExpected) await nextTerminal();
    const own = find();
    const terminal = own ?? vscode.window.createTerminal(this.terminalHere());
    this.homes.set(terminal, root);
    this.latest.set(root, terminal);
    terminal.show(true);
  }

  /** When VS Code restarts its extensions, after an update for example, the terminals stay. They say where they were opened. */
  private recognize(t: vscode.Terminal): void {
    if (isHidden(t)) return;
    const { name, cwd, shellPath } = t.creationOptions as vscode.TerminalOptions;
    const folder = typeof cwd === "string" ? cwd : cwd?.fsPath;
    const isIts = (root: string) => root === folder || (folder === undefined && shellPath === IN_CONTAINER && name === projectOf(root).name);
    const root = this.around.listed().find(isIts);
    if (root === undefined) return;
    this.homes.set(t, root);
    this.latest.set(root, t);
  }

  private terminalHere(): vscode.TerminalOptions {
    const { root } = this;
    if (root === undefined) return {};
    // After a restart, VS Code would bring back the terminals of all projects, and not say which is whose.
    const look = { name: projectOf(root).name, isTransient: true };
    if (!this.entrance) return { ...look, cwd: root };
    // When the container stops, VS Code would show an error with all of this in it. Collie says it better.
    return { ...look, shellPath: IN_CONTAINER, shellArgs: ["-c", '"$@"; exit 0', "sh", ...shellIn(this.entrance)] };
  }

  /** What to run for Claude Code in a terminal, if the project is in a container. */
  claudeInside(): string[] | undefined {
    return this.entrance && claudeIn(this.entrance, "-it");
  }

  // Dev containers

  /** Undefined for a project that has no container. `isRunning` is how the container was found. */
  private async enter(root: string): Promise<(Entrance & { isRunning: boolean }) | "unreachable" | undefined> {
    const { log } = this.around;
    const { name } = projectOf(root);
    const docker = this.around.docker();
    if (!docker) return undefined;
    const up = this.running.filter((c) => projectOf(c.folder).root === root).map((c) => c.id);
    const known = this.ways.get(root);
    if (known && up.includes(known.container.id)) return { ...known, isRunning: true };
    if (this.ways.has(root) && !known && !up.length) return undefined;
    try {
      const found = await findEntrance(docker, root);
      this.ways.set(root, found);
      if (!found) return undefined;
      if (!found.isRunning) {
        const title = `Starting the dev container of ${name}…`;
        await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title }, () => startContainer(found));
      }
      await this.nameLikeHere(found);
      log.info(`${name} works in the container ${found.container.id}, as ${found.container.user} in ${found.container.mount}.`);
      return found;
    } catch (e) {
      log.warn(`The dev container of ${root}: ${(e as Error).message}`);
      if (!wantsContainer(root) && !this.around.one.isInContainer(root)) return undefined;
      this.offer(root, `Collie can't reach the dev container of ${name}. Is Docker running?`, "Try Again");
      return "unreachable";
    }
  }

  private async nameLikeHere(way: Entrance): Promise<void> {
    const { id, folder } = way.container;
    if (this.named.has(id)) return;
    this.named.add(id);
    await nameLikeHere(way).catch((e: Error) => this.around.log.warn(`No second name for ${folder} in its container: ${e.message}`));
  }

  private offer(root: string, text: string, button: string): void {
    void vscode.window.showWarningMessage(text, button).then(async (choice) => {
      if (!choice || this.root !== root) return;
      await this.point(root);
      if (!this.entrance) return;
      await this.showTerminal(root);
      this.around.onReachable();
    });
  }

  /** Called every few seconds, with the dev containers that are running. */
  async look(running: Container[]): Promise<void> {
    const { root } = this;
    this.running = running;
    if (root === undefined || this.isBusy || !this.isReady) return;
    this.isBusy = true;
    try {
      const now = running.find((c) => projectOf(c.folder).root === root);
      // Someone opened the container, or built a new one.
      if (now && now.id !== this.entrance?.container.id) {
        if (await this.point(root)) this.around.onReachable();
      } else if (now) this.copyChats(root);
      else if (this.entrance) await this.noticeStop(root, this.entrance);
    } finally {
      this.isBusy = false;
    }
  }

  /** Unless someone changed it, closing a container's window stops the container. */
  private async noticeStop(root: string, { docker }: Entrance): Promise<void> {
    const found = await findEntrance(docker, root).catch(() => undefined);
    if (found?.isRunning) return;
    this.entrance = undefined;
    if (!found) await this.point(root); // it is gone altogether
    else this.offer(root, `The dev container of ${projectOf(root).name} has stopped, and the chats in it too. VS Code stops a container when you close its window.`, "Start It Again");
  }

  /** Copies the project's chats out of its container, unless that was just done. Nobody waits for it. */
  private copyChats(root: string): void {
    const { one, log } = this.around;
    const way = this.ways.get(root);
    const [now, last] = [Date.now(), this.copiedAt.get(root)];
    if (!way || this.copying.has(root) || (last !== undefined && now - last < COPY_MS)) return;
    const minutes = last === undefined ? FIRST_MINUTES : Math.ceil((now - last) / 60_000) + 1;
    const arrived = new Set<string>();
    const listeners = new Set<() => void>();
    const copy = async () => {
      try {
        for await (const id of copyChats(way, one.chatsOf(root), minutes)) {
          arrived.add(id);
          for (const tell of listeners) tell();
        }
        this.copiedAt.set(root, now);
      } catch (e) {
        log.warn(`Couldn't copy all chats of ${root} out of its container: ${(e as Error).message}`);
      } finally {
        this.copying.delete(root);
      }
    };
    this.copying.set(root, { arrived, listeners, all: copy() });
  }

  /** Waits for a chat that is on its way out of the project's container. Without `id`, for the newest one from Claude Code's extension. */
  async waitForChat(root: string, id?: string): Promise<void> {
    const copying = this.copying.get(root);
    if (!copying) return;
    const { arrived, listeners, all } = copying;
    // The newest come first, so whichever is there first is the one.
    const isThere = () => (id === undefined ? arrived.size > 0 && !this.around.one.chatsIn(root).next().done : arrived.has(id));
    if (isThere()) return;
    let tell = () => {};
    const enough = new Promise<void>((resolve) => (tell = () => isThere() && resolve()));
    listeners.add(tell);
    await Promise.race([enough, all]);
    listeners.delete(tell);
  }
}

/**
 * Other extensions keep terminals for themselves, which nobody sees. The one for Python has some in the window's first
 * folder. To show such a terminal is to bring it into view for good.
 */
const isHidden = ({ creationOptions: o }: vscode.Terminal) => "hideFromUser" in o && o.hideFromUser === true;

/** The one that VS Code is about to open. Waits for it, but not forever. */
async function nextTerminal(): Promise<void> {
  await new Promise<void>((resolve) => {
    const done = () => {
      listener.dispose();
      clearTimeout(timer);
      resolve();
    };
    const listener = vscode.window.onDidOpenTerminal((t) => isHidden(t) || done());
    const timer = setTimeout(done, 4000);
  });
}

/** Resolves once the window has the new folder. VS Code may ask first whether the person trusts it. False if VS Code refuses. */
async function changeFolder(root: string): Promise<boolean> {
  const isRoot = () => vscode.workspace.workspaceFolders?.[1]?.uri.fsPath === root;
  const others = (vscode.workspace.workspaceFolders ?? []).length - 1;
  let stop = () => {};
  const changed = new Promise<boolean>((resolve) => {
    const listener = vscode.workspace.onDidChangeWorkspaceFolders(() => resolve(isRoot()));
    // Extensions see the new folder at once. If VS Code refuses, it is gone again.
    const timer = setInterval(() => !isRoot() && resolve(false), 500);
    stop = () => {
      listener.dispose();
      clearInterval(timer);
    };
  });
  try {
    if (!vscode.workspace.updateWorkspaceFolders(1, others, { uri: vscode.Uri.file(root) })) throw new Error(`VS Code can't open ${root}`);
    return await changed;
  } finally {
    stop();
  }
}
