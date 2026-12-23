// The key that goes to the chat that needs the person: which one that is.

import { isInterrupted } from "./agents.ts";
import type { Row } from "./rows.ts";

/** The chats to look at, in this order. One that was interrupted only waits for someone to go on with it. */
function rankOf({ bucket, entry }: Row): number {
  if (bucket === "needs") return isInterrupted(entry.agent) ? 1 : 0;
  return bucket === "finished" ? (entry.failed ? 2 : 3) : Infinity;
}

/** The one that has waited longest, or the one after the chat that the person is looking at. */
export function nextUp(rows: Row[], here: string | undefined): Row | undefined {
  const waiting = rows.filter((r) => rankOf(r) < Infinity).sort((a, b) => rankOf(a) - rankOf(b) || a.at - b.at);
  return waiting[(waiting.findIndex((r) => r.key === here) + 1) % waiting.length];
}
