// Collie's window at work: shows a project's files, open tabs, chat and terminal in place of another's. See oneWindow.ts.

import * as fs from "node:fs";
import * as vscode from "vscode";
import type { Container } from "./containers.ts";
import { claudeIn, startScriptOf, type Entrance } from "./entrance.ts";
import { ask, inform, meanwhile, warn } from "./messages.ts";
import type { Parts } from "./parts.ts";
import { projectOf } from "./projects.ts";
import { rememberThoseOf, showOnlyThoseOf } from "./repositories.ts";
import { readTrust, recordTrust, type Trust } from "./trust.ts";
import { together } from "./turns.ts";
import { Ways, type Way } from "./ways.ts";

/** After something went wrong, Collie waits this long before it prepares more projects. */
const BREAK_MS = 60_000;

export class Stage {
  /** Whether this window is Collie's. */
  readonly isHere: boolean;
  readonly ways: Ways;
  private readonly collie: Parts;
  /** The project that new chats start in, and where they run. */
  private pointed: { root: string; way: Way } | undefined;
  /** The projects that Claude Code was asked about, whether the person trusts them. Its extension asks once per window too. */
  private readonly asked = new Set<string>();
  private readonly prepared = new Set<string>();
  private isPreparing = false;
  private prepareAt = 0;
  /** Puts Source Control in order after a change of the project. */
  private sorting = Promise.resolve();
  /** While one project takes the place of another. */
  isBusy = false;
  /** Whether Collie has looked at what VS Code brought back with the window. */
  private isSettled = false;

  constructor(collie: Parts) {
    this.collie = collie;
    this.isHere = vscode.workspace.workspaceFile?.fsPath === collie.one.file;
    this.ways = new Ways(collie);
  }

  /** The project on show. */
  get root(): string | undefined {
    return this.isHere ? vscode.workspace.workspaceFolders?.[1]?.uri.fsPath : undefined;
  }

  /** Where the chats and terminals of the project on show run. */
  get way(): Way {
    return this.pointed && this.pointed.root === this.root ? this.pointed.way : { is: "here" };
  }

  /**
   * Puts this project on show, or what is still missing of it. As soon as its chats can start, it calls `showChat`.
   * `isWanted` turns false when the person wants another project. False if VS Code refuses.
   * `isAsked` is false when Collie does this by itself. Then no question gets in the way of what the person types.
   */
  async show(root: string, isWanted: () => boolean, showChat: () => Promise<void>, isAsked = true): Promise<boolean> {
    const { chatPane, one, openFiles, terminals } = this.collie;
    this.isBusy = true;
    try {
      const { root: before } = this;
      if (before !== undefined && !this.isSettled) await this.settle(before);
      this.isSettled = true;
      if (before !== root) {
        await this.leave(before);
        if (!isWanted()) return true;
        if (!(await this.takePlace(root, before))) return false;
      }
      const isNew = before !== root || this.pointed?.root !== root;
      // This moves the keyboard. What comes after it doesn't, but for the chat, where the person will type.
      const room = openFiles.isShown(root) ? undefined : openFiles.makeRoom(root);
      const chat = async () => {
        let terminal: Promise<void> | undefined;
        if (isNew || !isLasting(this.way)) {
          await together(room, this.point(root, isWanted, isAsked));
          // As long as its own isn't there, the one of the project before is.
          if (isWanted()) terminal = terminals.show(root);
        } else if (isAsked && (await this.askForTrust(root, true))) chatPane.hasStopped = true;
        await room;
        if (!isWanted()) return together(terminal);
        one.release();
        await together(showChat(), terminal);
      };
      // Nobody waits for these before they type. With many files, they take a while.
      const files = async () => {
        await room;
        if (!openFiles.isShown(root)) await openFiles.bringBack(root);
      };
      await together(chat(), files());
      return true;
    } finally {
      if (isWanted()) one.release();
      this.isBusy = false;
    }
  }

  /** Another project can have come on show while the window was closed, and after a crash VS Code brings back old tabs. */
  private async settle(root: string): Promise<void> {
    const { chatPane, openFiles } = this.collie;
    if (openFiles.areOthers) await openFiles.settle(root);
    else chatPane.root = root; // Claude Code has brought back the last chat by itself
  }

  private async leave(root: string | undefined): Promise<void> {
    const { one, openFiles, reading } = this.collie;
    one.hold(); // a new chat waits until it is clear which project it is for
    reading.dispose();
    if (root !== undefined) this.ways.copyChats(root);
    // First the tabs, then the folder: with a file of a project still open, VS Code keeps that project in Source Control.
    if (root !== undefined) await openFiles.putAway(root);
  }

  /** False if VS Code refuses. */
  private async takePlace(root: string, before: string | undefined): Promise<boolean> {
    const { chatPane, log, memory, openFiles, setUp } = this.collie;
    const warn = (e: Error) => log.warn(`Source Control: ${e.message}`);
    let isThere = false;
    try {
      if (before !== undefined) await rememberThoseOf(before, memory).catch(warn);
      isThere = await changeFolder(root);
    } finally {
      if (!isThere && before !== undefined) await openFiles.bringBack(before);
    }
    if (!isThere) return false;
    await chatPane.leave();
    void setUp.nameWindow(root);
    this.collie.redraw();
    // Nobody waits for it, but one after the other.
    this.sorting = this.sorting.then(() => showOnlyThoseOf(root, memory)).catch(warn);
    return true;
  }

  /** From now on, new chats start in this project. */
  private async point(root: string, isWanted: () => boolean, isAsked: boolean): Promise<void> {
    const { chatPane, one, terminals } = this.collie;
    const way = await this.ways.find(root);
    // Claude Code reads an old chat a moment after it was opened, and it looks for it in the project on show.
    await chatPane.hasRead();
    if (!isWanted()) return;
    this.pointed = { root, way };
    if ("entrance" in way) one.show(root, startScriptOf(way.entrance));
    else if (way.is !== "here" && way.isOnlyWay) one.showAsBefore(root);
    else one.show(root);
    if (way.is === "stopped") {
      this.pointed.way = { ...way, is: "starting" };
      chatPane.hasStopped = true; // it may have tried already
      terminals.containerStopped(way.entrance.container.id);
      void this.start(root, way.entrance);
    }
    terminals.start();
    if ("entrance" in way) terminals.goOn(root);
    if (way.is === "gone" || way.is === "unreachable") return this.tell(root, way);
    if (way.is === "starting" || way.is === "stopped") return; // whether someone trusts the project can only be asked in there
    this.ways.copyChats(root);
    const answer = this.askForTrust(root, isAsked).then((isNew) => {
      if (isNew) chatPane.hasStopped = true;
      return isNew;
    });
    if (isAsked) await answer;
    else void answer.then((isNew) => (isNew ? this.collie.navigation.refresh(root) : undefined)).catch((e) => this.collie.failed(e));
  }

  /** Asks whether the person trusts the project, unless they said so before. True if they say yes now. */
  async askForTrust(root: string, isModal: boolean): Promise<boolean> {
    const { one } = this.collie;
    const claude = this.collie.claudeCode.bundled();
    if (!claude) return false;
    if (one.isTrusted(root)) {
      // Only to make sure, so nobody has to wait for it.
      if (!this.asked.has(root)) void this.readTrust(root, claude);
      return false;
    }
    const trust = await this.readTrust(root, claude);
    if (!trust || trust.trusted) return false;
    const go = "Trust Project";
    const question = `Do you trust ${projectOf(root).name}, so that Claude Code can work in it?`;
    const detail = "Before each chat, Claude Code reads the project's own settings. They can run programs: hooks, helper commands and MCP servers. Say yes only if you made this project or know who did.";
    const isYes = isModal ? await ask(question, detail, go) : (await warn(`${question} ${detail}`, go)) === go;
    if (!isYes) return false;
    await recordTrust([one.startOf(root), claude], root, trust);
    one.setTrusted(root, true);
    return true;
  }

  private async readTrust(root: string, claude: string): Promise<Trust | undefined> {
    const { one } = this.collie;
    this.asked.add(root);
    const trust = await readTrust([one.startOf(root), claude], root);
    one.setTrusted(root, trust?.trusted ?? false);
    return trust;
  }

  /** Finds out now what showing these projects will need, so that it is quick when someone wants to see them. Once for each. */
  async prepare(roots: string[]): Promise<void> {
    if (this.isPreparing || Date.now() < this.prepareAt) return;
    this.isPreparing = true;
    const claude = this.collie.claudeCode.bundled();
    try {
      for (const root of roots) {
        if (this.prepared.has(root) || root === this.root || !fs.existsSync(root)) continue;
        if ((await this.ways.prepare(root)) && claude) await this.readTrust(root, claude);
        await this.ways.copied(root);
        this.prepared.add(root);
      }
    } catch (e) {
      this.collie.log.warn(`Nothing prepared: ${(e as Error).message}`);
      this.prepareAt = Date.now() + BREAK_MS;
    } finally {
      this.isPreparing = false;
    }
  }

  /**
   * What starts Claude Code in this project, also while another one is on show. Undefined if the person has to do something
   * first. Then they know what.
   */
  async commandFor(root: string, isAgain = false): Promise<{ command: string[]; container?: Container } | undefined> {
    const { one } = this.collie;
    const claude = this.collie.claudeCode.bundled() ?? this.collie.claudeCode.find();
    if (!claude) throw new Error("Collie can't find Claude Code on this computer.");
    const way = await this.ways.find(root);
    if (way.is === "stopped" && !isAgain) {
      await this.start(root, way.entrance);
      return this.commandFor(root, true);
    }
    if (way.is === "starting") void inform(`The dev container of ${projectOf(root).name} is still starting. Try again in a moment.`);
    else if (way.is !== "here" && way.is !== "ready") this.tell(root, way);
    if (way.is !== "here" && way.is !== "ready") return undefined;
    one.know(root, way.is === "ready" ? startScriptOf(way.entrance) : undefined);
    await this.askForTrust(root, true);
    if (!one.isTrusted(root) && (await this.readTrust(root, claude))?.trusted === false) return undefined;
    return { command: [one.startOf(root), claude], ...(way.is === "ready" ? { container: way.entrance.container } : {}) };
  }

  /** Whether a chat can start there without a question to the person, and without starting a container. */
  async isReadyFor(root: string): Promise<boolean> {
    if (!this.isHere || !this.collie.one.isTrusted(root) || this.ways.isDown(root)) return false;
    const { is } = await this.ways.find(root);
    return is === "here" || is === "ready";
  }

  // Dev containers

  /** What to run for Claude Code in a terminal, if the project is in a container. */
  claudeInside(): string[] | undefined {
    const { way } = this;
    return "entrance" in way ? claudeIn(way.entrance, "-it") : undefined;
  }

  /** Called every few seconds, with the dev containers that are running. */
  async look(running: Container[]): Promise<void> {
    const { chatPane, chats, navigation, terminals } = this.collie;
    this.ways.notice(running);
    for (const other of new Set(running.map((c) => projectOf(c.folder).root))) if (this.ways.hasNews(other, chats.all)) this.ways.copyChats(other);
    const { root, way } = this;
    if (root === undefined || this.isBusy || this.pointed?.root !== root || way.is === "starting") return;
    const last = "entrance" in way ? way.entrance.container.id : undefined;
    const now = this.ways.containerOf(root)?.id;
    if (now !== undefined && (now !== last || way.is !== "ready")) {
      // Someone opened the container, or built a new one. What was on show stopped with the old one.
      if (way.is !== "here") chatPane.hasStopped = true;
      if (last !== undefined && now !== last) terminals.containerStopped(last);
      this.pointed = undefined;
      await navigation.refresh(root);
    } else if (now !== undefined) {
      this.ways.copyChats(root);
      terminals.goOn(root); // it can have stopped and started between two looks
    } else if (way.is === "ready") await this.noticeStop(root, way);
  }

  /** Unless someone changed it, closing a container's window stops the container. */
  private async noticeStop(root: string, before: Way & { is: "ready" }): Promise<void> {
    const way = await this.ways.find(root);
    if (this.pointed?.way !== before || way.is === "ready") return;
    // If docker doesn't answer, the container can still be running, and all that is in it.
    if (way.is !== "unreachable") this.collie.terminals.containerStopped(before.entrance.container.id);
    this.collie.chatPane.hasStopped = true;
    if (way.is === "here") {
      this.pointed = undefined; // the project doesn't want a container any more
      await this.collie.navigation.refresh(root);
      return;
    }
    this.pointed = { root, way };
    this.tell(root, way);
  }

  /** Meanwhile, the project's chats and terminals wait. */
  private async start(root: string, entrance: Entrance): Promise<void> {
    const { log, navigation, one, terminals } = this.collie;
    const { name } = projectOf(root);
    one.hold(root);
    try {
      const title = `Starting the dev container of ${name}…`;
      await meanwhile(title, () => this.ways.start(root, entrance));
    } catch (e) {
      log.warn(`The dev container of ${root} can't start: ${(e as Error).message}`);
      if (this.pointed?.root === root) this.pointed.way = { is: "stopped", entrance };
      terminals.containerStopped(entrance.container.id);
      this.offer(root, `The dev container of ${name} can't start: ${(e as Error).message}`, "Try Again");
      return;
    } finally {
      one.release(root);
    }
    await navigation.refresh(root);
  }

  private tell(root: string, way: Way): void {
    const { name } = projectOf(root);
    if (way.is === "stopped") this.offer(root, `The dev container of ${name} has stopped, and the chats in it too. VS Code stops a container when you close its window.`, "Start It Again");
    if (way.is === "unreachable") this.offer(root, `Collie can't reach the dev container of ${name}. Is Docker running?`, "Try Again");
    // While VS Code builds a new one, there is none.
    if (way.is !== "gone" || this.collie.windows.all().some((w) => w.place !== undefined && projectOf(w.place).root === root)) return;
    const [build, stay] = ["Open Its Own Window", "Use This Computer"];
    const text = `The dev container of ${name} was deleted. You can still read its chats here. To build a new one, open the project in a window of its own and choose “Reopen in Container” there. Or have its chats run on this computer from now on.`;
    void warn(text, build, stay).then(async (choice) => {
      if (choice === build) await this.collie.windows.openAlone(root);
      if (choice !== stay) return;
      this.ways.stayHere(root);
      this.collie.chatPane.hasStopped = true;
      await this.collie.navigation.refresh(root);
    });
  }

  private offer(root: string, text: string, button: string): void {
    void warn(text, button).then((choice) => {
      if (choice && this.root === root) return this.collie.navigation.go(root);
    });
  }
}

/** Otherwise something was in the way, and may not be any more. */
const isLasting = (way: Way) => way.is === "here" || way.is === "ready";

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
