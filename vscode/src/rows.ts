// One chat as Collie's lists show it.

import { shownBucket, type Bucket, type Entry } from "./ledger.ts";
import { isPlaceholder, ownFolder, projectOf, titleOf, transcriptOf } from "./projects.ts";
import { lastWordIn } from "./transcripts.ts";

export interface Row {
  key: string;
  entry: Entry;
  bucket: Bucket;
  /** When something last happened in it. That someone opened it doesn't count. */
  at: number;
  title: string;
  project: string;
  root: string;
  worktree?: string;
}

/** `transcript` is where to read what the chat is about, if that isn't the usual place. */
export function toRow(key: string, entry: Entry, seenAt: number | undefined, transcript = transcriptOf(entry.agent)): Row {
  const { root, name, worktree } = projectOf(entry.agent.cwd);
  const bucket = shownBucket(entry, seenAt);
  const since = entry.since ?? entry.agent.startedAt;
  // A chat that has been quiet all along may be here only because someone opened it.
  const at = entry.bucket === "quiet" ? (lastWordIn(transcript) ?? since) : since;
  return { key, entry, bucket, at, title: titleOf(entry.agent, transcript), project: name, root, ...(worktree ? { worktree } : {}) };
}

/** Claude Code starts a chat as soon as its pane opens. Until someone writes in it, there is nothing to list. */
export function isBlank({ entry, title }: Row): boolean {
  return entry.bucket === "quiet" && entry.agent.kind === "interactive" && isPlaceholder(title, ownFolder(entry.agent));
}

/** Longest wait first where someone is waiting, newest first everywhere else. */
export function sortRows(rows: Row[]): Row[] {
  return rows.sort((a, b) => (a.bucket === "needs" && b.bucket === "needs" ? a.at - b.at : b.at - a.at));
}

export function ago(ms: number): string {
  const min = Math.floor(ms / 60_000);
  if (min < 1) return "now";
  if (min < 60) return `${min}m`;
  const h = Math.floor(min / 60);
  return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
}
