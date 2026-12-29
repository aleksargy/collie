// Which chats are in the Inbox, and in which order.

import type { Chat, Pane } from "./pane.ts";

/** How a chat is doing there. One that someone has opened is quiet everywhere else. */
export const stateIn = ({ state, opened }: Pick<Chat, "state" | "opened">): Chat["state"] => opened ?? state;

/**
 * Those of all projects on the person's list. Whichever waits for an answer longest comes first, whatever project it is in,
 * and below that whatever happened last. One that is ready stays where it is when someone opens it, until they are done with
 * it. Chats of other projects stay out, and so do quiet ones: those are on the first page.
 */
export function turnsOf({ sections }: Pick<Pane, "sections">): { waiting: Chat[]; ready: Chat[]; working: Chat[] } {
  const projects = sections.flatMap((s) => s.projects);
  const newest = projects.flatMap((p) => [...p.chats, ...p.quiet]).sort((a, b) => b.at - a.at);
  const of = (...states: Chat["state"][]) => newest.filter((c) => states.includes(stateIn(c)));
  return { waiting: of("needs").reverse(), ready: of("finished", "failed"), working: of("working") };
}
