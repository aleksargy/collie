// Which chats are in the Inbox, and in which order.

import type { Chat, Pane } from "./pane.ts";

/**
 * Those of all projects on the person's list. Whichever waits for an answer longest comes first, whatever project it is in,
 * and below that whatever happened last. Chats of other projects stay out.
 */
export function turnsOf({ sections }: Pick<Pane, "sections">): { waiting: Chat[]; ready: Chat[]; working: Chat[]; quiet: Chat[] } {
  const projects = sections.flatMap((s) => s.projects);
  const newest = projects.flatMap((p) => p.chats).sort((a, b) => b.at - a.at);
  const of = (...states: Chat["state"][]) => newest.filter((c) => states.includes(c.state));
  return { waiting: of("needs").reverse(), ready: of("finished", "failed"), working: of("working"), quiet: projects.flatMap((p) => p.quiet).sort((a, b) => b.at - a.at) };
}
