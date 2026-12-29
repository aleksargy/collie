// A folder that every VS Code window's Collie reads and writes, so that one window asks Claude Code
// for the list, all windows show the same thing, and a notification appears once.

import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import type { Move, Seen, State } from "./ledger.ts";
import type { Told } from "./notice.ts";

/** Which chats Collie has started itself. Nothing else knows that, and the chats stay when someone starts over. */
export const RUNS = "runs.json";

export interface Win {
  /** The window's extension host. Chats in the Claude Code panel are its child processes. */
  pid: number;
  /** The shells of its terminals. */
  shells: number[];
  focused: boolean;
  /** Addresses, not paths: a window can have a folder open that is inside a container. */
  folders: string[];
  workspaceFile?: string;
  /**
   * Missing for a window on this computer. For a dev container, the project's folder on this computer.
   * Process ids and paths only mean something within one place.
   */
  place?: string;
  /** Set for the window that shows one project after the other. `folders` then holds the one on show. */
  isCollies?: boolean;
  at: number;
}

/**
 * Whether Collie put VS Code's panes in place. `old`: an earlier Collie did, and put them somewhere else.
 * `withoutChanges`: Collie 0.8 did, and all is well but for Source Control, which is still where VS Code has it.
 */
export type Panes = "untouched" | "old" | "withoutChanges" | "inPlace";
/** What the file says. For `old` it is empty. */
const NOTED: Partial<Record<Panes, string>> = { withoutChanges: "terminal below", inPlace: "terminal below, changes left" };

const WINDOW_GONE_MS = 60_000;
const LOCK_STALE_MS = 30_000;
const OLD_LOCK_STALE_MS = 10_000;
const CLAIM_KEEP_MS = 60 * 60_000;
const MESSAGE_KEEP_MS = 15_000;
/** A window that is only just opening needs longer to get to its messages, most of all with a container. */
export const OPENING_KEEP_MS = 3 * 60_000;
/** By then, Claude Code has long deleted the chat, unless someone told it to keep them all. */
const ARCHIVE_KEEP_MS = 365 * 24 * 60 * 60_000;
/** The folder of the archive, from when Collie only hid chats. */
const ARCHIVE = "hidden";
const OUT = " out";
/** Up to 0.24, a chat left the Inbox as soon as someone opened it, and there was only the time. */
const OPENED = " opened";
/** Of so many chats, Collie remembers that a Mac notification was about them. */
const MOST_NOTIFIED = 20;
/** So many Mac notifications Collie remembers, to take them away again. Nobody leaves that many there. */
const MOST_SHOWN = 200;
/** For so long after a notification has come, a click is about that one. macOS takes it out of sight by then. */
const IN_SIGHT_MS = 8_000;

export class Shared {
  readonly dir: string;
  readonly inbox: string;

  constructor(dir: string) {
    this.dir = dir;
    this.inbox = path.join(dir, "inbox");
    for (const d of ["windows", "seen", ARCHIVE, "claims", "inbox", "addresses"]) fs.mkdirSync(path.join(dir, d), { recursive: true });
  }

  state(): State | undefined {
    const s = readJson<State>(path.join(this.dir, "state.json"));
    return s?.version === 1 ? s : undefined;
  }

  writeState(s: State): void {
    writeJson(path.join(this.dir, "state.json"), s);
  }

  /** Runs `work` unless another window is already at it. */
  async locked(work: () => Promise<void>): Promise<void> {
    const lock = path.join(this.dir, "poll.lock");
    const age = Date.now() - (fs.statSync(lock, { throwIfNoEntry: false })?.mtimeMs ?? Date.now());
    const owner = readNumber(lock);
    // That window crashed, or was closed right then. Up to Collie 0.9.2, the lock doesn't say whose it is.
    if (age > (owner ? LOCK_STALE_MS : OLD_LOCK_STALE_MS) || (owner && !isAlive(owner))) fs.rmSync(lock, { force: true });
    if (!createNew(lock, String(process.pid))) return;
    try {
      await work();
    } finally {
      fs.rmSync(lock, { force: true });
    }
  }

  writeWindow(w: Win): void {
    writeJson(path.join(this.dir, "windows", `${w.pid}.json`), w);
  }

  removeWindow(pid: number): void {
    fs.rmSync(path.join(this.dir, "windows", `${pid}.json`), { force: true });
  }

  windows(now: number): Win[] {
    const dir = path.join(this.dir, "windows");
    return list(dir).flatMap((f) => {
      const w = readJson<Win>(path.join(dir, f));
      if (w && now - w.at < WINDOW_GONE_MS && isAlive(w.pid)) return [w];
      if (w) fs.rmSync(path.join(dir, f), { force: true });
      return [];
    });
  }

  /** The person has looked at the chat, or is done with it. */
  markSeen(key: string, { at, isDone }: Seen): void {
    fs.writeFileSync(path.join(this.dir, "seen", key), `${at}${isDone ? "" : OPENED}`);
  }

  seen(key: string): Seen | undefined {
    const text = read(path.join(this.dir, "seen", key));
    const at = parseInt(text ?? "", 10);
    return Number.isNaN(at) ? undefined : { at, isDone: !text!.endsWith(OPENED) };
  }

  /** Into the archive, or out of it. `name` is as in `nameOf`. */
  move(name: string, { into, at }: Move): void {
    fs.writeFileSync(path.join(this.dir, ARCHIVE, name), `${at}${into ? "" : OUT}`);
  }

  /** The last time that someone did that, for all chats with which someone did. */
  moves(): Map<string, Move> {
    return new Map(list(path.join(this.dir, ARCHIVE)).flatMap((name): [string, Move][] => {
      const move = this.moveOf(name);
      return move ? [[name, move]] : [];
    }));
  }

  moveOf(name: string): Move | undefined {
    const text = read(path.join(this.dir, ARCHIVE, name));
    const at = parseInt(text ?? "", 10);
    return Number.isNaN(at) ? undefined : { into: !text!.endsWith(OUT), at };
  }

  /** True for the first window to ask. */
  claim(key: string, at: number): boolean {
    return createNew(path.join(this.dir, "claims", `${key}-${at}`));
  }

  /**
   * Asks another window to do something once it has the focus. `to` is the window's process, or the project
   * of a window that is only just opening.
   */
  send(to: number | string, message: string): void {
    writeJson(this.letter(to), { key: message, at: Date.now() });
  }

  receive(to: number | string, now: number): string | undefined {
    const file = this.letter(to);
    const message = readJson<{ key: string; at: number }>(file);
    if (!message) return undefined;
    fs.rmSync(file, { force: true });
    return now - message.at < (typeof to === "number" ? MESSAGE_KEEP_MS : OPENING_KEEP_MS) ? message.key : undefined;
  }

  private letter(to: number | string): string {
    return path.join(this.inbox, `${typeof to === "number" ? to : hash(to)}.json`);
  }

  /** Where the panes of VS Code are. */
  get panes(): Panes {
    const text = read(path.join(this.dir, "set-up"));
    if (text === undefined) return "untouched";
    return (["withoutChanges", "inPlace"] as const).find((p) => NOTED[p] === text) ?? "old";
  }

  set panes(panes: Panes) {
    if (panes === "untouched") fs.rmSync(path.join(this.dir, "set-up"), { force: true });
    else fs.writeFileSync(path.join(this.dir, "set-up"), NOTED[panes] ?? "");
  }

  get isSetUp(): boolean {
    return this.panes !== "untouched";
  }

  /** True once: for the first window that asks after Collie was installed. */
  welcome(): boolean {
    return createNew(path.join(this.dir, "welcomed"));
  }

  /** True once: for the first window that asks after Collie got its comments. Before that, set-up knew nothing of VS Code's tab for them. */
  hasNewComments(): boolean {
    return createNew(path.join(this.dir, "comments"));
  }

  /** True once: for the first window that asks after Collie got its new look. */
  hasNewLook(): boolean {
    return createNew(path.join(this.dir, "look"));
  }

  /** True once: Collie makes its side of the window wide, and from then on leaves that to the person. */
  isToWiden(): boolean {
    return createNew(path.join(this.dir, "wide"));
  }

  /** True once: for the first window that asks after Collie learned to take its Mac notifications away. Older ones left theirs there. */
  hasOldNotifications(): boolean {
    return createNew(path.join(this.dir, "swept"));
  }

  /** Which paint the chats of each project have, as in paint.ts. Projects that were on the list once keep theirs. */
  get paint(): Record<string, number> {
    return readJson<Record<string, number>>(path.join(this.dir, "paint.json")) ?? {};
  }

  set paint(paint: Record<string, number>) {
    writeJson(path.join(this.dir, "paint.json"), paint);
  }

  /** Forgets everything. The folders stay, because other windows are using them. */
  clear(): void {
    for (const f of fs.readdirSync(this.dir, { withFileTypes: true })) {
      if (f.name === RUNS) continue;
      const full = path.join(this.dir, f.name);
      if (!f.isDirectory()) fs.rmSync(full, { force: true });
      else for (const inner of fs.readdirSync(full)) fs.rmSync(path.join(full, inner), { force: true });
    }
  }

  /** What a project was last open as, for example in its dev container. */
  rememberAddress(root: string, address: string): void {
    if (this.addressOf(root) !== address) fs.writeFileSync(path.join(this.dir, "addresses", hash(root)), address);
  }

  addressOf(root: string): string | undefined {
    return read(path.join(this.dir, "addresses", hash(root)));
  }

  /** The Mac's notification leaves this file when someone clicks it. */
  get clicked(): string {
    return path.join(this.inbox, "clicked");
  }

  /** Notes which chats the last Mac notifications were about, the newest one at the end. */
  notified(key: string, at: number): void {
    const others = this.lastNotified().filter((n) => n.key !== key);
    fs.writeFileSync(path.join(this.dir, "notified"), [...others, { key, at }].slice(-MOST_NOTIFIED).map((n) => `${n.at} ${n.key}`).join("\n"));
  }

  private lastNotified(): { key: string; at: number }[] {
    const lines = (read(path.join(this.dir, "notified")) ?? "").split("\n").filter(Boolean);
    return lines.map((l) => {
      const [, at, key] = /^(\d+) (.+)$/.exec(l) ?? [, 0, l]; // up to 0.22.0 without a time
      return { key: key!, at: Number(at) };
    });
  }

  /** The Mac notifications that may still be there, in the list of all notifications. There is one for a chat at most. */
  get told(): Told[] {
    const lines = (read(path.join(this.dir, "told")) ?? "").split("\n");
    return lines.flatMap((l) => {
      const [, since, key] = /^(\d+) (.+)$/.exec(l) ?? [];
      return key ? [{ key, since: Number(since) }] : [];
    });
  }

  set told(told: Told[]) {
    const file = path.join(this.dir, "told");
    const perChat = [...new Map(told.map((t) => [t.key, t])).values()];
    if (perChat.length) fs.writeFileSync(file, perChat.slice(-MOST_SHOWN).map((t) => `${t.since} ${t.key}`).join("\n"));
    else fs.rmSync(file, { force: true });
  }

  /**
   * Someone just clicked a notification: that of one of these chats. If one had only just come, it is that one. Only
   * the first window to ask gets it.
   */
  takeClick(now: number): string[] | undefined {
    const at = fs.statSync(this.clicked, { throwIfNoEntry: false })?.mtimeMs;
    if (at === undefined) return undefined;
    try {
      fs.unlinkSync(this.clicked);
    } catch {
      return undefined;
    }
    if (now - at >= MESSAGE_KEEP_MS) return undefined;
    const all = this.lastNotified();
    const inSight = all.filter((n) => at - n.at < IN_SIGHT_MS);
    return (inSight.length ? inSight : all).map((n) => n.key);
  }

  tidy(now: number, entries: State["entries"]): void {
    fs.rmSync(path.join(this.dir, "tokens.json"), { force: true }); // up to 0.14.0, Collie counted tokens there
    for (const f of list(path.join(this.dir, "seen"))) {
      if (!entries[f]) fs.rmSync(path.join(this.dir, "seen", f), { force: true });
    }
    for (const f of list(path.join(this.dir, ARCHIVE))) {
      if (now - (this.moveOf(f)?.at ?? 0) > ARCHIVE_KEEP_MS) fs.rmSync(path.join(this.dir, ARCHIVE, f), { force: true });
    }
    for (const f of list(path.join(this.dir, "claims"))) {
      const file = path.join(this.dir, "claims", f);
      const age = now - (fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? now);
      if (age > CLAIM_KEEP_MS) fs.rmSync(file, { force: true });
    }
  }
}

/** One window speaks for all of them: the one in front, or any one if the person is in another app. */
export function speaker(windows: Win[]): Win | undefined {
  const byPid = [...windows].sort((a, b) => a.pid - b.pid);
  return byPid.find((w) => w.focused) ?? byPid[0];
}

export function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === "EPERM";
  }
}

function list(dir: string): string[] {
  return fs.readdirSync(dir).filter((f) => !f.endsWith(".tmp"));
}

function createNew(file: string, text = ""): boolean {
  try {
    fs.writeFileSync(file, text, { flag: "wx" });
    return true;
  } catch {
    return false;
  }
}

function hash(text: string): string {
  return createHash("sha256").update(text).digest("hex").slice(0, 16);
}

function read(file: string): string | undefined {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return undefined;
  }
}

function readNumber(file: string): number | undefined {
  const text = read(file);
  return text === undefined ? undefined : Number(text);
}

function readJson<T>(file: string): T | undefined {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8")) as T;
  } catch {
    return undefined;
  }
}

function writeJson(file: string, data: unknown): void {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data));
  fs.renameSync(tmp, file); // readers never see half a file
}
