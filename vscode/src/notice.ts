// What a notification says about a chat: first what happened, in a few words, then which chat it is. All of what Claude
// wants is in Collie's panel, where there is room for it. And which notifications have had their day.

import type { Ask } from "./asks.ts";

/** A longer one runs over the notification's first line, and then nobody can tell where the chat's name begins. */
const LONGEST = 56;
/** A question is the news itself, so it may take two lines. */
const LONGEST_QUESTION = 110;
const LONGEST_TITLE = 64;

/** What Claude wants to do with each tool, without saying to what. */
const IN_GENERAL: Record<string, string> = {
  Bash: "run a command",
  Edit: "change a file",
  NotebookEdit: "change a notebook",
  Write: "write a file",
  Read: "look at a file",
  Glob: "look for files",
  Grep: "search the files",
  WebFetch: "open a web page",
  WebSearch: "search the web",
};

export function cut(text: string, longest: number): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length <= longest ? line : `${line.slice(0, longest - 1).trimEnd()}…`;
}

/** What a chat asks for, as the end of a sentence that begins with the chat. With all of it only where that is short. */
export function shortOf(ask: Ask): string {
  if (ask.kind === "plan") return "has a plan for you to read";
  if (ask.kind === "question") return `asks: “${cut(ask.object, LONGEST_QUESTION)}”`;
  const whole = `wants to ${ask.verb.toLowerCase()} ${ask.object}`.replace(/\s+/g, " ").trim();
  // What isn't whole was cut short, and half a command would look like all of it here.
  if (ask.isWhole && whole.length <= LONGEST) return whole;
  const [, server, name] = /^mcp__(.+?)__(.+)$/.exec(ask.tool) ?? [];
  return `wants to ${IN_GENERAL[ask.tool] ?? (server ? `use ${name} of ${server}` : `use ${ask.tool}`)}`;
}

/**
 * The text of a notification that has the project as its title. `what` is the end of a sentence about the chat, like
 * "has finished".
 */
export function noticeOf(title: string, what: string): string {
  const first = what === "has finished" ? "Finished" : what.charAt(0).toUpperCase() + what.slice(1);
  return `${first}\n${cut(title, LONGEST_TITLE)}`;
}

/** A chat, and since when it is as its notification says: since it asked that, or since it finished. */
export interface Told {
  key: string;
  since: number;
}

/**
 * Which notifications to take away, by the chats they are about: those that say something that isn't so any more,
 * because the person answered, opened the chat or ticked it off. A chat that asked and then finished while someone
 * looked at it gets no new notification, so the one with its question has to go as well. `told` are the notifications
 * that may still be there. `open` are the chats that need the person or have finished. `others` are chats to try as
 * well, without knowing whether they ever had one.
 */
export function dealtWith(told: Told[], open: Told[], others: string[] = []): string[] {
  const stays = new Set(open.map(({ key, since }) => `${key} ${since}`));
  const waiting = new Set(open.map(({ key }) => key));
  const gone = told.filter(({ key, since }) => !stays.has(`${key} ${since}`)).map(({ key }) => key);
  return [...new Set([...gone, ...others.filter((key) => !waiting.has(key))])];
}
