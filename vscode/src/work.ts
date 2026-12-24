// What the chats that aren't quiet have changed so far: how many lines, and which files two of them change at once.

import * as path from "node:path";
import { nameOf } from "./agents.ts";
import { Changes, type Change } from "./changes.ts";
import type { Count } from "./count.ts";
import type { Row } from "./rows.ts";

export interface Done extends Count {
  files: number;
}

/** Chats of one project that are at work, and change the same files. */
export interface Overlap {
  root: string;
  /** As in `nameOf`. */
  chats: string[];
  /** As the project knows them. */
  files: string[];
}

/** While Claude is at work, there is something new all the time. */
const EVERY_MS = 5_000;
/** What a chat did longer ago than this is no longer in the way of another one. */
const RECENT_MS = 3 * 60 * 60_000;

interface Seen {
  changes: Change[];
  at: number;
  /** What the chat was like then. */
  mark: string;
}

export class Work {
  private readonly changes = new Changes();
  private readonly seen = new Map<string, Seen>();
  overlaps: Overlap[] = [];

  /** Looks at these chats, and forgets all others. */
  async look(rows: Row[], now = Date.now()): Promise<void> {
    for (const key of this.seen.keys()) if (!rows.some((r) => r.key === key)) this.seen.delete(key);
    for (const row of rows) await this.lookAt(row, now);
    const active = rows.filter((r) => r.entry.bucket === "working" || r.entry.bucket === "needs");
    this.overlaps = overlapsIn(active.map((r) => ({ root: r.root, chat: nameOf(r.entry.agent), changes: this.changesOf(r.key) })), now);
  }

  /** Unless nothing has happened in it since the last time. */
  async lookAt({ key, entry }: Row, now = Date.now()): Promise<void> {
    const was = this.seen.get(key);
    const mark = `${entry.bucket} ${entry.since} ${entry.agent.statusAt}`;
    if (was?.mark === mark && (entry.bucket !== "working" || now - was.at < EVERY_MS)) return;
    const changes = await this.changes.of(key, entry.agent).catch(() => was?.changes ?? []); // its container is gone, for example
    this.seen.set(key, { changes, at: now, mark });
  }

  /** `key` is that of the chat's row. Undefined if it has changed nothing, or Collie hasn't looked yet. */
  doneBy(key: string): Done | undefined {
    const changes = this.changesOf(key);
    const sum = (what: keyof Count) => changes.reduce((n, c) => n + (c.count?.[what] ?? 0), 0);
    return changes.length ? { added: sum("added"), removed: sum("removed"), files: changes.length } : undefined;
  }

  /** The file that it worked on last. */
  lastFile(key: string, root: string): string | undefined {
    const last = this.changesOf(key).reduce<Change | undefined>((a, b) => (a && a.last >= b.last ? a : b), undefined);
    return last && path.relative(root, last.file);
  }

  changesOf(key: string): Change[] {
    return this.seen.get(key)?.changes ?? [];
  }
}

export function overlapsIn(chats: { root: string; chat: string; changes: { file: string; last: string }[] }[], now: number): Overlap[] {
  const byFile = new Map<string, { root: string; file: string; chats: string[] }>();
  for (const { root, chat, changes } of chats) {
    for (const { file, last } of changes) {
      if (now - Date.parse(last) > RECENT_MS) continue;
      const known = byFile.get(`${root}\n${file}`) ?? { root, file, chats: [] };
      known.chats.push(chat);
      byFile.set(`${root}\n${file}`, known);
    }
  }
  const byChats = new Map<string, Overlap>();
  for (const { root, file, chats: some } of byFile.values()) {
    if (some.length < 2) continue;
    const key = [root, ...some].join("\n");
    const overlap = byChats.get(key) ?? { root, chats: some, files: [] };
    overlap.files.push(path.relative(root, file));
    byChats.set(key, overlap);
  }
  return [...byChats.values()];
}
