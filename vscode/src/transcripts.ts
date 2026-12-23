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
    const content = (message as { content?: string | { type: string; text: string }[] } | undefined)?.content ?? [];
    const texts = typeof content === "string" ? [content] : content.filter((b) => b.type === "text").map((b) => b.text);
    // Editors put context in tags before the person's own words.
    const own = texts.map((t) => t.trim()).find((t) => t && !t.startsWith("<"));
    if (own) return shorten(own.split("\n")[0]!);
  }
  return "";
}

/** Empty for a line cut off by the size limit, or a format this version doesn't know. */
function parse(line: string): Record<string, unknown> {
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
