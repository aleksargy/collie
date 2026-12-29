// What Claude Code writes down of a chat. Claude Code documents where these files are, but not what is in them
// (looked up in 2.1.357). Where Collie finds nothing it knows, it does without.

import * as fs from "node:fs";
import { BUILD_IT, DRAFT_PR, sentTo } from "./course.ts";

const END = 128 * 1024;
/** Enough for the first message, unless there is a picture in it. */
const START = 16 * 1024;
const FAR_ENOUGH = 4 * 1024 * 1024;
/** Which program a line is from. */
const PROGRAM = /"entrypoint":"[^"]*"/;
const FROM_EXTENSION = '"entrypoint":"claude-vscode"';

/** How the last turn of a chat ended. `stopped`: the person did it. `open`: it is still going on, or was cut off. `unknown`: nobody can tell right now. */
export type Outcome = "done" | "failed" | "stopped" | "open" | "unknown";

export interface Ending {
  /** When the person or Claude last said something. The time of the file is no help: opening a chat is enough to change it. */
  at: number;
  outcome: Outcome;
}

interface Known extends Ending {
  size: number;
  /** These two are missing if the end doesn't say. */
  title?: string;
  isFromExtension?: boolean;
}

/** What the end of a file says. Files only grow, so one that is as big as before needn't be read again. */
function endOf(file: string): Known | undefined {
  const { size, mtimeMs } = fs.statSync(file, { throwIfNoEntry: false }) ?? {};
  if (size === undefined) return undefined;
  const before = ends.get(file);
  if (before?.size === size) return before;
  let lines: string[] = [];
  let ending: Ending | undefined;
  for (let limit = END; !ending; limit *= 8) {
    lines = readEnd(file, limit).split("\n");
    ending = endingOf(lines);
    if (limit >= size || limit >= FAR_ENOUGH) break;
  }
  const now: Known = { ...(ending ?? { at: mtimeMs!, outcome: "open" }), size };
  const title = titleOf(lines);
  if (title) now.title = title;
  if (lines.some((line) => line.includes(FROM_EXTENSION))) now.isFromExtension = true;
  ends.set(file, now);
  return now;
}

const ends = new Map<string, Known>();

export function endingOf(lines: string[]): Ending | undefined {
  for (const line of lines.toReversed()) {
    if (!/"type":"(user|assistant)"/.test(line)) continue;
    const { type, isMeta, isSidechain, isApiErrorMessage, message, timestamp } = parse(line);
    const at = Date.parse(String(timestamp));
    if ((type !== "user" && type !== "assistant") || isMeta || isSidechain || !at) continue;
    if (type === "user") return { at, outcome: blocksIn(message).some((b) => b.text?.startsWith("[Request interrupted by user")) ? "stopped" : "open" };
    if (isApiErrorMessage) return { at, outcome: "failed" };
    const reason = (message as { stop_reason?: string } | undefined)?.stop_reason;
    return { at, outcome: reason && reason !== "tool_use" ? "done" : "open" };
  }
  return undefined;
}

/** Undefined when there is no such file. */
export function endingIn(file: string): Ending | undefined {
  return endOf(file);
}

/** When the person or Claude last said something. */
export function lastWordIn(file: string): number | undefined {
  return endOf(file)?.at;
}

/** Whether someone had the chat in Claude Code's extension, and not in a terminal or a script. */
export function isFromExtension(file: string): boolean {
  const end = endOf(file);
  // Most often, the end says it already. If not, the chat may have begun there and gone on in a terminal.
  return end ? (end.isFromExtension ??= firstIn(file, (line) => PROGRAM.exec(line)?.[0]) === FROM_EXTENSION) : false;
}

/** These files, the one in which something was said last comes first, after `first`. Reads only as many of them as it has to. */
export function* newestFirst(files: string[], first?: string): Generator<string> {
  if (first && files.includes(first)) yield first;
  // Nothing was said in a file after it was last written. Copies from a container only have full seconds.
  const latest = (file: string) => (fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0) + 1000;
  const unread = files.filter((f) => f !== first).map((file) => ({ file, at: latest(file) })).sort((a, b) => b.at - a.at);
  const read: typeof unread = [];
  for (const { file, at: latest } of unread) {
    while (read[0] && read[0].at >= latest) yield read.shift()!.file;
    const at = lastWordIn(file) ?? 0;
    const next = read.findIndex((r) => r.at < at);
    read.splice(next < 0 ? read.length : next, 0, { file, at });
  }
  for (const { file } of read) yield file;
}

/** The chat's title. Empty if nobody has asked anything in it yet. */
export function titleIn(file: string): string {
  const end = endOf(file);
  return end ? (end.title ??= firstPromptIn(file)) : "";
}

/** Claude Code writes the title again whenever it has written a lot, so it is near the end. */
function titleOf(lines: string[]): string {
  const titles = { "custom-title": "", "ai-title": "" };
  for (const line of lines) {
    if (!line.includes('-title"')) continue;
    const { type, customTitle, aiTitle } = parse(line);
    if (type === "custom-title" && typeof customTitle === "string") titles[type] = customTitle;
    if (type === "ai-title" && typeof aiTitle === "string") titles[type] = aiTitle;
  }
  return Object.values(titles).find((title) => title && !saysNothing(title)) ?? "";
}

/**
 * Whether a title is what every chat is called that a project on claude.ai starts on this computer, or only what the
 * Claude app puts before an answer. When two chats have the same name, Claude Code adds words to one.
 */
export const saysNothing = (title: string) => /^(Local session \(from a project\)|(<|&lt;)!--)/.test(title);

/** The first thing that the person asked. A command of theirs counts if Claude did something with it, unlike /clear. */
export function firstPromptIn(file: string): string {
  let command = "";
  const prompt = firstIn(file, (line) => {
    if (command && line.includes('"type":"assistant"')) return command;
    if (!line.includes('"user"')) return undefined;
    const { type, isMeta, isSidechain, message } = parse(line);
    if (type !== "user" || isMeta || isSidechain) return undefined;
    command ||= commandIn(message);
    const words = wordsIn(message);
    // Better what they say than what they answer to.
    return firstLine(withoutQuotes(words)) || firstLine(words).replace(/^>\s*/, "") || undefined;
  });
  return shorten(prompt ?? "");
}

const firstLine = (text: string) => text.trim().split("\n")[0]!;

/** What the person says themselves. What they answer to comes in lines that start with ">". */
export function withoutQuotes(text: string): string {
  return text.split("\n").filter((line) => !line.startsWith(">")).join("\n").trim();
}

/** What `find` makes of the first line that it can use. A picture in the first message can be big, so this reads on for as long as it has to. */
function firstIn(file: string, find: (line: string) => string | undefined): string | undefined {
  const size = fs.statSync(file, { throwIfNoEntry: false })?.size ?? 0;
  for (let limit = START; ; limit *= 8) {
    for (const line of readStart(file, limit).split("\n")) {
      const found = find(line);
      if (found !== undefined) return found;
    }
    if (limit >= size || limit >= FAR_ENOUGH) return undefined;
  }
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

/** What the person said in this message, with what they answer to. Empty if it holds something else, like the result of a tool. */
export function wordsIn(message: unknown): string {
  const texts = blocksIn(message).flatMap((b) => (b.type === "text" && b.text?.trim()) || []);
  // Editors put context in tags before the person's own words. Commands like /clear are in tags too.
  const own = texts.find((t) => !WRAPPED.test(t));
  if (own) return withoutMarks(ESCAPED_MARK.test(own) ? unescape(own) : own);
  // A program that passes on what someone said elsewhere can put all of it in tags. But so does Claude Code when a helper is done.
  const passedOn = texts.find((t) => !/^<(ide|system|command|local-command|task)[-_]/.test(t)) ?? "";
  const words = passedOn.replace(ATTACHED, "").replace(/<((?:ide|system)[-_][\w-]*)\b[^]*?<\/\1>/gi, "").replace(/<\/?[a-z][^<>]*>/gi, "").replace(/\s*\n\s*/g, "\n").trim();
  // What is left can't hold tags of that program's own any more, so what looks like one is from the person.
  return withoutMarks(unescape(words));
}

/** The Claude app puts one before each part of a message that answers something, and then what it answers to, in lines that start with ">". */
const MARK = /<!-- reply\b[^<>]*-->\s*/g;
const ESCAPED_MARK = /&lt;!-- reply\b/;
const withoutMarks = (text: string) => text.replace(MARK, "");

const ENTITIES: Record<string, string> = { lt: "<", gt: ">", quot: '"', apos: "'", "#39": "'", "#x27": "'", amp: "&" };
/** Each only once: what was "&lt;" to begin with is "&amp;lt;" here. */
const unescape = (text: string) => text.replace(/&(lt|gt|quot|apos|#39|#x27|amp);/g, (_, name: string) => ENTITIES[name]!);

/** A command like "/review the prices". */
function commandIn(message: unknown): string {
  const text = blocksIn(message).map((b) => b.text ?? "").join("");
  const [name, args] = ["name", "args"].map((part) => new RegExp(`<command-${part}>([^<]*)</`).exec(text)?.[1]?.trim());
  return [name, args].filter(Boolean).join(" ");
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

/** A skill that a chat ran, and when. */
export interface Skill {
  /** As Claude Code calls it: with the name of its plugin in front, if it has one. */
  name: string;
  at: number;
  /** No skill, but Collie's own words for this step, which it writes where the person has no skill for it. */
  isWords?: true;
}

interface Ran {
  size: number;
  /** How far the file was read: up to the end of its last whole line. */
  read: number;
  skill?: Skill | undefined;
}

const ran = new Map<string, Ran>();
const SKILL = '"attributionSkill":"';
const STARTS_SKILL = '"name":"Skill"';

/**
 * The skill that a chat ran last. Claude Code notes it with each answer that came of one, whether the person asked for the
 * skill or Claude took it up itself (looked up in 2.1.358, and not documented). Files only grow, so after the first time
 * this only reads what is new.
 */
export function skillIn(file: string): Skill | undefined {
  const size = fs.statSync(file, { throwIfNoEntry: false })?.size;
  if (size === undefined) return undefined;
  const before = ran.get(file);
  if (before?.size === size) return before.skill;
  // One that got shorter is another file.
  const known = before && before.size < size ? before : undefined;
  const from = known?.read ?? Math.max(0, size - FAR_ENOUGH);
  const text = readPart(file, () => from, size - from);
  const whole = text.slice(0, text.lastIndexOf("\n") + 1);
  const now: Ran = { size, read: from + Buffer.byteLength(whole), skill: lastSkill(whole.split("\n")) ?? known?.skill };
  ran.set(file, now);
  return now.skill;
}

export function lastSkill(lines: string[]): Skill | undefined {
  for (const line of lines.toReversed()) {
    const isSent = line.includes(BUILD_IT) || line.includes(DRAFT_PR);
    if (!line.includes(SKILL) && !line.includes(STARTS_SKILL) && !isSent) continue;
    const { type, isSidechain, attributionSkill, timestamp, message } = parse(line);
    // A helper's skill is its own.
    if (isSidechain) continue;
    const at = Date.parse(String(timestamp)) || 0;
    const to = type === "user" && isSent ? sentTo(typed(message)) : undefined;
    if (to) return { name: to, at, isWords: true };
    if (type !== "assistant") continue;
    // Until Claude has said something with the skill, there is only the line that starts it.
    const name = typeof attributionSkill === "string" && attributionSkill ? attributionSkill : started(message);
    if (name) return { name, at };
  }
  return undefined;
}

/** What a message of the person says, without what Claude Code puts around it. */
function typed(message: unknown): string {
  const content = (message as { content?: unknown } | undefined)?.content;
  const text = typeof content === "string" ? content : Array.isArray(content) ? (content.find((c: { type?: unknown }) => c?.type === "text") as { text?: unknown } | undefined)?.text : "";
  return typeof text === "string" ? text.trim() : "";
}

/** The skill that Claude starts in this message, if it starts one. */
function started(message: unknown): string | undefined {
  const content = (message as { content?: unknown } | undefined)?.content;
  if (!Array.isArray(content)) return undefined;
  const use = content.findLast((c: { type?: unknown; name?: unknown }) => c?.type === "tool_use" && c.name === "Skill") as { input?: { skill?: unknown } } | undefined;
  return typeof use?.input?.skill === "string" && use.input.skill ? use.input.skill : undefined;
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
