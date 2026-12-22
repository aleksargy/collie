// The Agents list.

import * as vscode from "vscode";
import { waitingShort, waitingText } from "./agents.ts";
import { shownBucket, type Bucket, type Entry } from "./ledger.ts";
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

type Node = { section: Bucket } | Row;

export class AgentsView implements vscode.TreeDataProvider<Node> {
  private rows: Row[] = [];
  private drawn = "";
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this.changed.event;

  show(rows: Row[]): void {
    this.rows = sortRows(rows);
    // Redrawing on every reading would make hovers and spinners jump.
    const drawing = JSON.stringify(this.rows.map((r) => [r.key, r.bucket, r.title, this.describe(r), r.entry.failed]));
    if (drawing === this.drawn) return;
    this.drawn = drawing;
    this.changed.fire();
  }

  getChildren(node?: Node): Node[] {
    if (!node) {
      return SECTIONS.filter((s) => this.rows.some((r) => r.bucket === s.bucket)).map((s) => ({ section: s.bucket }));
    }
    return "section" in node ? this.rows.filter((r) => r.bucket === node.section) : [];
  }

  getTreeItem(node: Node): vscode.TreeItem {
    if ("section" in node) {
      const section = SECTIONS.find((s) => s.bucket === node.section)!;
      const open = node.section === "quiet" ? "Collapsed" : "Expanded";
      const item = new vscode.TreeItem(section.label, vscode.TreeItemCollapsibleState[open]);
      item.id = `section:${node.section}`;
      item.description = String(this.rows.filter((r) => r.bucket === node.section).length);
      return item;
    }
    const item = new vscode.TreeItem(node.title);
    item.id = node.key;
    item.iconPath = node.entry.failed && node.bucket === "finished" ? FAILED : ICONS[node.bucket];
    item.description = this.describe(node);
    item.tooltip = this.tooltip(node);
    item.command = { command: "collie.open", title: "Go to Agent", arguments: [node] };
    // A container's window can't take in folders from this computer, so don't offer that there.
    const here = (vscode.workspace.workspaceFolders ?? []).some(
      (f) => f.uri.scheme !== "file" || isInside(node.entry.agent.cwd, f.uri.fsPath),
    );
    item.contextValue = ["agent", node.bucket, here ? "here" : "elsewhere"].join(" ");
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
