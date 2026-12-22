// The Agents list.

import * as path from "node:path";
import * as vscode from "vscode";
import { waitingShort, waitingText } from "./agents.ts";
import type { Change } from "./changes.ts";
import { groupOf, type Groups } from "./groups.ts";
import { shownBucket, type Bucket, type Entry } from "./ledger.ts";
import { groupItem, type GroupNode } from "./notebookView.ts";
import { isInside, projectOf, titleOf } from "./projects.ts";

export interface Row {
  key: string;
  entry: Entry;
  bucket: Bucket;
  title: string;
  project: string;
  root: string;
  worktree?: string;
}

const SECTIONS: { bucket: Bucket; label: string }[] = [
  { bucket: "needs", label: "Needs you" },
  { bucket: "finished", label: "Just finished" },
  { bucket: "working", label: "Working" },
  { bucket: "quiet", label: "Quiet" },
];

const ICONS: Record<Bucket, vscode.ThemeIcon> = {
  needs: new vscode.ThemeIcon("bell-dot", new vscode.ThemeColor("charts.yellow")),
  finished: new vscode.ThemeIcon("pass-filled", new vscode.ThemeColor("charts.green")),
  working: new vscode.ThemeIcon("loading~spin", new vscode.ThemeColor("charts.blue")),
  quiet: new vscode.ThemeIcon("circle-outline", new vscode.ThemeColor("disabledForeground")),
};
const FAILED = new vscode.ThemeIcon("error", new vscode.ThemeColor("charts.red"));

export function toRow(key: string, entry: Entry, seenAt: number | undefined): Row {
  const { root, name, worktree } = projectOf(entry.agent.cwd);
  const bucket = shownBucket(entry, seenAt);
  return { key, entry, bucket, title: titleOf(entry.agent), project: name, root, ...(worktree ? { worktree } : {}) };
}

/** Longest wait first where someone is waiting, newest first everywhere else. */
export function sortRows(rows: Row[]): Row[] {
  const time = (r: Row) => r.entry.since ?? r.entry.agent.startedAt;
  return rows.sort((a, b) => (a.bucket === "needs" && b.bucket === "needs" ? time(a) - time(b) : time(b) - time(a)));
}

export function ago(ms: number): string {
  const min = Math.floor(ms / 60_000);
  if (min < 1) return "now";
  if (min < 60) return `${min}m`;
  const h = Math.floor(min / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}

/** One file under an agent. Without a change it says that there are none. */
export interface FileNode {
  row: Row;
  change?: Change;
  uri?: vscode.Uri;
}

/** Without groups, or for the agents that need you, a section holds the agents of every project. */
interface Section {
  section: Bucket;
  group?: GroupNode;
}

type Node = Section | GroupNode | Row | FileNode;

export class AgentsView implements vscode.TreeDataProvider<Node> {
  private rows: Row[] = [];
  private groups: Groups = {};
  private drawn = "";
  private readonly filesOf: (row: Row) => Promise<FileNode[]>;
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this.changed.event;

  constructor(filesOf: (row: Row) => Promise<FileNode[]>) {
    this.filesOf = filesOf;
  }

  show(rows: Row[], groups: Groups): void {
    this.rows = sortRows(rows);
    this.groups = groups;
    // Redrawing on every reading would make hovers and spinners jump.
    const drawing = JSON.stringify([groups, this.rows.map((r) => [r.key, r.bucket, r.title, this.describe(r), r.entry.failed])]);
    if (drawing === this.drawn) return;
    this.drawn = drawing;
    this.changed.fire();
  }

  redraw(): void {
    this.changed.fire();
  }

  async getChildren(node?: Node): Promise<Node[]> {
    if (!node) {
      if (!Object.keys(this.groups).length) return SECTIONS.map((s): Section => ({ section: s.bucket })).filter((s) => this.rowsIn(s).length);
      const groups = [...Object.keys(this.groups), undefined].map((group): GroupNode => ({ kind: "group", group }));
      // Whoever waits for you comes first, whatever group they are in.
      return [{ section: "needs" }, ...groups].filter((n) => this.rowsIn(n as Section | GroupNode).length) as Node[];
    }
    if ("section" in node) return this.rowsIn(node);
    if ("kind" in node) {
      const rows = this.rowsIn(node);
      const active = (["finished", "working"] as const).flatMap((b) => rows.filter((r) => r.bucket === b));
      return rows.length > active.length ? [...active, { section: "quiet", group: node }] : active;
    }
    if ("row" in node) return [];
    const files = await this.filesOf(node);
    return files.length ? files : [{ row: node }];
  }

  private rowsIn(node: Section | GroupNode): Row[] {
    const inGroup = (r: Row, g: GroupNode) => groupOf(this.groups, r.root) === g.group;
    if ("kind" in node) return this.rows.filter((r) => r.bucket !== "needs" && inGroup(r, node));
    return this.rows.filter((r) => r.bucket === node.section && (!node.group || inGroup(r, node.group)));
  }

  getTreeItem(node: Node): vscode.TreeItem {
    if ("section" in node) {
      const section = SECTIONS.find((s) => s.bucket === node.section)!;
      const open = node.section === "quiet" ? "Collapsed" : "Expanded";
      const item = new vscode.TreeItem(section.label, vscode.TreeItemCollapsibleState[open]);
      item.id = `section:${node.section}${node.group ? `:${node.group.group ?? ""}` : ""}`;
      item.description = String(this.rowsIn(node).length);
      return item;
    }
    if ("kind" in node) {
      const item = groupItem(node.group);
      item.description = String(this.rowsIn(node).length);
      return item;
    }
    if ("row" in node) return this.fileItem(node);
    const { Collapsed, None } = vscode.TreeItemCollapsibleState;
    const item = new vscode.TreeItem(node.title, node.entry.agent.sessionId ? Collapsed : None);
    item.id = node.key;
    item.iconPath = node.entry.failed && node.bucket === "finished" ? FAILED : ICONS[node.bucket];
    item.description = this.describe(node);
    item.tooltip = this.tooltip(node);
    item.command = { command: "collie.open", title: "Go to Agent", arguments: [node] };
    // A container's window can't take in folders from this computer, so don't offer that there.
    const here = (vscode.workspace.workspaceFolders ?? []).some(
      (f) => f.uri.scheme !== "file" || isInside(node.entry.agent.cwd, f.uri.fsPath),
    );
    const grouped = groupOf(this.groups, node.root) === undefined ? "" : "grouped";
    item.contextValue = ["agent", node.bucket, here ? "here" : "elsewhere", grouped].join(" ").trim();
    return item;
  }

  private fileItem({ row, change, uri }: FileNode): vscode.TreeItem {
    if (!change || !uri) {
      const none = new vscode.TreeItem("No changed files");
      none.id = `${row.key}:none`;
      none.tooltip = "Collie sees the files Claude edits itself, not the ones its commands change.";
      return none;
    }
    const item = new vscode.TreeItem(path.basename(change.file));
    item.id = `${row.key}:${change.file}`;
    item.iconPath = vscode.ThemeIcon.File;
    item.resourceUri = uri;
    const base = row.entry.agent.container?.folder ?? row.entry.agent.cwd;
    const dir = path.dirname(isInside(change.file, base) ? path.relative(base, change.file) : change.file);
    item.description = [change.kind === "edited" ? "" : change.kind, dir === "." ? "" : dir].filter(Boolean).join(" · ");
    item.tooltip = change.file;
    item.contextValue = change.kind === "deleted" ? "file deleted" : "file";
    item.command = { command: "collie.openChange", title: "Show What Changed", arguments: [{ row, change, uri }] };
    return item;
  }

  private describe(r: Row): string {
    const what = r.bucket === "needs" ? waitingShort(r.entry.agent) : r.entry.failed && r.bucket === "finished" ? "failed" : "";
    const when = r.entry.since === undefined ? "" : ago(Date.now() - r.entry.since);
    return [r.project, what, when].filter(Boolean).join(" · ");
  }

  private tooltip(r: Row): vscode.MarkdownString {
    const a = r.entry.agent;
    const md = new vscode.MarkdownString();
    md.appendText(r.title);
    if (r.bucket === "needs") md.appendText(` ${waitingText(a)}`);
    md.appendMarkdown("\n\n");
    md.appendText(`Project: ${r.project}`);
    if (r.worktree) md.appendMarkdown("\n\n").appendText(`Worktree: ${r.worktree}`);
    md.appendMarkdown("\n\n").appendText(`Folder: ${a.cwd}`);
    md.appendMarkdown("\n\n").appendText(`Started: ${new Date(a.startedAt).toLocaleString()}`);
    if (a.container) md.appendMarkdown("\n\n").appendText("Runs in the project's dev container");
    if (a.kind === "background") md.appendMarkdown("\n\n").appendText("Runs in the background");
    return md;
  }
}
