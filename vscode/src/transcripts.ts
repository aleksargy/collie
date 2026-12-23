// What Claude Code writes down of a chat. Claude Code documents where these files are, but not what is in them
// (looked up in 2.1.355). Where Collie finds nothing it knows, it does without.

import * as fs from "node:fs";

const START = 512 * 1024;
const END = 64 * 1024;
const FAR_ENOUGH = 4 * 1024 * 1024;

/** Whether someone had the chat in Claude Code's extension, and not in a terminal or a script. */
export function isFromExtension(file: string): boolean {
  const size = Math.min(fs.statSync(file, { throwIfNoEntry: false })?.size ?? 0, START);
  const before = looked.get(file);
  if (before && (before.isIt || before.size === size)) return before.isIt;
  const isIt = readStart(file, START).split("\n").some((line) => line.includes('"type":"user"') && line.includes('"entrypoint":"claude-vscode"'));
  looked.set(file, { size, isIt });
  return isIt;
}

/** Files only grow, so the same start needn't be read twice. */
const looked = new Map<string, { size: number; isIt: boolean }>();

/** When the person or Claude last said something. The time of the file is no help: opening a chat is enough to change it. */
export function lastWordIn(file: string): number | undefined {
  const { size, mtimeMs } = fs.statSync(file, { throwIfNoEntry: false }) ?? {};
  if (size === undefined) return undefined;
  const before = words.get(file);
  if (before?.size === size) return before.at;
  let at: number | undefined;
  for (let limit = END; at === undefined; limit *= 8) {
    at = readEnd(file, limit).split("\n").reverse().map(timeOf).find((t) => t !== undefined);
    if (limit >= size || limit >= FAR_ENOUGH) break;
  }
  at ??= mtimeMs!;
  words.set(file, { size, at });
  return at;
}

const words = new Map<string, { size: number; at: number }>();

function timeOf(line: string): number | undefined {
  if (!/"type":"(user|assistant)"/.test(line)) return undefined;
  const { type, isMeta, timestamp } = parse(line);
  if ((type !== "user" && type !== "assistant") || isMeta) return undefined;
  return Date.parse(String(timestamp)) || undefined;
}

/** The chat's title. Claude Code writes it again whenever it has written a lot, so it is near the end. */
export function titleIn(file: string): string {
  const titles = { "custom-title": "", "ai-title": "" };
  for (const line of readEnd(file, 128 * 1024).split("\n")) {
    if (!line.includes('-title"')) continue;
    const { type, customTitle, aiTitle } = parse(line);
    if (type === "custom-title" && typeof customTitle === "string") titles[type] = customTitle;
    if (type === "ai-title" && typeof aiTitle === "string") titles[type] = aiTitle;
  }
  return titles["custom-title"] || titles["ai-title"] || firstPromptIn(file);
}

/** The first thing that the person asked. */
export function firstPromptIn(file: string): string {
  for (const line of readStart(file, START).split("\n")) {
    if (!line.includes('"user"')) continue;
    const { type, isMeta, isSidechain, message } = parse(line);
    if (type !== "user" || isMeta || isSidechain) continue;
    const own = wordsIn(message);
    if (own) return shorten(own.split("\n")[0]!);
  }
  return "";
}

interface Block {
  type: string;
  text?: string;
  name?: string;
}

function blocksIn(message: unknown): Block[] {
  const content = (message as { content?: string | Block[] } | undefined)?.content ?? [];
  return typeof content === "string" ? [{ type: "text", text: content }] : content;
}

/** What the person said in this message. Empty if it holds something else, like the result of a tool. */
function wordsIn(message: unknown): string {
  const texts = blocksIn(message).flatMap((b) => (b.type === "text" && b.text?.trim()) || []);
  // Editors put context in tags before the person's own words. Commands like /clear are in tags too.
  const own = texts.find((t) => !WRAPPED.test(t));
  if (own) return own;
  // A program that passes on what someone said elsewhere can put all of it in tags.
  const passedOn = texts.find((t) => !/^<(ide|system|command|local-command)[-_]/.test(t)) ?? "";
  return passedOn.replace(ATTACHED, "").replace(/<((?:ide|system)[-_][\w-]*)\b[^]*?<\/\1>/gi, "").replace(/<\/?[a-z][^<>]*>/gi, "").replace(/\s*\n\s*/g, "\n").trim();
}

/** Files that come before the words, like @"/tmp/picture.png". */
const ATTACHED = /^(@("[^"]*"|\S+)\s+)+/;
const WRAPPED = /^(@("[^"]*"|\S+)\s+)*<[a-z]/i;

/** Something that was said, and what Claude did right after. */
export interface Said {
  who: "person" | "claude";
  text: string;
  at: number | undefined;
  /** The tools that Claude used, and how often. */
  did: Record<string, number>;
}

/** The last things said in a chat, up to `most`. */
export function conversationIn(file: string, most = 40): Said[] {
  const said: Said[] = [];
  for (const line of readEnd(file, FAR_ENOUGH).split("\n")) {
    if (!/"type":"(user|assistant)"/.test(line)) continue;
    const { type, isMeta, isSidechain, message, timestamp } = parse(line);
    if (isMeta || isSidechain) continue;
    const at = Date.parse(String(timestamp)) || undefined;
    if (type === "user") {
      const text = wordsIn(message);
      if (text) said.push({ who: "person", text, at, did: {} });
    } else if (type === "assistant") {
      for (const block of blocksIn(message)) {
        const text = block.type === "text" ? block.text?.trim() : "";
        if (text) said.push({ who: "claude", text, at, did: {} });
        if (block.type !== "tool_use" || !block.name) continue;
        if (said.at(-1)?.who !== "claude") said.push({ who: "claude", text: "", at, did: {} });
        const { did } = said.at(-1)!;
        const tool = block.name.replace(/^mcp__.*__/, "").replace(/_/g, " ");
        did[tool] = (did[tool] ?? 0) + 1;
      }
    }
  }
  return said.slice(-most);
}

/** Empty for a line cut off by the size limit, or a format this version doesn't know. */
export function parse(line: string): Record<string, unknown> {
  try {
    return (JSON.parse(line) ?? {}) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function shorten(s: string): string {
  return s.length > 60 ? `${s.slice(0, 57).trimEnd()}…` : s;
}

/** Empty when there is no such file. */
export function readStart(file: string, limit = 4096): string {
  return readPart(file, () => 0, limit);
}

function readEnd(file: string, limit: number): string {
  return readPart(file, (size) => Math.max(0, size - limit), limit);
}

function readPart(file: string, from: (size: number) => number, limit: number): string {
  let fd: number | undefined;
  try {
    fd = fs.openSync(file, "r");
    const { size } = fs.fstatSync(fd);
    const buf = Buffer.alloc(Math.min(limit, size));
    return buf.toString("utf8", 0, fs.readSync(fd, buf, 0, buf.length, from(size)));
  } catch {
    return "";
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}
