// The Notebook list: the notes Claude keeps in every project, and which of them are shared.

import * as vscode from "vscode";
import { groupOf, mayShare, type Groups } from "./groups.ts";
import { shareId, type Share } from "./notebook.ts";
import { isOutOfDate, notesIn, titleOfNote, type NotebookContent, type NoteNode } from "./noteList.ts";
import { projectOf } from "./projects.ts";

export interface ProjectNode {
  kind: "project";
  root: string;
}

export interface GroupNode {
  kind: "group";
  /** Undefined for the projects without a group. */
  group: string | undefined;
}

type Node = GroupNode | ProjectNode | NoteNode;

export class NotebookView implements vscode.TreeDataProvider<Node> {
  private content: NotebookContent = { notes: [], shares: [], groups: {}, projects: [], running: [] };
  private drawn = "";
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this.changed.event;

  show(content: NotebookContent): void {
    this.content = content;
    const drawing = JSON.stringify(content);
    if (drawing === this.drawn) return;
    this.drawn = drawing;
    this.changed.fire();
  }

  getChildren(node?: Node): Node[] {
    if (!node) return Object.keys(this.content.groups).length ? this.groups() : this.projectsIn(undefined);
    if (node.kind === "group") return this.projectsIn(node.group);
    if (node.kind === "project") return notesIn(this.content, node.root);
    return [];
  }

  /** VS Code asks for this to unfold the way to a node. */
  getParent(node: Node): Node | undefined {
    if (node.kind === "note") return { kind: "project", root: node.root };
    if (node.kind === "group" || !Object.keys(this.content.groups).length) return undefined;
    return { kind: "group", group: groupOf(this.content.groups, node.root) };
  }

  private groups(): GroupNode[] {
    const names = [...Object.keys(this.content.groups), undefined];
    return names.map((group): GroupNode => ({ kind: "group", group })).filter((g) => this.projectsIn(g.group).length);
  }

  private projectsIn(group: string | undefined): ProjectNode[] {
    const { notes, shares, groups, projects } = this.content;
    const all = [...notes.map((n) => n.root), ...shares.map((s) => s.root), ...projects, ...Object.values(groups).flat()];
    return [...new Set(all)]
      .filter((root) => groupOf(groups, root) === group)
      .map((root): ProjectNode => ({ kind: "project", root }))
      .sort((a, b) => projectOf(a.root).name.localeCompare(projectOf(b.root).name));
  }

  getTreeItem(node: Node): vscode.TreeItem {
    const { Expanded, Collapsed, None } = vscode.TreeItemCollapsibleState;
    if (node.kind === "group") return groupItem(node.group);
    if (node.kind === "project") {
      const count = notesIn(this.content, node.root).length;
      const item = new vscode.TreeItem(projectOf(node.root).name, count ? (count > 12 ? Collapsed : Expanded) : None);
      // VS Code folds up a row that gets its first note, unless it counts as a new one.
      item.id = `project:${node.root}:${count ? "notes" : "empty"}`;
      item.iconPath = new vscode.ThemeIcon("repo");
      item.description = count ? String(count) : "no notes yet";
      item.tooltip = node.root;
      item.contextValue = groupOf(this.content.groups, node.root) === undefined ? "project" : "project grouped";
      return item;
    }
    const { note, share, isCopy } = node;
    const item = new vscode.TreeItem(titleOfNote(node), None);
    item.id = `note:${node.root}:${share?.id ?? shareId(note!)}`;
    const isChanged = isOutOfDate(node);
    const state = isCopy ? "arrow-small-right" : isChanged ? "sync" : share ? "live-share" : "note";
    item.iconPath = new vscode.ThemeIcon(state, isChanged ? new vscode.ThemeColor("charts.yellow") : undefined);
    item.description = this.describe(node, isChanged);
    item.tooltip = this.tooltip(node);
    item.command = { command: "collie.openNote", title: "Open Note", arguments: [node] };
    item.contextValue = ["note", isCopy ? "copy" : note ? "original" : "gone", share && !isCopy ? "shared" : "", isChanged ? "changed" : ""]
      .filter(Boolean)
      .join(" ");
    return item;
  }

  private describe({ root, note, share, isCopy }: NoteNode, isChanged: boolean): string {
    if (isCopy) return `from ${share!.from}`;
    if (!share) return note?.from ? `from ${note.from}` : "";
    const names = share.to.map((r) => projectOf(r).name);
    const across = share.to.some((r) => !mayShare(this.content.groups, root, r)) ? "in another group" : "";
    return [note ? "" : this.whyMissing(share), isChanged ? "changed since you shared it" : "", `shared with ${names.join(", ")}`, across].filter(Boolean).join(" · ");
  }

  /** The note is in a container that isn't running, so nobody can tell whether it is still there. */
  private isAway(share: Share): boolean {
    return share.homes !== undefined && !this.content.running.includes(share.root);
  }

  private whyMissing(share: Share): string {
    return this.isAway(share) ? "container not running" : "deleted here";
  }

  private tooltip({ note, share, isCopy }: NoteNode): vscode.MarkdownString {
    const md = new vscode.MarkdownString();
    const parts = [
      note?.description ?? share?.description,
      isCopy && `A copy of a note from ${share!.from}, shared on ${share!.day}`,
      !note && (this.isAway(share!) ? "The note is in the project's dev container, which isn't running." : "The original is gone. The projects it is shared with still have their copy."),
      note?.container && "In the project's dev container",
    ];
    parts.filter((p) => p).forEach((p, i) => (i ? md.appendMarkdown("\n\n") : md).appendText(p as string));
    return md;
  }
}

/** The heading of a group, the same in both lists. */
export function groupItem(group: string | undefined): vscode.TreeItem {
  const item = new vscode.TreeItem(group ?? "No group", vscode.TreeItemCollapsibleState.Expanded);
  item.id = group === undefined ? "nogroup" : `group:${group}`;
  item.contextValue = group === undefined ? "nogroup" : "group";
  item.tooltip =
    group === undefined
      ? "These projects can share notes with each other, but not with a group."
      : `Projects in “${group}” can share notes with each other, but not with projects outside it.`;
  return item;
}
