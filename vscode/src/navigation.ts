// Gets the person to a project or to a chat, wherever it is.

import * as os from "node:os";
import * as vscode from "vscode";
import { hostOf } from "./host.ts";
import { nextUp } from "./nextUp.ts";
import type { Parts } from "./parts.ts";
import { projectOf, transcriptOf } from "./projects.ts";
import type { Row } from "./rows.ts";
import { Turns } from "./turns.ts";
import { ancestorsOf, whereIs, type Where } from "./where.ts";
import { OLD, RESET, SET_UP, SHOW, START } from "./windows.ts";

export class Navigation {
  private readonly collie: Parts;
  private readonly turns: Turns;
  /** How often the person asked for something. What took a while to find doesn't come on top of a later click. */
  private asked = 0;
  /** Where the key took the person, as long as they haven't asked for anything else. */
  private last: { key: string; asked: number } | undefined;
  /** The tabs in which background chats are open. */
  private readonly tabs = new Map<string, vscode.Terminal>();

  constructor(collie: Parts) {
    this.collie = collie;
    this.turns = new Turns({
      show: async (root, isWanted, act) => (await collie.projectList.isThere(root)) && this.show(root, isWanted, act),
      failed: (root, e) => {
        collie.log.error(e as Error);
        void vscode.window.showErrorMessage(`Collie couldn't change to ${projectOf(root).name}: ${(e as Error).message}`);
      },
      onChange: () => collie.draw(),
    });
  }

  /** The project that is about to come on show. */
  get going(): string | undefined {
    return this.turns.going;
  }

  /** Shows the project in Collie's window. Then that window does what the message says. True if that was here, and the person didn't want something else meanwhile. */
  async go(root: string, message?: string): Promise<boolean> {
    const { projectList, stage, windows } = this.collie;
    this.asked++;
    if (stage.isHere) return this.turns.want(root, () => this.act(root, message));
    if (!(await projectList.isThere(root))) return false;
    if (root === windows.here) {
      await this.act(root, message);
      return true;
    }
    if (process.platform === "win32") await windows.openAlone(root, message); // Collie's window needs a Unix shell
    else if (await windows.mayLeave()) await windows.toCollies(root, message);
    return false;
  }

  private async show(root: string, isWanted: () => boolean, act: () => Promise<void>, isAsked?: boolean): Promise<boolean> {
    const { log, room, stage } = this.collie;
    const [start, isNew] = [Date.now(), root !== stage.root];
    const isThere = await stage.show(root, isWanted, act, isAsked);
    if (!isThere || !isNew || !isWanted()) return isThere;
    void room.settle();
    log.info(`${projectOf(root).name} is on show after ${Date.now() - start} ms.`);
    return true;
  }

  /** Once the project is on show here. */
  private async act(root: string, message: string | undefined): Promise<void> {
    const { chatPane } = this.collie;
    if (message === START) await chatPane.startNew();
    else if (message?.startsWith(OLD)) await chatPane.showOld(message.slice(OLD.length));
    else await this.showChat(root);
  }

  /** The project's last chat, unless there is one of its chats already. */
  private async showChat(root: string): Promise<void> {
    const { chatPane, stage } = this.collie;
    if (stage.isHere && (chatPane.root !== root || chatPane.hasStopped)) await chatPane.showLast();
  }

  /** Does what is still missing of the project on show: when the window opens, and when something has changed. Then Collie asks nothing that gets in the way. */
  async refresh(root: string | undefined, isAsked = false): Promise<void> {
    if (root === undefined) return;
    await this.turns.between(async (isWanted) => {
      if (this.collie.stage.root === root) await this.show(root, isWanted, () => this.showChat(root), isAsked);
    });
  }

  async newChat(): Promise<void> {
    const { chatPane, stage, windows } = this.collie;
    const root = this.going ?? windows.here;
    if (stage.isHere && root !== undefined) await this.go(root, START);
    else await chatPane.startNew();
  }

  /** What another window, or a click on a Mac notification, asked for. `root` is the project that it is about. */
  async obey(message: string, root = this.collie.windows.here): Promise<void> {
    const { chats, setUp, shared, stage } = this.collie;
    if (message.startsWith(SHOW)) {
      const other = message.slice(SHOW.length);
      const next = shared.receive(other, Date.now());
      if (next === undefined) await this.go(other);
      else await this.obey(next, other);
    } else if (message === RESET) await setUp.startOver();
    else if (message === SET_UP) {
      if (!stage.isHere || root === undefined || (await this.go(root))) await setUp.start();
    } else if (message === START || message.startsWith(OLD)) {
      if (root !== undefined) await this.go(root, message);
    } else {
      const row = chats.shown.find((r) => r.key === message);
      if (row) await this.open(row);
      else if (root !== undefined) await this.go(root);
    }
  }

  // Going to a chat

  /** `name` is as in `nameOf`. */
  async openNamed(root: string, name: string): Promise<void> {
    const { chats } = this.collie;
    const row = chats.named(name);
    if (row) await this.open(row);
    else if (chats.has(root, name)) await this.openOld(root, name);
  }

  /** For the key: the chat that needs the person, or else one that has failed or finished. */
  async openNext(): Promise<void> {
    const { chatPane, chats } = this.collie;
    const here = this.last?.asked === this.asked ? this.last.key : chatPane.onShow.key;
    const row = nextUp([...chats.rows, ...chats.elsewhere], here);
    if (!row) return void vscode.window.showInformationMessage("No chat needs you right now.");
    const isLast = () => (this.last = { key: row.key, asked: this.asked });
    const going = this.open(row);
    isLast(); // for whoever presses it twice
    await going;
    if (this.last?.key === row.key) isLast(); // on its way there, it may have asked for the project
  }

  async open(row: Row): Promise<void> {
    const { chatPane, chats, log, projectList, stage, windows } = this.collie;
    const { agent } = row.entry;
    const mine = ++this.asked;
    if (row.bucket === "finished") chats.see([row]);
    // It has stopped, so Claude Code has to open it again.
    if (agent.kind === "interactive" && agent.pid === undefined) return this.openOld(row.root, agent.sessionId ?? "");
    const where = whereIs(agent, await ancestorsOf(agent), await windows.me(), windows.all());
    if (mine !== this.asked) return;
    log.info(`Going to “${row.title}” (${row.key}), found in: ${where.in}`);
    if (where.in === "background" || where.in === "terminal" || where.in === "chat") {
      if (stage.isHere) {
        await projectList.add(row.root); // this window only shows projects on the list
        if (mine === this.asked && (await this.turns.want(row.root, () => this.showRow(row, where))) && where.in === "chat") await chatPane.focus();
      } else if (where.in === "background" && row.root !== windows.here) {
        // It can be opened anywhere, so open it with the rest of its project.
        await projectList.add(row.root);
        await this.go(row.root, row.key);
      } else await this.showRow(row, where);
      return;
    }

    switch (where.in) {
      case "window":
        if (!(await windows.goTo(where.window, row.key))) {
          void vscode.window.showInformationMessage(`“${row.title}” is in another VS Code window that has no folder open.`);
        }
        return;
      case "container":
        if (!(await this.go(row.root)) && stage.isHere) return;
        void vscode.window.showInformationMessage(`“${row.title}” runs in the dev container of ${row.project}, in a terminal or a window that Collie can't find.`);
        return;
      case "outside":
        if (agent.kind === "background") {
          void vscode.window.showInformationMessage(`“${row.title}” runs in the background, outside this container. Open a normal VS Code window to see it.`);
          return;
        }
        if (stage.isHere && projectList.has(row.root) && !(await this.go(row.root))) return;
        await this.read(row);
    }
  }

  /** One that isn't running any more. */
  private async openOld(root: string, session: string): Promise<void> {
    if ((await this.go(root, OLD + session)) && this.collie.stage.isHere) await this.collie.chatPane.focus();
  }

  /** One that this window can show. In Collie's window, its project is on show by now. */
  private async showRow(row: Row, where: Where & { in: "background" | "terminal" | "chat" }): Promise<void> {
    const { chatPane, terminals } = this.collie;
    if (where.in === "chat") {
      if (!(await chatPane.showRunning(row.key, row.entry.agent.sessionId ?? ""))) void vscode.window.showErrorMessage("Collie needs the Claude Code extension to show this chat.");
      return;
    }
    // Otherwise what someone writes in the chat beside it would go to another project.
    await this.showChat(row.root);
    if (where.in === "background") this.attach(row, where.id);
    else await terminals.bringUp(where.shell);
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
