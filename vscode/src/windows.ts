// VS Code's windows: what this one tells the others about itself, and how to get from one to another.

import * as fs from "node:fs";
import * as vscode from "vscode";
import { folderOfAuthority } from "./containers.ts";
import { OneWindow } from "./oneWindow.ts";
import type { Parts } from "./parts.ts";
import { projectOf } from "./projects.ts";
import { OPENING_KEEP_MS, type Win } from "./shared.ts";
import { ancestorsOf, whereIs } from "./where.ts";

/** What one window can ask of another. Anything else in a message is the key of a chat to go to. */
export const START = "start:";
export const SHOW = "show:";
export const OLD = "old:";
export const SET_UP = "set-up:";
export const RESET = "reset:";

export class Windows {
  /** See `Win.place`. Collie itself runs on this computer, also when the window's files are in a container. */
  readonly place = placeOfThisWindow();
  /** False while Collie's window is still opening. */
  isReady = false;
  private readonly collie: Parts;
  /** Until then, messages for this window's project are for another window. */
  private deafUntil = 0;
  private isGone = false;

  constructor(collie: Parts) {
    this.collie = collie;
  }

  dispose(): void {
    this.isGone = true;
    this.collie.shared.removeWindow(process.pid);
  }

  /** The project this window is for. A window with several projects isn't for any one of them. */
  get here(): string | undefined {
    if (this.collie.stage.isHere) return this.collie.stage.root;
    return projectOfWindow({ folders: this.folders, ...(this.place === undefined ? {} : { place: this.place }) });
  }

  /** Without the empty one that Collie's window needs. */
  private get folders(): string[] {
    return (vscode.workspace.workspaceFolders ?? []).filter((f) => f.uri.fsPath !== this.collie.one.home).map((f) => f.uri.toString());
  }

  async me(): Promise<Win> {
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
      ...(this.collie.stage.isHere ? { isCollies: true } : {}),
      ...(saved ? { workspaceFile: file.toString() } : {}),
      ...(this.place === undefined ? {} : { place: this.place }),
      at: Date.now(),
    };
  }

  /** Tells the others that this window is there. */
  async write(): Promise<void> {
    const me = await this.me();
    if (this.isGone) return;
    this.collie.shared.writeWindow(me);
    if (this.here && me.folders[0] && !me.isCollies) this.collie.shared.rememberAddress(this.here, me.workspaceFile ?? me.folders[0]);
  }

  all(): Win[] {
    return this.collie.shared.windows(Date.now());
  }

  // Going to another window

  /** Brings a window to the front, and tells the Collie in there what to do. False when it has nothing open to find it by. */
  async goTo(w: Win, message?: string): Promise<boolean> {
    const target = w.workspaceFile ?? w.folders[0];
    if (!target) return false;
    if (message) this.collie.shared.send(w.pid, message);
    // VS Code goes to the window that already has this open, and only opens one if there is none.
    await vscode.commands.executeCommand("vscode.openFolder", vscode.Uri.parse(target), { forceNewWindow: true });
    return true;
  }

  /** Goes to Collie's window. If there is none, this window becomes it, unless it is a container's. */
  async toCollies(root: string, message?: string): Promise<void> {
    const open = this.all().find((w) => w.isCollies);
    if (open) {
      this.sendAway(root, message);
      await this.goTo(open, SHOW + root);
      return;
    }
    this.collie.one = OneWindow.in(this.collie.storage); // another window may have made it since
    await this.openCollies(root, message);
  }

  /** Opens Collie's window anew, in the place of this one if it can be. */
  async openCollies(root: string, message?: string): Promise<void> {
    const { one, claudeCode, settings } = this.collie;
    await claudeCode.connect();
    one.write(root, settings.isCalm);
    one.showAsBefore(root);
    this.sendAway(root, message);
    const how = this.place === undefined ? { forceReuseWindow: true } : { forceNewWindow: true };
    await vscode.commands.executeCommand("vscode.openFolder", vscode.Uri.file(one.file), how);
  }

  /** For the window that will show the project. This one may be for the same project, and would do it all again if it took the message. */
  private sendAway(root: string, message: string | undefined): void {
    if (!message) return;
    this.deafUntil = Date.now() + OPENING_KEEP_MS;
    this.collie.shared.send(root, message);
  }

  /** Brings the project's own window to the front, or opens one. */
  async openAlone(root: string, message?: string): Promise<void> {
    const { shared } = this.collie;
    const own = this.all().filter((w) => !w.isCollies && projectOfWindow(w) === root);
    // With a dev container, that is where the work is.
    const window = own.find((w) => w.place !== undefined) ?? own[0];
    if (window) {
      await this.goTo(window, message);
      return;
    }
    if (message) shared.send(root, message);
    const address = vscode.Uri.parse(shared.addressOf(root) ?? "");
    const isThere = address.scheme === "vscode-remote" || (address.scheme === "file" && address.path !== "/" && fs.existsSync(address.fsPath));
    await vscode.commands.executeCommand("vscode.openFolder", isThere ? address : vscode.Uri.file(root), { forceNewWindow: true });
  }

  /** Another window sent the person here, or they clicked a notification of the Mac. */
  checkInbox(): void {
    const { shared, navigation, notifications } = this.collie;
    // Claude Code opens a chat in whichever window has the focus, so wait until that is this one.
    if (!vscode.window.state.focused || !this.isReady) return;
    const now = Date.now();
    const isDeaf = now < this.deafUntil;
    const messages = [shared.receive(process.pid, now), !isDeaf && this.here && shared.receive(this.here, now)];
    for (const m of messages) if (m) navigation.obey(m).catch((e) => this.collie.failed(e));
    notifications.checkClick(now).catch((e) => this.collie.failed(e));
  }

  // Before something stops the chats in this window

  /** When this window becomes Collie's, the chats in it stop. */
  async mayLeave(): Promise<boolean> {
    if (this.collie.stage.isHere || this.place !== undefined || this.all().some((w) => w.isCollies)) return true;
    return this.mayStop(["chat", "terminal"], "Collie shows all your projects in one window, and this window becomes that one. What is at work in it stops. You can carry on with it there.");
  }

  /** VS Code loads the chat anew when it gets another place. */
  mayMoveChat(): Promise<boolean> {
    return this.mayStop(["chat"], "Moving the chat stops what is at work in it. You can carry on right after.");
  }

  private async mayStop(kinds: string[], detail: string): Promise<boolean> {
    const { chats } = this.collie;
    const me = await this.me();
    const active = [...chats.rows, ...chats.elsewhere].filter((r) => r.bucket === "working" || r.bucket === "needs");
    const places = await Promise.all(active.map(async (r) => whereIs(r.entry.agent, await ancestorsOf(r.entry.agent), me, []).in));
    const mine = active.filter((_, i) => kinds.includes(places[i]!));
    if (!mine.length) return true;
    const go = "Go On";
    const text = `${mine.map((r) => `“${r.title}”`).join(" and ")} ${mine.length === 1 ? "is" : "are"} still at work in this window.`;
    return (await vscode.window.showWarningMessage(text, { modal: true, detail }, go)) === go;
  }
}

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
