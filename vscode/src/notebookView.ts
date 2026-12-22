// The Notebook list: the notes Claude keeps in every project, and which of them are shared.

import * as vscode from "vscode";
import { groupOf, mayShare, type Groups } from "./groups.ts";
import { shareId, type Share } from "./notebook.ts";
import { isSameNote, type Note } from "./notes.ts";
import { projectOf } from "./projects.ts";

export interface ProjectNode {
  kind: "project";
  root: string;
}

export interface NoteNode {
  kind: "note";
  root: string;
  /** Missing when the original is gone, or when its container isn't running. */
  note?: Note;
  share?: Share;
  /** This is a copy that `share` put here. */
  isCopy: boolean;
}

export interface GroupNode {
  kind: "group";
  /** Undefined for the projects without a group. */
  group: string | undefined;
}

type Node = GroupNode | ProjectNode | NoteNode;

export interface NotebookContent {
  notes: Note[];
  shares: Share[];
  groups: Groups;
  /** Projects to list even if Claude has no notes for them yet. */
  projects: string[];
  /** Projects whose dev container is running. */
  running: string[];
}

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
    if (node.kind === "project") return this.notesIn(node.root);
    return [];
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

  private notesIn(root: string): NoteNode[] {
    const { notes, shares } = this.content;
    const nodes = new Map<string, NoteNode>();
    for (const note of notes.filter((n) => n.root === root)) {
      const inside = note.container?.id;
      const source = shares.find((s) => s.copies.some((c) => c.container === inside && c.dir === note.dir && c.file === note.file));
      if (source) {
        // The project can have the same copy on this computer and in its container.
        nodes.set(source.id, { kind: "note", root, note, share: source, isCopy: true });
        continue;
      }
      const id = shareId(note);
      const share = shares.find((s) => s.id === id && s.to.length);
      nodes.set(id, { kind: "note", root, note, ...(share ? { share } : {}), isCopy: false });
    }
    for (const share of shares) {
      if (share.root === root && share.to.length && !nodes.has(share.id)) nodes.set(share.id, { kind: "note", root, share, isCopy: false });
    }
    return [...nodes.values()].sort((a, b) => Number(a.isCopy) - Number(b.isCopy) || titleOfNote(a).localeCompare(titleOfNote(b)));
  }

  getTreeItem(node: Node): vscode.TreeItem {
    const { Expanded, Collapsed, None } = vscode.TreeItemCollapsibleState;
    if (node.kind === "group") return groupItem(node.group);
    if (node.kind === "project") {
      const count = this.notesIn(node.root).length;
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
    const isChanged = !isCopy && note && share && !isSameNote(note.text, share.text);
    const state = isCopy ? "arrow-small-right" : isChanged ? "sync" : share ? "live-share" : "note";
    item.iconPath = new vscode.ThemeIcon(state, isChanged ? new vscode.ThemeColor("charts.yellow") : undefined);
    item.description = this.describe(node, Boolean(isChanged));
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

export function titleOfNote({ note, share, isCopy }: NoteNode): string {
  return (isCopy ? share?.title : note?.title) ?? share?.title ?? "";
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
