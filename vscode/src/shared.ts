// A folder that every VS Code window's Collie reads and writes, so that one window asks Claude Code
// for the list, all windows show the same thing, and a notification appears once.

import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { nameOf } from "./agents.ts";
import { canArchive, type State } from "./ledger.ts";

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
const CLAIM_KEEP_MS = 60 * 60_000;
const MESSAGE_KEEP_MS = 15_000;
/** A window that is only just opening needs longer to get to its messages, most of all with a container. */
export const OPENING_KEEP_MS = 3 * 60_000;
/** By then, Claude Code has long deleted the chat, unless someone told it to keep them all. */
const ARCHIVE_KEEP_MS = 365 * 24 * 60 * 60_000;
/** The folder of the archive, from when Collie only hid chats. */
const ARCHIVE = "hidden";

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
    if (age > LOCK_STALE_MS) fs.rmSync(lock, { force: true }); // that window crashed
    if (!createNew(lock)) return;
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

  markSeen(key: string, at: number): void {
    fs.writeFileSync(path.join(this.dir, "seen", key), String(at));
  }

  seenAt(key: string): number | undefined {
    return readTime(path.join(this.dir, "seen", key));
  }

  /** `name` is as in `nameOf`. */
  archive(name: string, at: number): void {
    fs.writeFileSync(path.join(this.dir, ARCHIVE, name), String(at));
  }

  unarchive(name: string): void {
    fs.rmSync(path.join(this.dir, ARCHIVE, name), { force: true });
  }

  archivedAt(name: string): number | undefined {
    return readTime(path.join(this.dir, ARCHIVE, name));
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

  /** Forgets everything. The folders stay, because other windows are using them. */
  clear(): void {
    for (const f of fs.readdirSync(this.dir, { withFileTypes: true })) {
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

  /** Which chat the last Mac notification was about. */
  notified(key: string): void {
    fs.writeFileSync(path.join(this.dir, "notified"), key);
  }

  /** The chat of the notification that was just clicked. Only the first window to ask gets it. */
  takeClick(now: number): string | undefined {
    const at = fs.statSync(this.clicked, { throwIfNoEntry: false })?.mtimeMs;
    if (at === undefined) return undefined;
    try {
      fs.unlinkSync(this.clicked);
    } catch {
      return undefined;
    }
    return now - at < MESSAGE_KEEP_MS ? read(path.join(this.dir, "notified")) : undefined;
  }

  tidy(now: number, entries: State["entries"]): void {
    for (const f of list(path.join(this.dir, "seen"))) {
      if (!entries[f]) fs.rmSync(path.join(this.dir, "seen", f), { force: true });
    }
    const active = new Set(Object.values(entries).flatMap((e) => (canArchive(e) ? [] : [nameOf(e.agent)])));
    for (const f of list(path.join(this.dir, ARCHIVE))) {
      if (active.has(f) || now - (this.archivedAt(f) ?? 0) > ARCHIVE_KEEP_MS) this.unarchive(f);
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

function isAlive(pid: number): boolean {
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

function createNew(file: string): boolean {
  try {
    fs.closeSync(fs.openSync(file, "wx"));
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

function readTime(file: string): number | undefined {
  const time = read(file);
  return time === undefined ? undefined : Number(time);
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
