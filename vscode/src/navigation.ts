// Gets the person to a project or to a chat, wherever it is.

import * as os from "node:os";
import * as vscode from "vscode";
import { hostOf } from "./host.ts";
import type { Parts } from "./parts.ts";
import { projectOf, transcriptOf } from "./projects.ts";
import type { Row } from "./rows.ts";
import { ancestorsOf, whereIs } from "./where.ts";
import { OLD, RESET, SET_UP, SHOW, START } from "./windows.ts";

export class Navigation {
  private readonly collie: Parts;
  /** Changing the project takes a moment. Of several clicks in that time, only the last one counts. */
  private turn = Promise.resolve();
  private turns = 0;
  /** The project that is about to come on show. */
  going: string | undefined;
  /** The tabs in which background chats are open. */
  private readonly tabs = new Map<string, vscode.Terminal>();

  constructor(collie: Parts) {
    this.collie = collie;
  }

  /** Shows the project in Collie's window. Then that window does what the message says. */
  async go(root: string, message?: string): Promise<void> {
    const { chatPane, stage, windows } = this.collie;
    if (root === windows.here) {
      const isNew = stage.isHere && (await stage.askForTrust(root));
      if (message) await this.obey(message);
      else if (isNew) await chatPane.showLast();
    } else if (process.platform === "win32") await windows.openAlone(root, message); // Collie's window needs a Unix shell
    else if (stage.isHere) await this.change(root, message);
    else if (await windows.mayLeave()) await windows.toCollies(root, message);
  }

  /** In Collie's window: puts another project in the place of the one on show. */
  private change(root: string, message?: string): Promise<void> {
    const { chatPane, log, reading, room, setUp, stage } = this.collie;
    const mine = ++this.turns;
    this.going = root;
    this.collie.draw();
    this.turn = this.turn.then(async () => {
      if (mine !== this.turns) return;
      const start = Date.now();
      try {
        reading.dispose();
        await chatPane.remember();
        const isThere = await stage.show(root);
        if (mine === this.turns) this.going = undefined;
        if (!isThere) return;
        void room.settle();
        void setUp.nameWindow(root);
        this.collie.redraw();
        if (message) await this.obey(message);
        else await chatPane.showLast();
        log.info(`${projectOf(root).name} is on show after ${Date.now() - start} ms.`);
      } catch (e) {
        log.error(e as Error);
        void vscode.window.showErrorMessage(`Collie couldn't change to ${projectOf(root).name}: ${(e as Error).message}`);
      } finally {
        if (mine === this.turns) this.going = undefined;
        this.collie.draw();
      }
    });
    return this.turn;
  }

  /** What another window, or a click on a Mac notification, asked for. */
  async obey(message: string): Promise<void> {
    const { chatPane, chats, setUp, shared } = this.collie;
    if (message === START) await chatPane.startNew();
    else if (message === SET_UP) await setUp.start();
    else if (message === RESET) await setUp.startOver();
    else if (message.startsWith(SHOW)) {
      const root = message.slice(SHOW.length);
      await this.go(root, shared.receive(root, Date.now()));
    } else if (message.startsWith(OLD)) await chatPane.showOld(message.slice(OLD.length));
    else {
      const row = chats.shown.find((r) => r.key === message);
      if (row) await this.open(row);
    }
  }

  // Going to a chat

  /** `name` is as in `nameOf`. */
  async openNamed(root: string, name: string): Promise<void> {
    const { chats } = this.collie;
    const row = chats.named(name);
    if (row) await this.open(row);
    else if (chats.has(root, name)) await this.go(root, OLD + name);
  }

  async open(row: Row): Promise<void> {
    const { chatPane, chats, log, projectList, stage, windows } = this.collie;
    if (row.bucket === "finished") chats.see([row]);
    const { agent } = row.entry;
    const where = whereIs(agent, await ancestorsOf(agent), await windows.me(), windows.all());
    log.info(`Going to “${row.title}” (${row.key}), found in: ${where.in}`);
    // A background chat can be opened anywhere, so open it with the rest of its project.
    if (row.root !== windows.here && (where.in === "background" || (stage.isHere && (where.in === "chat" || where.in === "terminal")))) {
      await projectList.add(row.root); // this window only shows projects on the list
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
        if (!(await chatPane.showRunning(row.key, agent.sessionId ?? ""))) void vscode.window.showErrorMessage("Collie needs the Claude Code extension to show this chat.");
        break;
      case "window":
        if (!(await windows.goTo(where.window, row.key))) {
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
        if (stage.isHere && row.root !== windows.here && projectList.has(row.root)) await this.go(row.root);
        await this.read(row);
        break;
      }
    }
  }

  /** Shows a chat that this window can't open: what was said in it, and where it is. */
  private async read({ key, title, entry: { agent } }: Row): Promise<void> {
    const { kind, url } = hostOf(agent);
    const where = {
      claudeApp: "This chat runs in the Claude app, not in VS Code. You can read along here.",
      terminal: `This chat runs in a terminal outside VS Code, in ${agent.cwd.replace(os.homedir(), "~")}. You can read along here.`,
      other: "Another program runs this chat, outside VS Code. You can read along here.",
    }[kind];
    const file = this.collie.chats.transcriptOf(agent) ?? transcriptOf(agent);
    await this.collie.reading.show({ key, title, file, where, ...(url ? { url } : {}) });
  }

  private attach(row: Row, id: string): void {
    let tab = this.tabs.get(row.key);
    if (!tab || tab.exitStatus !== undefined) {
      tab = this.collie.chatPane.runInTab(row.title, vscode.Uri.file(row.entry.agent.cwd), ["attach", id]);
      if (tab) this.tabs.set(row.key, tab);
    }
    tab?.show();
  }

  /** The tab in which a background chat is open. `key` is that of its row. */
  tabOf(key: string): vscode.Terminal | undefined {
    return this.tabs.get(key);
  }
}
