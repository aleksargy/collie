// One chat as the lists and the cockpit show it.

import { shownBucket, type Bucket, type Entry } from "./ledger.ts";
import { isPlaceholder, projectOf, titleOf } from "./projects.ts";

export interface Row {
  key: string;
  entry: Entry;
  bucket: Bucket;
  title: string;
  project: string;
  root: string;
  worktree?: string;
}

export function toRow(key: string, entry: Entry, seenAt: number | undefined): Row {
  const { root, name, worktree } = projectOf(entry.agent.cwd);
  const bucket = shownBucket(entry, seenAt);
  return { key, entry, bucket, title: titleOf(entry.agent), project: name, root, ...(worktree ? { worktree } : {}) };
}

/** Claude Code starts a chat as soon as its pane opens. Until someone writes in it, there is nothing to list. */
export function isBlank({ entry, title }: Row): boolean {
  return entry.bucket === "quiet" && entry.agent.kind === "interactive" && isPlaceholder(title, entry.agent.cwd);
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
