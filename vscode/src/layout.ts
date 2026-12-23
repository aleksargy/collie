// Puts the panes of VS Code in place: the project's files and its Source Control under Collie's list, Claude Code's chat
// on the right, and the terminal as a long bar under everything but the left side. VS Code keeps where its panes are for
// all windows together, so this is done once.

import * as vscode from "vscode";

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
/** The other tabs of the panel. They go into the one called Output, so that there is little next to the terminal. */
const OTHERS: View[] = [
  { view: "workbench.panel.markers.view", home: "workbench.panel.markers" },
  { view: "workbench.panel.repl.view", home: "workbench.panel.repl" },
  { view: "~remote.forwardedPorts", home: "~remote.forwardedPortsContainer" },
];

/** VS Code changes the size of its panes only by this many pixels at a time. */
const STEP = 60;
/** How wide the files are right after they come back, before Collie gives them more. */
const NARROW = 216;

/**
 * Puts the bar under the chat too, and brings back the room for files if that was hidden: VS Code only does so when the
 * bar goes from "center" to "right". The chat is away meanwhile, or it would take some width from the left side.
 */
const BRING_ROOM = ["toggleAuxiliaryBar", "alignPanelCenter", "alignPanelRight", "toggleAuxiliaryBar"];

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
  for (const other of OTHERS) await move(other.view, OUTPUT, 1).catch(() => {}); // not every window has them all
  // The first time, VS Code only notes that it shouldn't open a terminal by itself, and hides the bar (see calm.ts).
  for (let i = 0; i < 2; i++) await run(`${TERMINAL.view}.focus`);
  await runAll(...BRING_ROOM, ...times(20, "increaseViewHeight"), ...times(2, "decreaseViewHeight"));
}

/** In a window opened later, the files would come above Collie. VS Code only remembers an order that someone changed. */
async function putFirst(): Promise<void> {
  await patiently(async () => {
    await run(`${FILES.view}.focus`);
    await run("views.moveViewUp"); // fails when the focus isn't there yet
    await run("views.moveViewDown");
  });
}

/** Goes below the files. No chat stops for it. */
export async function bringChanges(): Promise<void> {
  await move(CHANGES.view, COLLIE);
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

/** Shows a chat in its tab, if it has one, and otherwise where Claude Code's chat is. False without Claude Code's extension. */
export async function openChat(session: string): Promise<boolean> {
  try {
    // The arguments aren't documented (looked up in 2.1.355). They are what the extension's own list of chats sends,
    // and the last one makes it respect the setting claudeCode.preferredLocation.
    const how = { programmatic: "honor-preferred-location" };
    await run("claude-vscode.editor.open", session, undefined, undefined, undefined, undefined, how);
    return true;
  } catch {
    return false;
  }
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
  private readonly isWanted: () => boolean;
  private readonly memory: vscode.Memento;
  /** In pixels: the whole window, and its left side. Collie's pane says so once it is there. */
  private widths = { window: 1440, left: 300 };

  /** `isWanted` says whether Collie should look after it now. */
  constructor(memory: vscode.Memento, isWanted: () => boolean) {
    this.memory = memory;
    this.isWanted = isWanted;
    this.tabs = vscode.window.tabGroups.onDidChangeTabs(({ opened, closed }) => {
      if (hasTabs()) void this.settle(opened);
      else this.settleSoon(closed);
    });
  }

  dispose(): void {
    clearTimeout(this.timer);
    this.tabs.dispose();
  }

  measured({ window, left }: { window: number; left: number }): void {
    if (window > 0 && left > 0) this.widths = { window, left };
  }

  /** After the panes were put in place. */
  isBack(): void {
    this.isThere = true;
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
    if (hasTabs() === this.isThere || !this.isWanted()) return;
    this.isThere = !this.isThere;
    void this.memory.update(ROOM, this.isThere);
    if (this.isThere) await this.makeRoom();
    else await runAll("toggleEditorVisibility");
    // VS Code leaves the keyboard in the terminal. Someone who was asked about a change is in the chat.
    if (!changed.length) return;
    if (this.isThere && !changed.some(isProposal)) await runAll("focusActiveEditorGroup");
    else await run("claude-vscode.focus").then(undefined, () => {});
  }

  /** The files get half of what is right of the left side. */
  private async makeRoom(): Promise<void> {
    const { window, left } = this.widths;
    const steps = Math.max(0, Math.round(((window - left) / 2 - NARROW) / STEP));
    await runAll(...BRING_ROOM, ...times(steps, "increaseViewWidth"));
  }
}

const ROOM = "room";
const hasTabs = () => vscode.window.tabGroups.all.some((g) => g.tabs.length > 0);
/** A change that Claude Code asks about, while the chat waits for the answer. */
const isProposal = ({ input }: vscode.Tab) => input instanceof vscode.TabInputTextDiff && input.modified.scheme.startsWith("_claude");
