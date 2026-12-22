// Collie's window at work: shows a project's files, open tabs and terminal in place of another's. See oneWindow.ts.

import * as vscode from "vscode";
import type { Container } from "./containers.ts";
import { claudeIn, copyChats, findEntrance, nameLikeHere, shellIn, startContainer, wantsContainer, type Entrance } from "./entrance.ts";
import { startScript, type OneWindow } from "./oneWindow.ts";
import { projectOf } from "./projects.ts";
import { bringBack, putAway, type Tabs } from "./tabs.ts";
import { readTrust, recordTrust } from "./trust.ts";

const TABS = "tabs:";
const COPY_MS = 20_000;
/** The first time, copy the chats of the last 30 days. */
const FIRST_MINUTES = 30 * 24 * 60;

export interface Surroundings {
  one: OneWindow;
  memory: vscode.Memento;
  log: vscode.LogOutputChannel;
  docker: () => string | undefined;
  /** The claude that Claude Code's extension runs. */
  claude: () => string | undefined;
  /** Whether the person wants the terminal next to the chat. */
  isSetUp: () => boolean;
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
  /** The way into the dev container of the project on show. */
  private entrance: Entrance | undefined;
  private copiedAt = 0;
  private isBusy = false;
  private isReady = false;
  /** VS Code asks for the window's first terminal early. This resolves once Collie knows where terminals belong. */
  private readonly knowsWay: Promise<void>;
  private setOut = () => {};

  constructor(around: Surroundings) {
    this.around = around;
    this.isHere = vscode.workspace.workspaceFile?.fsPath === around.one.file;
    this.knowsWay = this.root === undefined ? Promise.resolve() : new Promise((resolve) => (this.setOut = resolve));
    const provideTerminalProfile = async () => {
      await this.knowsWay;
      return new vscode.TerminalProfile(this.terminalHere());
    };
    this.disposables = [vscode.window.registerTerminalProfileProvider("collie.terminal", { provideTerminalProfile })];
    if (!this.isHere) return;
    this.disposables.push(
      vscode.window.onDidOpenTerminal((t) => this.root !== undefined && this.homes.set(t, this.root)),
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
      if (!(await changeFolder(root))) return false;
      if (before !== undefined) await this.around.memory.update(TABS + before, await putAway());
      await this.point(root);
      await this.settle(root);
      return true;
    } finally {
      this.isBusy = false;
    }
  }

  /** From now on, new chats start in this project. True if they couldn't until now: its container was stopped, or the person hadn't said that they trust it. */
  async point(root: string): Promise<boolean> {
    const { one } = this.around;
    this.isReady = true;
    const way = await this.enter(root);
    this.entrance = way === "unreachable" ? undefined : way;
    this.setOut();
    if (way === "unreachable" && one.isInContainer(root)) one.showAsBefore(root);
    else one.show(root, this.entrance && startScript(claudeIn(this.entrance, "-i")));
    this.copiedAt = 0;
    await this.copyChats(root);
    const isNew = way !== "unreachable" && (await this.askForTrust(root));
    return isNew || (typeof way === "object" && !way.isRunning);
  }

  /** Asks whether the person trusts the project, unless they said so before. True if they say yes now. */
  async askForTrust(root: string): Promise<boolean> {
    const claude = this.around.claude();
    if (!claude) return false;
    const command = [this.around.one.start, claude];
    const trust = await readTrust(command, root);
    if (!trust || trust.trusted) return false;
    const go = "Trust Project";
    const detail = "Before each chat, Claude Code reads the project's own settings. They can run programs: hooks, helper commands and MCP servers. Say yes only if you made this project or know who did.";
    if ((await vscode.window.showWarningMessage(`Do you trust ${projectOf(root).name}, so that Claude Code can work in it?`, { modal: true, detail }, go)) !== go) return false;
    await recordTrust(command, root, trust);
    return true;
  }

  /** Shows the open files and the terminal of the project whose folder is open. */
  async settle(root: string): Promise<void> {
    await this.around.memory.update("shown", root);
    const tabs = this.around.memory.get<Tabs>(TABS + root);
    if (tabs) await bringBack(tabs);
    await this.showTerminal(root);
  }

  /** Whether the tabs in this window are those of another project: VS Code brought them back, and another project came on show while the window was closed. */
  get isUnsettled(): boolean {
    return this.root !== undefined && this.around.memory.get("shown") !== this.root;
  }

  // Terminals

  async showTerminal(root: string): Promise<void> {
    const find = () => this.latest.get(root) ?? [...this.homes].find(([t, home]) => home === root && t.exitStatus === undefined)?.[0];
    if (!find() && !this.around.isSetUp()) return;
    if (!vscode.window.terminals.length) await firstTerminal();
    const own = find();
    const terminal = own ?? vscode.window.createTerminal(this.terminalHere());
    this.homes.set(terminal, root);
    this.latest.set(root, terminal);
    terminal.show(true);
  }

  private terminalHere(): vscode.TerminalOptions {
    const { root } = this;
    if (root === undefined) return {};
    // After a restart, VS Code would bring back the terminals of all projects, and not say which is whose.
    const look = { name: projectOf(root).name, isTransient: true };
    if (!this.entrance) return { ...look, cwd: root };
    // When the container stops, VS Code would show an error with all of this in it. Collie says it better.
    return { ...look, shellPath: "/bin/sh", shellArgs: ["-c", '"$@"; exit 0', "sh", ...shellIn(this.entrance)] };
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
    try {
      const found = await findEntrance(docker, root);
      if (!found) return undefined;
      if (!found.isRunning) {
        const title = `Starting the dev container of ${name}…`;
        await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title }, () => startContainer(found));
      }
      await nameLikeHere(found).catch((e: Error) => log.warn(`No second name for ${root} in its container: ${e.message}`));
      log.info(`${name} works in the container ${found.container.id}, as ${found.container.user} in ${found.container.mount}.`);
      return found;
    } catch (e) {
      log.warn(`The dev container of ${root}: ${(e as Error).message}`);
      if (!wantsContainer(root) && !this.around.one.isInContainer(root)) return undefined;
      this.offer(root, `Collie can't reach the dev container of ${name}. Is Docker running?`, "Try Again");
      return "unreachable";
    }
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
    if (root === undefined || this.isBusy || !this.isReady) return;
    this.isBusy = true;
    try {
      const now = running.find((c) => projectOf(c.folder).root === root);
      // Someone opened the container, or built a new one.
      if (now && now.id !== this.entrance?.container.id) {
        if (await this.point(root)) this.around.onReachable();
      } else if (now) await this.copyChats(root);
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

  /** Copies the project's chats out of its container. */
  async copyChats(root: string, now = false): Promise<void> {
    const { entrance } = this;
    const age = Date.now() - this.copiedAt;
    if (!entrance || (!now && age < COPY_MS)) return;
    const minutes = this.copiedAt === 0 ? FIRST_MINUTES : Math.ceil(age / 60_000) + 1;
    this.copiedAt = Date.now();
    await copyChats(entrance, this.around.one.chatsOf(root), minutes).catch((e: Error) => this.around.log.warn(`Old chats: ${e.message}`));
  }
}

/** VS Code opens the first terminal by itself when the pane comes into view. Gives it a moment to do so. */
async function firstTerminal(): Promise<void> {
  await new Promise<void>((resolve) => {
    const done = () => {
      listener.dispose();
      clearTimeout(timer);
      resolve();
    };
    const listener = vscode.window.onDidOpenTerminal(done);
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
