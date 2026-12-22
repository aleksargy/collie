// Which chat the side bar on the right shows. Claude Code doesn't tell, so this follows what Collie can see.

import type { Row } from "./rows.ts";

export interface OnShow {
  /** Undefined when Collie can't tell. */
  key?: string;
  /** When that was last known to be so. */
  at: number;
}

/** `rows` are the chats of this window's project. When in doubt, no chat counts as shown: a notification too many beats one too few. */
export function onShowNow(was: OnShow, rows: Row[]): OnShow {
  let now = was;
  for (const { key, entry } of rows) {
    // Claude Code starts a chat when someone opens it, be it a new or an old one.
    if (entry.agent.startedAt > now.at) now = { key, at: entry.agent.startedAt };
  }
  for (const { key, entry } of rows) {
    // Someone may have gone there in Claude Code's own list, and written something.
    if (key !== now.key && entry.bucket === "working" && (entry.since ?? 0) > now.at) now = { at: entry.since! };
  }
  return now;
}
