// Which chat the side bar on the right shows. Claude Code doesn't tell, so this follows what Collie can see.

import { EXTENSION } from "./agents.ts";
import type { Row } from "./rows.ts";

export interface OnShow {
  /** Undefined when Collie can't tell. */
  key?: string;
  /** What runs it, if that is known. */
  process?: string;
  /** When that was last known to be so. */
  at: number;
}

/** `rows` are the chats of this window's project. When in doubt, no chat counts as shown: a notification too many beats one too few. */
export function onShowNow(was: OnShow, rows: Row[]): OnShow {
  const inPane = rows.filter(canBeInPane);
  // After /clear, the same process goes on with another chat.
  const shown = inPane.find((r) => r.key === was.key) ?? inPane.find((r) => was.process !== undefined && processOf(r) === was.process);
  let now = shown ? onShow(shown, was.at) : was;
  for (const row of inPane) {
    const { startedAt } = row.entry.agent;
    // Claude Code starts a chat when someone opens it, be it a new or an old one.
    if (startedAt > now.at) now = onShow(row, startedAt);
  }
  for (const { key, entry } of inPane) {
    // Someone may have gone there in Claude Code's own list, and written something.
    if (key !== now.key && entry.bucket === "working" && (entry.since ?? 0) > now.at) now = { at: entry.since! };
  }
  return now;
}

/** Not one in the background or in a terminal. Where Collie can't tell which program runs a chat, it may be in there. */
function canBeInPane({ entry: { agent } }: Row): boolean {
  return agent.kind === "interactive" && (agent.entrypoint ?? EXTENSION) === EXTENSION;
}

function onShow(row: Row, at: number): OnShow {
  const process = processOf(row);
  return { key: row.key, ...(process === undefined ? {} : { process }), at };
}

function processOf({ entry: { agent } }: Row): string | undefined {
  return agent.pid === undefined ? undefined : `${agent.container?.id ?? ""} ${agent.pid}`;
}
