// In which column of the window something opens that goes with the person's files.

import * as vscode from "vscode";
import { columnForFiles } from "./tabs.ts";

/** VS Code has a command for each of so many columns. */
const PLACES = ["First", "Second", "Third", "Fourth", "Fifth", "Sixth", "Seventh", "Eighth"];

/**
 * For what opens beside the person's files, as one more tab. VS Code would take the column that had the keyboard last. If
 * that one is locked, and Claude Code locks those that it opens, it makes another one, and then all of them are too narrow.
 */
export async function goToFiles(): Promise<void> {
  const hasIn = ({ tabs }: vscode.TabGroup) => (tabs.some(isFile) ? "files" : tabs.length ? "others" : "nothing");
  const columns = vscode.window.tabGroups.all.map((g) => ({ place: g.viewColumn, isActive: g.isActive, has: hasIn(g) }) as const);
  const place = columnForFiles(columns);
  if (place === undefined) return;
  if (!columns.some((c) => c.isActive && c.place === place)) await vscode.commands.executeCommand(`workbench.action.focus${PLACES[place - 1]}EditorGroup`);
  await vscode.commands.executeCommand("workbench.action.unlockEditorGroup");
  // Otherwise a file that the person only had a quick look at would go.
  const { activeTab } = vscode.window.tabGroups.activeTabGroup;
  if (activeTab?.isPreview && isFile(activeTab)) await vscode.commands.executeCommand("workbench.action.keepEditor");
}

const isFile = ({ input }: vscode.Tab) => [vscode.TabInputText, vscode.TabInputTextDiff, vscode.TabInputCustom, vscode.TabInputNotebook].some((kind) => input instanceof kind);
