// How many tokens each chat has used. Claude Code writes down with each answer what it took, also in the files of the
// helpers that a chat starts. Files only grow, so Collie reads what is new in them and keeps the sums.

import * as fs from "node:fs";
import * as path from "node:path";
import { DAY_MS, SPAN_MS, sumOf, type Kinds } from "./kinds.ts";
import { defaultConfigDir } from "./projects.ts";
import { parse } from "./transcripts.ts";

/** The sums of one file. */
export interface Tally {
  /** How far it was read. */
  size: number;
  total: number;
  /** By spans of ten minutes, counted from 1970. Only those of the last days. */
  spans: Record<string, Kinds>;
  /** The last answers. Claude Code writes a line for each part of an answer, and each says what all of it took so far. */
  last: [id: string, span: number, kinds: Kinds][];
}

/** A week, and a day more for where it began. */
const KEEP_MS = 8 * DAY_MS;
/** Parts of an answer can have those of a helper between them. */
const FEW = 12;
const CHUNK = 1024 * 1024;
/** Claude Code's chat runs in the same process, so it gets a turn after so long. */
const TURN_MS = 12;

export const emptyTally = (): Tally => ({ size: 0, total: 0, spans: {}, last: [] });

function add(to: Kinds, what: Kinds, sign: 1 | -1 = 1): void {
  for (let i = 0; i < 4; i++) to[i]! += sign * what[i]!;
}

export function addLine(tally: Tally, line: string): void {
  if (!line.includes('"usage"') || !line.includes('"assistant"')) return;
  const { type, message, timestamp, forkedFrom } = parse(line);
  const { id, usage } = (message ?? {}) as { id?: string; usage?: Record<string, unknown> };
  const at = Date.parse(String(timestamp));
  // A chat that began as a copy of another one has the lines of that one too.
  if (type !== "assistant" || !id || !usage || !at || forkedFrom) return;
  const number = (key: string) => (typeof usage[key] === "number" ? (usage[key] as number) : 0);
  const kinds: Kinds = [number("input_tokens"), number("output_tokens"), number("cache_creation_input_tokens"), number("cache_read_input_tokens")];
  const before = tally.last.findIndex(([known]) => known === id);
  if (before >= 0) {
    const [, span, old] = tally.last.splice(before, 1)[0]!;
    tally.total -= sumOf(old);
    if (tally.spans[span]) add(tally.spans[span], old, -1);
  }
  const span = Math.floor(at / SPAN_MS);
  tally.total += sumOf(kinds);
  add((tally.spans[span] ??= [0, 0, 0, 0]), kinds);
  tally.last.push([id, span, kinds]);
  if (tally.last.length > FEW) tally.last.shift();
}

/** Reads what was added to the file. One that is shorter than before is a new one. */
export async function readOn(file: string, before: Tally | undefined, size: number, pause: () => Promise<void> | undefined): Promise<Tally> {
  const tally = before && before.size <= size ? before : emptyTally();
  if (tally.size === size) return tally;
  const handle = await fs.promises.open(file, "r");
  try {
    const chunk = Buffer.alloc(CHUNK);
    let rest = Buffer.alloc(0);
    for (let at = tally.size; at < size; ) {
      const { bytesRead } = await handle.read(chunk, 0, CHUNK, at);
      if (!bytesRead) break;
      at += bytesRead;
      const all = Buffer.concat([rest, chunk.subarray(0, bytesRead)]);
      const end = all.lastIndexOf(10) + 1;
      for (const line of all.toString("utf8", 0, end).split("\n")) {
        addLine(tally, line);
        await pause();
      }
      tally.size += end;
      rest = Buffer.from(all.subarray(end)); // half a line, and the other half may not be written yet
    }
  } finally {
    await handle.close();
  }
  return tally;
}

/** A file that says what a chat took, and which chat. */
export interface Source {
  file: string;
  session: string;
}

/** What comes out of the tallies: by chat, all together, and by chat for the last days. The list only shows the first. */
export interface Sums {
  bySession: Map<string, number>;
  spans: Map<number, Kinds>;
  week: Map<string, number>;
}

export class TokenBook {
  private readonly file: string;
  private readonly tallies: Map<string, Tally>;
  private isReading = false;
  private isChanged = false;

  /** `file` keeps the sums while VS Code is closed. */
  constructor(file: string) {
    this.file = file;
    this.tallies = new Map(Object.entries(readSaved(file)));
  }

  /** Reads what is new in these files. False if it is still at it. */
  async read(sources: Source[], now = Date.now()): Promise<boolean> {
    if (this.isReading) return false;
    this.isReading = true;
    let turn = Date.now();
    const pause = () => {
      if (Date.now() - turn < TURN_MS) return undefined;
      return new Promise<void>(setImmediate).then(() => void (turn = Date.now()));
    };
    try {
      for (const { file } of sources) {
        const { size } = fs.statSync(file, { throwIfNoEntry: false }) ?? {};
        const before = this.tallies.get(file);
        if (size === undefined || before?.size === size) continue;
        const tally = await readOn(file, before, size, pause).catch(() => undefined); // it was deleted just now
        if (!tally) continue;
        for (const span of Object.keys(tally.spans)) if (Number(span) * SPAN_MS < now - KEEP_MS) delete tally.spans[span];
        this.tallies.set(file, tally);
        this.isChanged = true;
        await pause();
      }
    } finally {
      this.isReading = false;
    }
    return true;
  }

  save(): void {
    if (!this.isChanged) return;
    this.isChanged = false;
    for (const file of this.tallies.keys()) if (!fs.existsSync(file)) this.tallies.delete(file);
    const tmp = `${this.file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ version: 1, tallies: Object.fromEntries(this.tallies) }));
    fs.renameSync(tmp, this.file);
  }

  sums(sources: Source[], now = Date.now()): Sums {
    const sums: Sums = { bySession: new Map(), spans: new Map(), week: new Map() };
    const weekAgo = (now - 7 * DAY_MS) / SPAN_MS;
    for (const { file, session } of sources) {
      const tally = this.tallies.get(file);
      if (!tally) continue;
      sums.bySession.set(session, (sums.bySession.get(session) ?? 0) + tally.total);
      for (const [span, kinds] of Object.entries(tally.spans)) {
        const all = sums.spans.get(Number(span)) ?? [0, 0, 0, 0];
        add(all, kinds);
        sums.spans.set(Number(span), all);
        if (Number(span) >= weekAgo) sums.week.set(session, (sums.week.get(session) ?? 0) + sumOf(kinds));
      }
    }
    return sums;
  }
}

function readSaved(file: string): Record<string, Tally> {
  try {
    const { version, tallies } = JSON.parse(fs.readFileSync(file, "utf8")) as { version: number; tallies: Record<string, Tally> };
    return version === 1 ? tallies : {};
  } catch {
    return {};
  }
}

/**
 * The files of all chats on this computer in which something was written after `since`, and all those in `dirs`. A chat's
 * helpers have files of their own, in a folder with the chat's name.
 */
export function sourcesIn(dirs: string[], since: number, projects = path.join(defaultConfigDir(), "projects")): Source[] {
  const whole = new Set(dirs.map(real));
  // Collie's window has a link among them, to the chats of the project on show.
  const all = new Set([...whole, ...foldersIn(projects).map(real)]);
  return [...all].flatMap((dir) => {
    const isNew = (file: string) => whole.has(dir) || (fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0) > since;
    return namesIn(dir).flatMap((name): Source[] => {
      if (name.endsWith(".jsonl")) {
        const file = path.join(dir, name);
        return isNew(file) ? [{ file, session: name.slice(0, -6) }] : [];
      }
      return helpersIn(path.join(dir, name, "subagents")).filter(isNew).map((file) => ({ file, session: name }));
    });
  });
}

function helpersIn(dir: string): string[] {
  return namesIn(dir).flatMap((name) => (name.endsWith(".jsonl") ? [path.join(dir, name)] : name.includes(".") ? [] : helpersIn(path.join(dir, name))));
}

const foldersIn = (dir: string) => namesIn(dir).map((name) => path.join(dir, name));

function namesIn(dir: string): string[] {
  try {
    return fs.readdirSync(dir);
  } catch {
    return []; // not there, or not a folder
  }
}

function real(dir: string): string {
  try {
    return fs.realpathSync(dir);
  } catch {
    return dir;
  }
}
