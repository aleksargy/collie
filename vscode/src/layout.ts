// Puts the panes of VS Code in place: the project's files and its Source Control under Collie's list, Claude Code's chat
// on the right, and the terminal as a long bar under everything but the left side. VS Code keeps where its panes are for
// all windows together, so this is done once.

import * as vscode from "vscode";
import { stepsToHalf, stepsToThird, type Widths } from "./sizes.ts";

export const CLAUDE_CODE = "anthropic.claude-code";
/** Its setting for a program to start chats through. */
export const WRAPPER = "claudeProcessWrapper";

interface View {
  view: string;
  home: string;
}

const COLLIE = "workbench.view.extension.collie";
const FILES: View = { view: "workbench.explorer.fileView", home: "workbench.view.explorer" };
/** VS Code's Source Control. On Collie's side, nobody has to leave the list of projects for it, or find the way back. */
const CHANGES: View = { view: "workbench.scm", home: "workbench.view.scm" };
const TERMINAL: View = { view: "terminal", home: "terminal" };
const OUTPUT = "workbench.panel.output";
/** VS Code shows it as soon as someone can comment on a file, or Claude Code asks about a change. */
const COMMENTS: View = { view: "workbench.panel.comments", home: "workbench.panel.comments" };
/** The other tabs of the panel. They go into the one called Output, so that there is little next to the terminal. */
const OTHERS: View[] = [
  { view: "workbench.panel.markers.view", home: "workbench.panel.markers" },
  { view: "workbench.panel.repl.view", home: "workbench.panel.repl" },
  { view: "~remote.forwardedPorts", home: "~remote.forwardedPortsContainer" },
  COMMENTS,
];

/**
 * Puts the bar under the chat too, and brings back the room for files if that was hidden: VS Code only does so when the
 * bar goes from "center" to "right". It gives the bar the height that it noted when it last hid the room, so hide the room
 * first, once more: someone may have moved the line since. The chat has to be there for that, or the bar is as high as the
 * window. Then the chat is away, or it would take some width from the left side.
 */
const BRING_ROOM = ["focusAuxiliaryBar", "toggleEditorVisibility", "closeAuxiliaryBar", "alignPanelCenter", "alignPanelRight", "focusAuxiliaryBar"];

const run = (command: string, ...args: unknown[]) => vscode.commands.executeCommand(command, ...args);
/** Sends them all at once, so that VS Code doesn't draw each step. It keeps the order. */
const runAll = (...commands: string[]) => Promise.all(commands.map((c) => run(`workbench.action.${c}`)));
const times = (n: number, command: string) => Array<string>(n).fill(command);

/** Claude Code's chat, and its home in the side bar on the right. In a container's window Collie can't look it up. */
function chat(): View {
  const { viewsContainers, views } = vscode.extensions.getExtension(CLAUDE_CODE)?.packageJSON?.contributes ?? {};
  const bar: string = viewsContainers?.secondarySidebar?.[0]?.id ?? "claude-sidebar-secondary";
  return { view: views?.[bar]?.[0]?.id ?? "claudeVSCodeSidebarSecondary", home: `workbench.view.extension.${bar}` };
}

/** Right after someone trusts a window, the side bars of its extensions are still on their way. */
async function move(view: string, to: string, tries?: number): Promise<void> {
  await patiently(() => run("vscode.moveViews", { viewIds: [view], destinationId: to }), tries);
}

async function patiently(step: () => PromiseLike<unknown>, tries = 20): Promise<void> {
  for (let left = tries; ; left--) {
    try {
      await step();
      return;
    } catch (e) {
      if (left <= 1) throw e;
      await new Promise((done) => setTimeout(done, 250));
    }
  }
}

export async function putInPlace(): Promise<void> {
  await move(FILES.view, COLLIE);
  await putFirst();
  await bringChanges();
  await bringHome();
  await clearBar();
  await runAll(...BRING_ROOM, ...times(20, "increaseViewHeight"), ...times(2, "decreaseViewHeight"));
}

/**
 * Leaves only the terminal and the output in the bar. On a busy computer, VS Code can undo a move: its windows tell each
 * other where the views are, and an older word can come last. So this is worth doing again a little later.
 */
export async function clearBar(): Promise<void> {
  const comments = bringComments();
  for (const other of OTHERS) await move(other.view, OUTPUT, 1).catch(() => {}); // not every window has them all
  comments.dispose();
  // The first time, VS Code only notes that it shouldn't open a terminal by itself, and hides the bar (see calm.ts).
  for (let i = 0; i < 2; i++) await run(`${TERMINAL.view}.focus`);
}

/** Gives Collie a third of the window. VS Code only changes the width of the side that has the keyboard, and Collie's own pane doesn't count for that. */
export async function giveThird(widths: Widths): Promise<void> {
  const steps = stepsToThird(widths);
  if (!steps) return;
  await run(`${FILES.view}.focus`);
  await runAll(...times(Math.abs(steps), steps > 0 ? "increaseViewSize" : "decreaseViewSize"));
}

/** In a window opened later, the files would come above Collie. VS Code only remembers an order that someone changed. */
async function putFirst(): Promise<void> {
  await patiently(async () => {
    await run(`${FILES.view}.focus`);
    await run("views.moveViewUp"); // fails when the focus isn't there yet
    await run("views.moveViewDown");
  });
}

/** It goes below the files. No chat stops for it. */
async function bringChanges(): Promise<void> {
  await move(CHANGES.view, COLLIE);
}

/** Moves nothing that is there already. */
export async function bringBack(): Promise<void> {
  await move(FILES.view, COLLIE);
  await bringChanges();
}

/** VS Code only has its tab for comments once there is one, and what isn't there can't be moved. */
function bringComments(): vscode.Disposable {
  const controller = vscode.comments.createCommentController("collie.first", "Collie");
  controller.createCommentThread(vscode.Uri.from({ scheme: "collie-first", path: "/" }), new vscode.Range(0, 0, 0, 0), []);
  return controller;
}

/** For a window that was set up before Collie had comments. The terminals have to be there. */
export async function tidyComments(): Promise<void> {
  const comments = bringComments();
  await move(COMMENTS.view, OUTPUT, 1); // this also shows Output
  comments.dispose();
  await run(`${TERMINAL.view}.focus`);
}

/** Up to 0.7, Collie moved the terminal to the chat, or the chat to the middle. */
async function bringHome(): Promise<void> {
  const { view, home } = chat();
  await move(view, home, 1).catch(() => {}); // without Claude Code's extension
  await move(TERMINAL.view, TERMINAL.home);
}

export async function putBack(): Promise<void> {
  await move(FILES.view, FILES.home);
  await move(CHANGES.view, CHANGES.home);
  for (const other of OTHERS) await move(other.view, other.home, 1).catch(() => {});
  await bringHome();
  // The chat becomes narrow again, as VS Code has it at first.
  await runAll(...BRING_ROOM, ...times(20, "increaseViewWidth"), ...times(3, "decreaseViewWidth"), "alignPanelCenter");
}

/**
 * Shows a chat in its tab, if it has one, and otherwise where Claude Code's chat is. False without Claude Code's extension.
 * `text` takes the place of what someone has begun to write in it.
 */
export async function openChat(session: string, text?: string): Promise<boolean> {
  try {
    // The arguments aren't documented (looked up in 2.1.355). They are what the extension's own list of chats sends,
    // and the last one makes it respect the setting claudeCode.preferredLocation.
    const how = { programmatic: "honor-preferred-location" };
    await run("claude-vscode.editor.open", session, text, undefined, undefined, undefined, how);
    return true;
  } catch {
    return false;
  }
}

/** Brings the keyboard into the chat. Without "keyboardOnly", Claude Code writes down in it which lines are selected in a file. */
export async function focusChat(): Promise<void> {
  await run("claude-vscode.focus", "keyboardOnly").then(undefined, () => {}); // without Claude Code's extension
}

/** Without Claude Code's extension there is no such command. */
export async function openChatBar(): Promise<boolean> {
  try {
    await run("claude-vscode.sidebar.open");
    // Claude Code notes this by itself, but a chat opened right after could still go to a tab.
    const settings = vscode.workspace.getConfiguration("claudeCode");
    if (settings.get("preferredLocation") !== "sidebar") await settings.update("preferredLocation", "sidebar", vscode.ConfigurationTarget.Global);
    return true;
  } catch {
    return false;
  }
}

/**
 * Files only have room while one is open. Otherwise the chat has it. VS Code can hide the room for files, but over a
 * terminal bar of this kind it doesn't bring it back when a file opens. Collie does.
 */
export class RoomForFiles implements vscode.Disposable {
  /** VS Code doesn't say, so Collie keeps track. To hide the room twice does no harm. */
  private isThere = true;
  private readonly tabs: vscode.Disposable;
  private timer: NodeJS.Timeout | undefined;
  private readonly isInPlace: () => boolean;
  private readonly isBusy: () => boolean;
  private readonly memory: vscode.Memento;
  /** Collie's pane says so once it is there. */
  private widths: Widths = { window: 1440, left: 300 };
  private isMeasured = false;

  /** `isInPlace` says whether VS Code's panes are where Collie wants them, and `isBusy` whether one project is taking the place of another. */
  constructor(memory: vscode.Memento, isInPlace: () => boolean, isBusy: () => boolean) {
    this.memory = memory;
    this.isInPlace = isInPlace;
    this.isBusy = isBusy;
    this.tabs = vscode.window.tabGroups.onDidChangeTabs(({ opened, closed }) => {
      if (hasTabs()) void this.settle(opened);
      else this.settleSoon(closed);
    });
  }

  dispose(): void {
    clearTimeout(this.timer);
    this.tabs.dispose();
  }

  measured({ window, left }: Widths): void {
    if (window > 0 && left > 0) this.widths = { window, left };
    this.isMeasured = true;
  }

  /** Undefined until Collie's pane has said how wide it is. */
  get sizes(): Widths | undefined {
    return this.isMeasured ? this.widths : undefined;
  }

  /** After the panes were put in place. The room is there, but the files don't have their half of it yet. */
  isBack(): void {
    this.isThere = !hasTabs();
    void this.settle();
  }

  /** VS Code opens a window as it was, without the room. By now there may be a file in it, from outside. */
  resume(): void {
    this.isThere = !hasTabs() || this.memory.get(ROOM, true);
    void this.settle();
  }

  /** Often one file closes because another one is about to open. */
  private settleSoon(changed: readonly vscode.Tab[]): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.settle(changed), 120);
  }

  /** `changed` are the tabs that someone opened or closed just now. */
  async settle(changed: readonly vscode.Tab[] = []): Promise<void> {
    const isRight = () => hasTabs() === this.isThere || !this.isInPlace();
    if (!isRight() && !this.isThere) await fileIsUp();
    if (isRight()) return;
    if (this.isBusy()) {
      this.settleSoon([]);
      return;
    }
    if (this.isThere) await this.close();
    else await this.open();
    // By now the keyboard is in the terminal or beside the chat. Someone who was asked about a change is in the chat.
    if (!changed.length) return;
    if (this.isThere && !changed.some(isProposal)) await runAll("focusActiveEditorGroup");
    else await focusChat();
  }

  /** The files get half of what is right of the left side. */
  async open(): Promise<void> {
    if (this.isThere || !this.isInPlace()) return;
    this.note(true);
    await runAll(...BRING_ROOM, ...times(stepsToHalf(this.widths), "increaseViewWidth"));
  }

  private async close(): Promise<void> {
    this.note(false);
    await runAll("toggleEditorVisibility");
  }

  private note(isThere: boolean): void {
    this.isThere = isThere;
    void this.memory.update(ROOM, isThere);
  }
}

const ROOM = "room";
const hasTabs = () => vscode.window.tabGroups.all.some((g) => g.tabs.length > 0);

/**
 * When a file comes up while its room is hidden, VS Code does something of its own. If that happens in the middle of
 * BRING_ROOM, the bar gets as high as the window. Pictures and the like don't count as text, so don't wait forever.
 */
async function fileIsUp(): Promise<void> {
  // The text in Output is one of them too, but has no column.
  const isUp = () => vscode.window.visibleTextEditors.some((e) => e.viewColumn !== undefined);
  if (isUp()) return;
  await new Promise<void>((resolve) => {
    const done = () => {
      listener.dispose();
      clearTimeout(timer);
      resolve();
    };
    const listener = vscode.window.onDidChangeVisibleTextEditors(() => isUp() && done());
    const timer = setTimeout(done, 250);
  });
}

/** A change that Claude Code asks about, while the chat waits for the answer. */
const isProposal = ({ input }: vscode.Tab) => input instanceof vscode.TabInputTextDiff && input.modified.scheme.startsWith("_claude");
