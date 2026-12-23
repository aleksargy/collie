// The files that are open in a project: puts them away when another project comes on show, and brings them back.

import * as vscode from "vscode";
import { diffsIn } from "./changedFiles.ts";
import type { Parts } from "./parts.ts";
import { areFromElsewhere, ownTabs, withoutGaps, type Layout, type Tab, type Tabs } from "./tabs.ts";

const TABS = "tabs:";
/** The project whose tabs are in the window. None while one project takes the place of another. */
const SHOWN = "shown";
/** The files that stayed open when their project went, because they weren't saved. */
const GUESTS = "guests";

export class OpenFiles {
  private readonly collie: Pick<Parts, "memory" | "windows" | "projectList" | "room">;

  constructor(collie: OpenFiles["collie"]) {
    this.collie = collie;
  }

  /** Whether the tabs that VS Code brought back with the window are those of another project. */
  get areOthers(): boolean {
    const { here } = this.collie.windows;
    return here !== undefined && (this.collie.memory.get(SHOWN) !== here || this.areFromElsewhere(here));
  }

  /** Whether the project's own tabs are in the window. */
  isShown(root: string): boolean {
    return this.collie.memory.get(SHOWN) === root;
  }

  /** VS Code saves which tabs are open only once a minute. After a crash, it can bring back those of the project before. */
  private areFromElsewhere(root: string): boolean {
    const files = openTabs().flatMap((t) => (t.isDirty ? [] : (read(t)?.uri ?? []))).filter((uri) => !this.guests.includes(uri));
    const paths = files.map((uri) => vscode.Uri.parse(uri)).flatMap((uri) => (uri.scheme === "file" ? uri.fsPath : []));
    return areFromElsewhere(paths, root, this.collie.projectList.roots);
  }

  private get guests(): string[] {
    return this.collie.memory.get<string[]>(GUESTS, []);
  }

  /** Puts this project's tabs in the place of those that VS Code brought back. */
  async settle(root: string): Promise<void> {
    const shown = this.collie.memory.get<string>(SHOWN);
    // Another project came on show while the window was closed.
    if (shown !== undefined && shown !== root && !this.areFromElsewhere(shown)) await this.putAway(shown);
    else if (this.areFromElsewhere(root)) await closeAll(this.guests); // VS Code may not have noticed yet that they aren't saved
    await this.bringBack(root);
  }

  /** Closes the project's tabs. Files with changes that aren't saved stay open. */
  async putAway(root: string): Promise<void> {
    const { memory } = this.collie;
    // Someone who lets VS Code save by itself can be faster than that.
    if (vscode.workspace.getConfiguration("files").get("autoSave") !== "off") await vscode.workspace.saveAll(false);
    const layout = await vscode.commands.executeCommand<Layout>("vscode.getEditorLayout");
    const tabs = openTabs().flatMap((t) => read(t) ?? []);
    await memory.update(TABS + root, withoutGaps(layout, ownTabs(tabs, this.guests)));
    await memory.update(GUESTS, openTabs().flatMap((t) => (t.isDirty ? (read(t)?.uri ?? []) : [])));
    await memory.update(SHOWN, undefined);
    await closeAll();
    // What stays shouldn't split the space of the next project.
    if (vscode.window.tabGroups.all.length > 1 && openTabs().every(read)) await vscode.commands.executeCommand("workbench.action.joinAllGroups");
  }

  /** Shows the files that were open in the project the last time. True if one of them took the keyboard. */
  async bringBack(root: string): Promise<boolean> {
    const { memory, room } = this.collie;
    const { layout, tabs } = memory.get<Tabs>(TABS + root) ?? { layout: undefined, tabs: [] };
    await memory.update(SHOWN, root);
    await memory.update(GUESTS, this.guests.filter((uri) => !tabs.some((t) => t.uri === uri)));
    if (!tabs.length) return false;
    const stayed = openTabs().filter((t) => tabs.some((own) => own.uri === read(t)?.uri));
    // Before the columns: VS Code only makes one of them wider, and the others would be too narrow.
    await room.open();
    if (tabs.some((t) => t.column > 1)) await vscode.commands.executeCommand("vscode.setEditorLayout", layout);
    for (const t of tabs) {
      await open(t);
      if (t.isPinned) await vscode.commands.executeCommand("workbench.action.pinEditor"); // the active one
    }
    // Each one that opened came to the front.
    for (const t of tabs.filter((t) => t.isActive).reverse()) await open(t);
    // Files that weren't saved may have been in another column by now, and then they are open twice.
    const isTwice = (t: vscode.Tab) => openTabs().filter((other) => read(other)?.uri === read(t)?.uri).length > 1;
    const isMoved = (t: vscode.Tab) => !tabs.some((own) => own.uri === read(t)?.uri && own.column === t.group.viewColumn);
    await vscode.window.tabGroups.close(stayed.filter((t) => isTwice(t) && isMoved(t)), true);
    return tabs.some((t) => t.isPinned);
  }
}

const openTabs = () => vscode.window.tabGroups.all.flatMap((g) => g.tabs);

/** Undefined for what can't be opened again from outside, like Claude Code's chats and web pages. */
function read(tab: vscode.Tab): Tab | undefined {
  const { input, label, isPinned, isActive, isPreview } = tab;
  const about = { label, column: tab.group.viewColumn, isPinned, isActive, isPreview };
  if (input instanceof vscode.TabInputText) return { ...about, uri: String(input.uri) };
  if (input instanceof vscode.TabInputTextDiff) return { ...about, uri: String(input.modified), original: String(input.original) };
  if (input instanceof vscode.TabInputCustom || input instanceof vscode.TabInputNotebook) {
    const viewType = input instanceof vscode.TabInputCustom ? input.viewType : (input as vscode.TabInputNotebook).notebookType;
    return { ...about, uri: String(input.uri), viewType };
  }
  return undefined;
}

/** A page that shows how a Markdown file will look. It doesn't say which file that is, so it can't come back. */
const isMarkdown = ({ input }: vscode.Tab) => input instanceof vscode.TabInputWebview && input.viewType.endsWith("markdown.preview");

/** All that belongs to the project, but not Claude Code's chats and the like. Lists of changes don't come back either. */
async function closeAll(except: string[] = []): Promise<void> {
  const its = openTabs().filter((t) => (read(t) || diffsIn(t) || isMarkdown(t)) && !except.includes(read(t)?.uri ?? ""));
  await vscode.window.tabGroups.close(its.filter((t) => !t.isDirty), true);
}

async function open(t: Tab): Promise<void> {
  const uri = vscode.Uri.parse(t.uri);
  // Only the tab that has the keyboard can be pinned.
  const how = { viewColumn: t.column, preview: t.isPreview ?? false, preserveFocus: !t.isPinned };
  try {
    if (t.original !== undefined) await vscode.commands.executeCommand("vscode.diff", vscode.Uri.parse(t.original), uri, t.label, how);
    else if (t.viewType !== undefined) await vscode.commands.executeCommand("vscode.openWith", uri, t.viewType, how);
    else await vscode.window.showTextDocument(uri, how);
  } catch {
    // The file is gone.
  }
}
