// What a notification says about a chat: first what happened, in a few words, then which chat it is. All of what Claude
// wants is in Collie's panel, where there is room for it.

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
