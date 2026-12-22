// Puts the panes of VS Code in place: the project's files under Collie's list, and Claude Code's chat in the middle
// or on the right. VS Code keeps where its panes are for all windows together, so this is done once.

import * as vscode from "vscode";

export const CLAUDE_CODE = "anthropic.claude-code";
/** Its setting for a program to start chats through. */
export const WRAPPER = "claudeProcessWrapper";

/** `middle`: the chat has the whole middle, and files open beside it. `side`: the files have it, and the chat is on the right. */
export type Layout = "middle" | "side";

export function readLayout(value: unknown): Layout {
  return value === "side" ? "side" : "middle";
}

interface View {
  view: string;
  home: string;
}

const COLLIE = "workbench.view.extension.collie";
const FILES: View = { view: "workbench.explorer.fileView", home: "workbench.view.explorer" };
const TERMINAL: View = { view: "terminal", home: "terminal" };
/** Collie's own place in the panel, for the chat in the middle. */
const CHAT = "workbench.view.extension.collie-chat";
const OUTPUT = "workbench.panel.output";
/** The other tabs of the panel. They go into the one called Output, or they would stand in a row over the chat. */
const OTHERS: View[] = [
  { view: "workbench.panel.markers.view", home: "workbench.panel.markers" },
  { view: "workbench.panel.repl.view", home: "workbench.panel.repl" },
  { view: "~remote.forwardedPorts", home: "~remote.forwardedPortsContainer" },
];

const OPENS = "workbench.panel.opensMaximized";

const run = (command: string, ...args: unknown[]) => vscode.commands.executeCommand(command, ...args);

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

/** `before` is where the panes are now, if Collie put them there. */
export async function putInPlace(layout: Layout, before: Layout | undefined): Promise<void> {
  await move(FILES.view, COLLIE);
  await putFirst();
  if (layout === "middle") await putInMiddle();
  else {
    if (before === "middle") await leaveMiddle();
    await openChatBar();
    await keepInPlace(layout);
    await run("workbench.action.closePanel");
  }
}

async function putInMiddle(): Promise<void> {
  const { view } = chat();
  await move(TERMINAL.view, TERMINAL.home);
  for (const other of OTHERS) await move(other.view, OUTPUT, 1).catch(() => {}); // not every window has them all
  await move(view, CHAT);
  await run("workbench.action.positionPanelLeft");
  await run("workbench.action.closeAuxiliaryBar");
  // The panel opens again beside the files, also if it had their room before. See RoomForFiles.
  const settings = vscode.workspace.getConfiguration();
  const old = settings.inspect(OPENS)?.workspaceValue;
  await settings.update(OPENS, "never", vscode.ConfigurationTarget.Workspace);
  await run("workbench.action.closePanel");
  // The panel gets about 500 pixels. VS Code can only change its width step by step, by 60 pixels. It has to be one of
  // VS Code's own panes that is made wider, not the chat, and "increaseViewWidth" makes a panel on the left narrower.
  // Collie's side is closed meanwhile, or it would give up some of its width.
  await run("workbench.action.closeSidebar");
  await run("workbench.panel.output.focus");
  for (let i = 0; i < 12; i++) await run("workbench.action.decreaseViewSize"); // it may have been wide before
  for (let i = 0; i < 4; i++) await run("workbench.action.increaseViewSize");
  await run(`${view}.focus`);
  await settings.update(OPENS, old, vscode.ConfigurationTarget.Workspace);
  await run("workbench.action.closeAuxiliaryBar"); // once more: in a new window, VS Code may open it late
}

async function leaveMiddle(): Promise<void> {
  const { view, home } = chat();
  for (const other of OTHERS) await move(other.view, other.home, 1).catch(() => {});
  await move(view, home);
  await run("workbench.action.positionPanelBottom");
}

/**
 * While Claude Code's extension is off, its side bar isn't there, and VS Code puts the terminal back at the bottom
 * for good. Does nothing when everything is in place.
 */
export async function keepInPlace(layout: Layout): Promise<void> {
  const { view, home } = chat();
  if (layout === "side") await move(TERMINAL.view, home);
  else await move(view, CHAT);
}

/** In a window opened later, the files would come above Collie. VS Code only remembers an order that someone changed. */
async function putFirst(): Promise<void> {
  await patiently(async () => {
    await run(`${FILES.view}.focus`);
    await run("views.moveViewUp"); // fails when the focus isn't there yet
    await run("views.moveViewDown");
  });
}

export async function putBack(before: Layout | undefined): Promise<void> {
  await move(FILES.view, FILES.home);
  if (before === "middle") await leaveMiddle();
  await move(TERMINAL.view, TERMINAL.home);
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
 * With the chat in the middle, there is only room for files while one is open. VS Code makes room when a file opens,
 * and Collie gives it back to the chat after the last one. VS Code doesn't say whether there is room, only how to
 * change it, so Collie keeps count.
 */
export class RoomForFiles implements vscode.Disposable {
  private isThere: boolean;
  private readonly tabs: vscode.Disposable;
  private timer: NodeJS.Timeout | undefined;
  private readonly isWanted: () => boolean;

  /** `isWanted` says whether Collie should look after it now. */
  constructor(isWanted: () => boolean) {
    this.isWanted = isWanted;
    this.isThere = hasTabs(); // VS Code brings a window back as it was
    this.tabs = vscode.window.tabGroups.onDidChangeTabs(() => {
      if (hasTabs()) this.isThere = true;
      this.settleSoon();
    });
  }

  dispose(): void {
    clearTimeout(this.timer);
    this.tabs.dispose();
  }

  /** After the panes were put in place, there is room. */
  isBack(): void {
    this.isThere = true;
    this.settleSoon();
  }

  /** Before the chat goes somewhere else. Otherwise the left side would take the room that the chat leaves. */
  async bring(): Promise<void> {
    if (this.isThere || !this.isWanted()) return;
    this.isThere = true;
    await run("workbench.action.toggleMaximizedPanel");
  }

  /** Often one file closes because another one is about to open. */
  settleSoon(): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.settle(), 120);
  }

  private async settle(): Promise<void> {
    if (hasTabs() || !this.isThere || !this.isWanted()) return;
    this.isThere = false;
    await run("workbench.action.toggleMaximizedPanel");
  }
}

const hasTabs = () => vscode.window.tabGroups.all.some((g) => g.tabs.length > 0);
