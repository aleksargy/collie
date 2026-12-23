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
  comment: string;
}

/**
 * Claude Code marks what is pasted into a chat, and Claude only follows it if the message asks for that. So this goes in front
 * where Collie has another way to put the first comment there.
 */
export const HEADING = "My comments on your changes:";

/** More of them would hide the comment. The chat can look into the file. */
const MOST_LINES = 8;

export function textOf({ file, first, last, lines, isBefore, comment }: Remark): string {
  const where = first === last ? `line ${first}` : `lines ${first} to ${last}`;
  const quote = lines.slice(0, MOST_LINES).map((l) => `> ${l}`.trimEnd());
  if (lines.length > MOST_LINES) quote.push("> …");
  return [`In ${file}, ${where}${isBefore ? " as it was before" : ""}:`, ...quote, comment.trim()].join("\n");
}
