// Which notes are shared with which projects, and the copies Collie made for that.
//
// Collie keeps the text of a shared note itself. That is how it can tell that the original has changed,
// and how it puts notes back when a dev container was rebuilt and lost them.

import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import type { Container } from "./containers.ts";
import { copyFor, entryFor, notesDirOf, putNote, readHead, readNote, removeNote, withoutTime, type Note, type Reading } from "./notes.ts";
import { projectOf } from "./projects.ts";

/** A copy that Collie made. */
interface Copy {
  root: string;
  /** The container's id, which changes when it is rebuilt. Missing for this computer. */
  container?: string;
  dir: string;
  file: string;
  version: string;
  /** What Collie wrote there: the text, as a hash, and the line in the list. Collie up to 0.9.2 didn't keep that. */
  wrote?: { text: string; line: string };
  /** To be removed, once its container runs again. */
  leaving?: true;
}

export interface Share {
  id: string;
  /** The project the note is from. */
  root: string;
  /** That project's name, as the copies give it. */
  from: string;
  dir: string;
  file: string;
  /** For a note from a dev container: the containers that have had it. */
  homes?: string[];
  text: string;
  title: string;
  description: string;
  day: string;
  /** Makes the name of its copies another one than that of the copies of another note. */
  mark?: string;
  /** The projects it is shared with. */
  to: string[];
  copies: Copy[];
}

type Allowed = (from: string, to: string) => boolean;

const LOCK_STALE_MS = 60_000;

export function shareId(n: Pick<Note, "root" | "container" | "dir" | "file">): string {
  return hash(JSON.stringify([n.root, Boolean(n.container), n.dir, n.file]));
}

export class Notebook {
  private readonly folder: string;
  private readonly onKept: (share: Share, root: string) => void;
  /** What this window does with the notebook, one after the other. */
  private turn = Promise.resolve();

  /** `onKept` hears of copies that stay as notes of their project, because someone had changed them there. */
  constructor(folder: string, onKept: Notebook["onKept"] = () => {}) {
    this.folder = folder;
    this.onKept = onKept;
    fs.mkdirSync(folder, { recursive: true });
  }

  all(): Share[] {
    return fs
      .readdirSync(this.folder)
      .filter((f) => f.endsWith(".json"))
      .flatMap((f) => this.get(f.slice(0, -5)) ?? []);
  }

  /** Shares a note as it is now with these projects too. Those that have it already get it as it is now. */
  async share(note: Note, more: string[], day: string, containers: Container[], allowed?: Allowed): Promise<void> {
    await this.locked(async () => {
      const id = shareId(note);
      const was = this.get(id);
      const others = this.all().filter((s) => s.id !== id);
      const { root, dir, file, text, title, description } = note;
      const to = [...new Set([...(was?.to ?? []), ...more])];
      const copies = (was?.copies ?? []).map(({ leaving, ...c }): Copy => (leaving && !to.includes(c.root) ? { ...c, leaving } : c));
      const homes = note.container && { homes: [note.container.id] };
      const name = path.basename(root);
      const isTaken = others.some((s) => s.root !== root && s.from === name);
      const from = was?.from ?? (isTaken ? `${path.basename(path.dirname(root))}/${name}` : name);
      const share: Share = { id, root, from, dir, file, ...homes, text, title, description, day, to, copies };
      // The name of a copy only has plain letters, so those of "größe" and "grüße" would be the same.
      const isDouble = !was && others.some((s) => copyFor(s).file === copyFor(share).file);
      const mark = isDouble ? id.slice(0, 4) : was?.mark;
      await this.settle({ ...share, ...(mark ? { mark } : {}) }, containers, allowed);
    });
  }

  /** Takes a note back from these projects. */
  async unshare(id: string, roots: string[], containers: Container[]): Promise<void> {
    await this.locked(async () => {
      const share = this.get(id);
      if (!share) return;
      share.to = share.to.filter((r) => !roots.includes(r));
      for (const c of share.copies) if (roots.includes(c.root)) c.leaving = true;
      await this.settle(share, containers);
    });
  }

  /** Takes back every note, and forgets what was shared. Copies in containers that aren't running stay there. */
  async clear(containers: Container[]): Promise<void> {
    for (const s of this.all()) await this.unshare(s.id, [...s.to, ...s.copies.map((c) => c.root)], containers);
    for (const s of this.all()) fs.rmSync(path.join(this.folder, `${s.id}.json`), { force: true });
  }

  /** Does what had to wait for a container, and puts notes back into a rebuilt one. */
  async catchUp(containers: Container[], allowed: Allowed): Promise<void> {
    const behind = () => this.all().filter((s) => hasWork(s, containers, allowed));
    if (!behind().length) return;
    await this.locked(async () => {
      for (const share of behind()) await this.settle(share, containers, allowed);
    });
  }

  /**
   * When someone deletes a copy, or Claude does, the note isn't shared with that project any more. Without
   * this, Collie would put it back. `before` is what was shared before the reading: a copy made since then
   * isn't in the reading, but not because it was deleted.
   */
  async noticeDeleted(before: Share[], readings: Reading[], containers: Container[]): Promise<void> {
    const isGone = (c: Copy) => {
      const reading = readings.find((r) => r.container?.id === c.container);
      return Boolean(reading?.dirs.length) && !reading!.files.has(`${c.dir}/${c.file}`);
    };
    const lost = before.filter((s) => s.copies.some(isGone));
    if (!lost.length) return;
    await this.locked(async () => {
      for (const { id, copies } of lost) {
        const share = this.get(id);
        if (!share) continue;
        const roots = copies.filter(isGone).map((c) => c.root);
        share.to = share.to.filter((r) => !roots.includes(r));
        // This also takes the line out of the list, which is easy to forget by hand.
        for (const c of share.copies) if (roots.includes(c.root)) c.leaving = true;
        await this.settle(share, containers, () => false);
      }
    });
  }

  /** Makes the files match the share, in every container that is running. */
  private async settle(share: Share, containers: Container[], allowed: Allowed = () => true): Promise<void> {
    const byId = (id: string | undefined) => containers.find((c) => c.id === id);
    try {
      for (const c of share.copies.filter((x) => isDue(x, containers))) {
        await this.keepChanged(share, c, byId(c.container));
        await removeNote(byId(c.container), c.dir, c.file, c.wrote?.line);
        share.copies = share.copies.filter((x) => x !== c);
      }
      const { file, text, line } = copyFor(share);
      for (const c of missing(share, containers, allowed)) {
        const before = share.copies.find((x) => isSamePlace(x, c));
        if (before) await this.keepChanged(share, before, byId(c.container));
        await putNote(byId(c.container), c.dir, file, text, "replace", line, before?.wrote?.line);
        share.copies = [...share.copies.filter((x) => x !== before), c];
      }
      for (const c of lostHomes(share, containers)) {
        await putNote(c, share.dir, share.file, share.text, "new", entryFor(share.title, share.file, share.description));
        share.homes!.push(c.id);
      }
    } finally {
      this.write(share);
    }
  }

  /** What Claude or the person has written into a copy stays, as a note of that project's own. */
  private async keepChanged(share: Share, { root, dir, file, wrote }: Copy, container: Container | undefined): Promise<void> {
    const text = await readNote(container, dir, file);
    const now = hash(withoutTime(text));
    if (!text || now === wrote?.text) return;
    const own = `${file.replace(/^from-|\.md$/g, "")}-${now.slice(0, 4)}.md`;
    await putNote(container, dir, own, text, "replace", entryFor(`${share.title} (changed here)`, own, readHead(text).description), wrote?.line);
    this.onKept(share, root);
  }

  private get(id: string): Share | undefined {
    try {
      const share = JSON.parse(fs.readFileSync(path.join(this.folder, `${id}.json`), "utf8")) as Share;
      const last = writtenFor(share);
      for (const c of share.copies) if (c.version === last.version) c.wrote ??= last.wrote;
      return share;
    } catch {
      return undefined;
    }
  }

  private write(share: Share): void {
    const file = path.join(this.folder, `${share.id}.json`);
    if (!share.to.length && !share.copies.length) {
      fs.rmSync(file, { force: true });
      return;
    }
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(share, null, 2), { mode: 0o600 });
    fs.renameSync(tmp, file);
  }

  /** In the order in which the person clicked. */
  private locked(work: () => Promise<void>): Promise<void> {
    const mine = this.turn.then(() => this.lockedForAll(work));
    this.turn = mine.catch(() => {});
    return mine;
  }

  /** Every VS Code window has a Collie, and they all work on the same files. */
  private async lockedForAll(work: () => Promise<void>): Promise<void> {
    const lock = path.join(this.folder, "lock");
    for (let tries = 0; ; tries++) {
      try {
        fs.closeSync(fs.openSync(lock, "wx"));
        break;
      } catch {
        const age = Date.now() - (fs.statSync(lock, { throwIfNoEntry: false })?.mtimeMs ?? Date.now());
        if (age > LOCK_STALE_MS) fs.rmSync(lock, { force: true }); // that window crashed
        else if (tries > 100) throw new Error("another VS Code window is still busy with the notebook");
        else await new Promise((done) => setTimeout(done, 100));
      }
    }
    try {
      await work();
    } finally {
      fs.rmSync(lock, { force: true });
    }
  }
}

function hash(text: string): string {
  return createHash("sha256").update(text).digest("hex").slice(0, 16);
}

/** What a copy of the note as it is now is made of. */
function writtenFor(share: Share): Pick<Copy, "file" | "version" | "wrote"> {
  const { file, text, line } = copyFor(share);
  return { file, version: hash(text + line), wrote: { text: hash(withoutTime(text)), line } };
}

function isSamePlace(a: Copy, b: Copy): boolean {
  return a.container === b.container && a.dir === b.dir && a.file === b.file;
}

function hasWork(share: Share, containers: Container[], allowed: Allowed): boolean {
  return (
    share.copies.some((c) => isDue(c, containers)) ||
    missing(share, containers, allowed).length > 0 ||
    lostHomes(share, containers).length > 0
  );
}

/** Can this copy be removed now? */
function isDue(c: Copy, containers: Container[]): boolean {
  return Boolean(c.leaving) && (c.container === undefined || containers.some((x) => x.id === c.container));
}

/** Copies that aren't there yet or are out of date, as far as their container is running. */
function missing(share: Share, containers: Container[], allowed: Allowed): Copy[] {
  const written = writtenFor(share);
  return share.to
    .filter((root) => allowed(share.root, root))
    .flatMap((root): Copy[] => [
      { root, dir: notesDirOf(root), ...written },
      ...containersOf(root, containers).map((c) => ({ root, container: c.id, dir: notesDirOf(root, c), ...written })),
    ])
    .filter((c) => !share.copies.some((x) => isSamePlace(x, c) && x.version === c.version));
}

/** Containers of the note's own project that never had it, because they were rebuilt. */
function lostHomes(share: Share, containers: Container[]): Container[] {
  return share.homes && share.to.length ? containersOf(share.root, containers).filter((c) => !share.homes!.includes(c.id)) : [];
}

function containersOf(root: string, containers: Container[]): Container[] {
  return containers.filter((c) => projectOf(c.folder).root === root);
}
