// A folder that every VS Code window's Collie reads and writes, so that one window asks Claude Code
// for the list, all windows show the same thing, and a notification appears once.

import * as fs from "node:fs";
import * as path from "node:path";
import { canHide, type State } from "./ledger.ts";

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
  at: number;
}

const WINDOW_GONE_MS = 60_000;
const LOCK_STALE_MS = 30_000;
const CLAIM_KEEP_MS = 60 * 60_000;
const MESSAGE_KEEP_MS = 15_000;
/** A chat can be missing for a while, for example while its container is stopped. */
const HIDDEN_KEEP_MS = 7 * 24 * 60 * 60_000;

export class Shared {
  readonly dir: string;
  readonly inbox: string;

  constructor(dir: string) {
    this.dir = dir;
    this.inbox = path.join(dir, "inbox");
    for (const d of ["windows", "seen", "hidden", "claims", "inbox"]) fs.mkdirSync(path.join(dir, d), { recursive: true });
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

  hide(key: string, at: number): void {
    fs.writeFileSync(path.join(this.dir, "hidden", key), String(at));
  }

  unhide(key: string): void {
    fs.rmSync(path.join(this.dir, "hidden", key), { force: true });
  }

  hiddenAt(key: string): number | undefined {
    return readTime(path.join(this.dir, "hidden", key));
  }

  /** True for the first window to ask. */
  claim(key: string, at: number): boolean {
    return createNew(path.join(this.dir, "claims", `${key}-${at}`));
  }

  /** Asks another window to go to an agent once it has the focus. */
  send(pid: number, key: string): void {
    writeJson(path.join(this.inbox, `${pid}.json`), { key, at: Date.now() });
  }

  receive(pid: number, now: number): string | undefined {
    const file = path.join(this.inbox, `${pid}.json`);
    const message = readJson<{ key: string; at: number }>(file);
    if (!message) return undefined;
    fs.rmSync(file, { force: true });
    return now - message.at < MESSAGE_KEEP_MS ? message.key : undefined;
  }

  tidy(now: number, entries: State["entries"]): void {
    for (const f of list(path.join(this.dir, "seen"))) {
      if (!entries[f]) fs.rmSync(path.join(this.dir, "seen", f), { force: true });
    }
    for (const f of list(path.join(this.dir, "hidden"))) {
      const isOver = entries[f] ? !canHide(entries[f]) : now - (this.hiddenAt(f) ?? 0) > HIDDEN_KEEP_MS;
      if (isOver) this.unhide(f);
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

function readTime(file: string): number | undefined {
  try {
    return Number(fs.readFileSync(file, "utf8"));
  } catch {
    return undefined;
  }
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
