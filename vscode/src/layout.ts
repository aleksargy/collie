// Puts the panes of VS Code in place: the project's files under Collie's list, and the terminal under Claude
// Code's chat. VS Code keeps where its panes are for all windows together, so this is done once.

import * as vscode from "vscode";

export const CLAUDE_CODE = "anthropic.claude-code";
/** Its setting for a program to start chats through. */
export const WRAPPER = "claudeProcessWrapper";
const COLLIE = "workbench.view.extension.collie";
const FILES = { view: "workbench.explorer.fileView", home: "workbench.view.explorer" };
const TERMINAL = { view: "terminal", home: "terminal" };

/** Claude Code's place in the side bar on the right. In a container's window Collie can't look it up. */
function chatBar(): string {
  const bars = vscode.extensions.getExtension(CLAUDE_CODE)?.packageJSON?.contributes?.viewsContainers?.secondarySidebar;
  return `workbench.view.extension.${bars?.[0]?.id ?? "claude-sidebar-secondary"}`;
}

/** Right after someone trusts a window, the side bars of its extensions are still on their way. */
async function move(view: string, to: string): Promise<void> {
  for (let left = 20; ; left--) {
    try {
      await vscode.commands.executeCommand("vscode.moveViews", { viewIds: [view], destinationId: to });
      return;
    } catch (e) {
      if (left === 0) throw e;
      await new Promise((done) => setTimeout(done, 250));
    }
  }
}

export async function putInPlace(): Promise<void> {
  await move(FILES.view, COLLIE);
  await putFirst();
  await openChatBar();
  await keepInPlace();
  await vscode.commands.executeCommand("workbench.action.closePanel");
}

/**
 * While Claude Code's extension is off, its side bar isn't there, and VS Code puts the terminal back at the bottom
 * for good. Does nothing when the terminal is in place.
 */
export async function keepInPlace(): Promise<void> {
  await move(TERMINAL.view, chatBar());
}

/** In a window opened later, the files would come above Collie. VS Code only remembers an order that someone changed. */
async function putFirst(): Promise<void> {
  await vscode.commands.executeCommand(`${FILES.view}.focus`);
  await vscode.commands.executeCommand("views.moveViewUp");
  await vscode.commands.executeCommand("views.moveViewDown");
}

export async function putBack(): Promise<void> {
  await move(FILES.view, FILES.home);
  await move(TERMINAL.view, TERMINAL.home);
}

/** Shows a chat in its tab, if it has one, and otherwise in the side bar on the right. False without Claude Code's extension. */
export async function openChat(session: string): Promise<boolean> {
  try {
    // The arguments aren't documented (looked up in 2.1.355). They are what the extension's own list of chats sends,
    // and the last one makes it respect the setting claudeCode.preferredLocation.
    const how = { programmatic: "honor-preferred-location" };
    await vscode.commands.executeCommand("claude-vscode.editor.open", session, undefined, undefined, undefined, undefined, how);
    return true;
  } catch {
    return false;
  }
}

/** Without Claude Code's extension there is no such command. */
export async function openChatBar(): Promise<boolean> {
  try {
    await vscode.commands.executeCommand("claude-vscode.sidebar.open");
    // Claude Code notes this by itself, but a chat opened right after could still go to a tab.
    const settings = vscode.workspace.getConfiguration("claudeCode");
    if (settings.get("preferredLocation") !== "sidebar") await settings.update("preferredLocation", "sidebar", vscode.ConfigurationTarget.Global);
    return true;
  } catch {
    return false;
  }
}
