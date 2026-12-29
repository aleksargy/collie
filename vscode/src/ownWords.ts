// What the person wrote in a chat, and how often a check of theirs stopped Claude in it. A chat can be big, so this reads
// it line by line, and only looks into the lines that it needs.

import * as fs from "node:fs";
import { createInterface } from "node:readline";
import { parse, withoutQuotes, wordsIn } from "./transcripts.ts";

export interface OwnWords {
  wrote: { text: string; at: number }[];
  /** The checks that stopped Claude, by their names, once for each time. */
  stops: { check: string; at: number }[];
}

/** The programs that a person types into. The rest are scripts. */
const TYPED = ["claude-vscode", "cli"];

/** Claude Code puts one of these before what a hook says: https://code.claude.com/docs/en/hooks (seen in 2.1.358). */
const FROM_HOOK = /hook error: |^Stop hook feedback:/;
const CHECK = /\[check: ([\w-]+)\]/;

/** `isOwn`: whether the person started the chat through Collie, which looks like a script. */
export function wordsOf(line: string, isOwn: boolean): { text: string; at: number } | { check: string; at: number } | undefined {
  if (!line.includes('"type":"user"')) return undefined;
  const isStop = line.includes("[check: ");
  // Most of these lines are what a tool gave back.
  if (!isStop && line.includes('"tool_use_id"')) return undefined;
  const { type, isMeta, isSidechain, entrypoint, origin, message, timestamp } = parse(line);
  const at = Date.parse(String(timestamp));
  if (type !== "user" || !at) return undefined;
  if (isStop) {
    const said = saidBack(message);
    const check = FROM_HOOK.test(said) ? CHECK.exec(said)?.[1] : undefined;
    if (check) return { check, at };
  }
  const { kind = "human" } = (origin ?? {}) as { kind?: string };
  if (isMeta || isSidechain || kind !== "human" || !(isOwn || TYPED.includes(String(entrypoint)))) return undefined;
  const text = withoutQuotes(wordsIn(message));
  return text && !text.startsWith("[Request interrupted by user") ? { text, at } : undefined;
}

/** What a tool or a hook gave back. */
function saidBack(message: unknown): string {
  const content = (message as { content?: unknown } | undefined)?.content;
  if (typeof content === "string") return content;
  const [first] = Array.isArray(content) ? (content as { content?: unknown }[]) : [];
  return typeof first?.content === "string" ? first.content : "";
}

export async function ownWordsIn(file: string, from: number, isOwn: boolean): Promise<OwnWords> {
  const found: OwnWords = { wrote: [], stops: [] };
  for await (const line of createInterface({ input: fs.createReadStream(file), crlfDelay: Infinity })) {
    const words = wordsOf(line, isOwn);
    if (!words || words.at < from) continue;
    if ("check" in words) found.stops.push(words);
    else found.wrote.push(words);
  }
  return found;
}
