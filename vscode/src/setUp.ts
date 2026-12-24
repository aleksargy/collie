// Puts VS Code's panes in place, makes this window ready for work, and takes it all back when someone starts over.

import * as fs from "node:fs";
import * as path from "node:path";
import * as vscode from "vscode";
import { changesFor, TERMINAL_KEYS, terminalKeys } from "./calm.ts";
import { bringBack, clearBar, giveThird, openChatBar, putBack, putInPlace, tidyComments } from "./layout.ts";
import { ask, complain, inform, warn } from "./messages.ts";
import { OneWindow, TITLE } from "./oneWindow.ts";
import type { Parts } from "./parts.ts";
import { projectOf } from "./projects.ts";
import { THEMES } from "./themes.ts";
import { RESET, SET_UP } from "./windows.ts";

export class SetUp {
  private readonly collie: Parts;
  /** The names of all of Collie's settings. */
  private readonly settings: string[];
  private wasSetUp: boolean | undefined;
  private isPuttingInPlace = false;

  constructor(collie: Parts, settings: string[]) {
    this.collie = collie;
    this.settings = settings;
  }

  /** "Set Up the Window". */
  async start(): Promise<void> {
    const { chatPane, one, projectList, room, shared, stage, terminals, windows } = this.collie;
    if (!projectList.roots.length) await projectList.pick();
    const listed = projectList.roots;
    const root = windows.here && listed.includes(windows.here) ? windows.here : listed[0];
    if (root === undefined) return;
    if (!stage.isHere) {
      // Collie's window does it: a window without a folder has no list of files to move.
      if (await windows.mayLeave()) await windows.toCollies(root, SET_UP);
      return;
    }
    await isTrusted();
    const isMoving = shared.panes === "old";
    if ((isMoving || one.hasOldName) && !(await windows.mayMoveChat())) return;
    if (one.hasOldName) {
      one.takeNewName();
      await windows.openCollies(root, SET_UP);
      return;
    }
    this.isPuttingInPlace = true;
    try {
      await putInPlace();
      shared.panes = "inPlace";
      shared.hasNewComments();
      await this.calmDown();
      await clearBar();
      this.collie.redraw();
      await terminals.show(root);
      await this.arrange();
    } finally {
      this.isPuttingInPlace = false;
    }
    room.isBack();
    await this.widen();
    if (isMoving) await chatPane.showLast();
  }

  /**
   * Gives Collie's side a third of the window, as soon as its pane has said how wide it is. After that, it is as wide as the
   * person makes it.
   */
  async widen(): Promise<void> {
    const { room, shared, stage, windows } = this.collie;
    if (!stage.isHere || !shared.isSetUp || !windows.isReady || this.isPuttingInPlace || !room.sizes || !shared.isToWiden()) return;
    await giveThird(room.sizes);
    await this.showPane();
    room.isBack();
  }

  /** Up to 0.10, the pane had colours of its own. Those are still there for whoever wants them. */
  async takeNewLook(): Promise<void> {
    const { settings, shared } = this.collie;
    if (!shared.hasNewLook() || !settings.hasOwnTheme) return;
    const before = settings.theme;
    await settings.setTheme("vscode");
    const back = `Back to ${THEMES[before]}`;
    void inform("Collie now has the colours of your VS Code theme. You can change that in Collie's settings.", back).then((choice) => {
      if (choice) void settings.setTheme(before);
    });
  }

  /** "Put VS Code's Panes Back". */
  async undo(): Promise<void> {
    await putBack();
    this.collie.shared.panes = "untouched";
    this.collie.redraw();
    await this.calmDown();
    await this.showPane();
    this.collie.draw();
  }

  /** Someone may have done one of these in another window. Without its panes, this one needs VS Code's bars. */
  async follow(): Promise<void> {
    const { isSetUp } = this.collie.shared;
    const isNew = this.wasSetUp !== undefined && this.wasSetUp !== isSetUp;
    this.wasSetUp = isSetUp;
    if (isNew) await this.calmDown();
  }

  async showPane(): Promise<void> {
    await vscode.commands.executeCommand("collie.pane.focus");
  }

  /** Whether VS Code's own bars are hidden here. */
  get isBare(): boolean {
    const { settings, shared, stage } = this.collie;
    return stage.isHere && shared.isSetUp && settings.isCalm;
  }

  /** Hides what VS Code shows around the work, or brings it back. Only in Collie's window. Without Collie's panes in place, the icon bar is the way to them. */
  async calmDown(isCalm = this.collie.settings.isCalm && this.collie.shared.isSetUp): Promise<void> {
    if (!this.collie.stage.isHere) return;
    const settings = vscode.workspace.getConfiguration();
    const keys = settings.inspect<string[]>(TERMINAL_KEYS);
    const changes = changesFor(isCalm, (n) => settings.inspect(n)?.workspaceValue);
    const newKeys = terminalKeys(keys?.globalValue, keys?.workspaceValue);
    if (newKeys) changes.push([TERMINAL_KEYS, newKeys]);
    for (const [name, value] of changes) {
      // Not every version of VS Code has them all.
      await settings.update(name, value, vscode.ConfigurationTarget.Workspace).then(undefined, (e: Error) => this.collie.log.info(e.message));
    }
  }

  /** VS Code has words like "activeRepositoryName" for this, but they can stay at the last project. */
  async nameWindow(root: string): Promise<void> {
    const settings = vscode.workspace.getConfiguration();
    const { name } = projectOf(root);
    if (settings.inspect(TITLE)?.workspaceValue === name) return;
    await settings.update(TITLE, name, vscode.ConfigurationTarget.Workspace).then(undefined, (e: Error) => this.collie.log.info(e.message));
  }

  /** Opens the panes that every project's window should have: Collie on the left, and the chat on the right. */
  private async arrange(): Promise<void> {
    await openChatBar();
    await this.showPane();
    this.collie.draw();
  }

  /** A window that VS Code opens or restores may show other panes, or none. */
  async prepareWindow(): Promise<void> {
    const { claudeCode, log, navigation, room, shared, stage, windows } = this.collie;
    const isCollies = stage.isHere && windows.here !== undefined;
    const connect = () => claudeCode.connect().catch((e: Error) => void complain(e.message));
    if (isCollies && !vscode.workspace.isTrusted) {
      await this.showPane();
      await isTrusted();
      // Before any chat starts, or it starts in the empty folder.
      await claudeCode.arrives();
      await connect();
      if (shared.isSetUp) await this.arrange();
    } else {
      if (shared.isSetUp) await this.arrange();
      else if (shared.welcome() || stage.isHere) await this.showPane();
      if (!isCollies) return;
      await connect();
    }
    await this.calmDown(); // a window from an older Collie doesn't have these settings yet
    if (shared.panes === "withoutChanges") {
      await bringBack();
      shared.panes = "inPlace";
      await this.showPane();
    }
    if (windows.here) await this.nameWindow(windows.here);
    await navigation.refresh(windows.here, true);
    if (shared.isSetUp && shared.hasNewComments()) {
      await tidyComments().catch((e: Error) => log.warn(e.message));
      await this.showPane();
    }
    room.resume();
  }

  /** "Start Over…". */
  async startOver(): Promise<void> {
    const { claudeCode, memory, notebook, shared, stage, storage, windows } = this.collie;
    const collies = windows.all().find((w) => w.isCollies && w.pid !== process.pid);
    if (collies) {
      await windows.goTo(collies, RESET);
      return;
    }
    const unsaved = vscode.workspace.textDocuments.filter((d) => d.isDirty).map((d) => path.basename(d.fileName));
    if (stage.isHere && unsaved.length) {
      void warn(`${unsaved.join(", ")} ${unsaved.length === 1 ? "isn't" : "aren't"} saved yet, and starting over closes this window's files. Save first, and then start over.`);
      return;
    }
    const go = "Reset Everything";
    const notes = notebook.shared;
    const parts = [
      "This resets Collie's settings, and forgets your list of projects, your groups and which chats you archived. VS Code's panes go back to their old places.",
      notes > 0 && `The copies of the ${notes === 1 ? "note" : `${notes} notes`} you shared are deleted, unless they were changed. The originals stay.`,
      stage.isHere && "This window closes its project. Chats that are at work in it stop.",
      "Your projects and your chats stay. You can't undo this.",
    ];
    const detail = parts.filter(Boolean).join("\n\n");
    if (!(await ask("Start over with Collie, as if it were new?", detail, go))) return;

    this.collie.stop();
    try {
      this.collie.one = OneWindow.in(storage);
      const update = (name: string) => vscode.workspace.getConfiguration().update(name, undefined, vscode.ConfigurationTarget.Global);
      for (const name of this.settings) await update(name);
      await claudeCode.disconnect();
      // Collie 0.5 set this.
      if (vscode.workspace.getConfiguration().inspect("window.newWindowDimensions")?.globalValue === "inherit") await update("window.newWindowDimensions");
      // From here on nothing asks VS Code for something that it could refuse, as it does with a mistake in the settings.
      await notebook.clear();
      if (shared.isSetUp) await putBack();
      for (const key of memory.keys()) await memory.update(key, undefined);
      shared.clear();
      for (const old of ["1", "2"]) fs.rmSync(path.join(storage, old), { recursive: true, force: true });
      this.collie.one.remove();
    } catch (e) {
      this.collie.start();
      throw e;
    }
    await vscode.commands.executeCommand(stage.isHere ? "workbench.action.closeFolder" : "workbench.action.reloadWindow");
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
export function askForTrust(): void {
  const terminal = vscode.window.createTerminal({ name: "Collie", isTransient: true });
  const listener = vscode.workspace.onDidGrantWorkspaceTrust(() => {
    listener.dispose();
    terminal.dispose();
  });
}
