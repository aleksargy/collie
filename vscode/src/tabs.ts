// The open files of a project: puts them away when another project comes on show, and brings them back.

import * as vscode from "vscode";

interface Tab {
  uri: string;
  /** For a comparison: the left side, and the tab's title. */
  original?: string;
  label: string;
  /** For files that have an editor of their own, like pictures and notebooks. */
  viewType?: string;
  column: vscode.ViewColumn;
  isPinned: boolean;
  isActive: boolean;
}

export interface Tabs {
  /** How the space is split. VS Code's own format. */
  layout: unknown;
  tabs: Tab[];
}

/** Undefined for what can't be opened again from outside, like Claude Code's chats and web pages. */
function read(tab: vscode.Tab): Tab | undefined {
  const { input, label } = tab;
  const about = { label, column: tab.group.viewColumn, isPinned: tab.isPinned, isActive: tab.isActive };
  if (input instanceof vscode.TabInputText) return { ...about, uri: String(input.uri) };
  if (input instanceof vscode.TabInputTextDiff) return { ...about, uri: String(input.modified), original: String(input.original) };
  if (input instanceof vscode.TabInputCustom || input instanceof vscode.TabInputNotebook) {
    const viewType = input instanceof vscode.TabInputCustom ? input.viewType : (input as vscode.TabInputNotebook).notebookType;
    return { ...about, uri: String(input.uri), viewType };
  }
  return undefined;
}

/** A list of changes in many files at once. VS Code has a class for it, but doesn't say so in its types yet. */
const isListOfChanges = (tab: vscode.Tab) => Array.isArray((tab.input as { textDiffs?: unknown } | undefined)?.textDiffs);

/** Closes the tabs. Files with changes that aren't saved stay open. Lists of changes go too, but don't come back later. */
export async function putAway(): Promise<Tabs> {
  const layout = await vscode.commands.executeCommand("vscode.getEditorLayout");
  const found = vscode.window.tabGroups.all.flatMap((g) => g.tabs).flatMap((tab) => {
    const saved = read(tab);
    return saved ? [{ tab, saved }] : [];
  });
  const lists = vscode.window.tabGroups.all.flatMap((g) => g.tabs).filter(isListOfChanges);
  await vscode.window.tabGroups.close([...found.map((f) => f.tab), ...lists].filter((t) => !t.isDirty), true);
  return { layout, tabs: found.map((f) => f.saved) };
}

export async function bringBack({ layout, tabs }: Tabs): Promise<void> {
  if (!tabs.length) return;
  if (new Set(tabs.map((t) => t.column)).size > 1) await vscode.commands.executeCommand("vscode.setEditorLayout", layout);
  for (const t of tabs) {
    await open(t);
    if (t.isPinned) await vscode.commands.executeCommand("workbench.action.pinEditor");
  }
  // Each one that opened came to the front.
  for (const t of tabs.filter((t) => t.isActive).reverse()) await open(t);
}

async function open(t: Tab): Promise<void> {
  const uri = vscode.Uri.parse(t.uri);
  const how = { viewColumn: t.column, preview: false, preserveFocus: true };
  try {
    if (t.original !== undefined) await vscode.commands.executeCommand("vscode.diff", vscode.Uri.parse(t.original), uri, t.label, how);
    else if (t.viewType !== undefined) await vscode.commands.executeCommand("vscode.openWith", uri, t.viewType, how);
    else await vscode.window.showTextDocument(uri, how);
  } catch {
    // The file is gone.
  }
}
