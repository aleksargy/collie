// What a chat gets to read when someone comments on a line of a change.

export interface Remark {
  /** The file as the chat knows it. */
  file: string;
  /** The first and the last line, counted from 1. */
  first: number;
  last: number;
  /** What is in these lines. */
  lines: string[];
  /** Whether the lines are those from before the change. */
  isBefore: boolean;
  /** Whether the chat finds something else in the file, because the person hasn't saved it. */
  isUnsaved: boolean;
  comment: string;
}

/**
 * Claude Code marks what is pasted into a chat, and Claude only follows it if the message asks for that. So this goes in front
 * where Collie has another way to put the first comment there.
 */
export const HEADING = "My comments on your changes:";

/** More of them would hide the comment. The chat can look into the file. */
const MOST_LINES = 8;
/** Longer lines are in files that a program wrote. Claude Code takes no more than 150 KB. */
const MOST_LETTERS = 200;

export function textOf({ file, first, last, lines, isBefore, isUnsaved, comment }: Remark): string {
  const where = first === last ? `line ${first}` : `lines ${first} to ${last}`;
  const which = isBefore ? " as it was before" : isUnsaved ? " (I haven't saved this yet)" : "";
  const quote = lines.slice(0, MOST_LINES).map((l) => `> ${l.length > MOST_LETTERS ? `${l.slice(0, MOST_LETTERS)}…` : l}`.trimEnd());
  if (lines.length > MOST_LINES) quote.push("> …");
  return [`In ${file}, ${where}${which}:`, ...quote, comment.trim()].join("\n");
}

/** What to have in the clipboard for a comment that Collie can't put into the chat. One that waits there already stays. */
export function withCopied(clipboard: string, lastCopied: string | undefined, text: string): string {
  return lastCopied !== undefined && clipboard === lastCopied ? `${lastCopied}\n\n${text}` : text;
}
