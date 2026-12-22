// Which notes are shared with which projects, and the copies Collie made for that.
//
// Collie keeps the text of a shared note itself. That is how it can tell that the original has changed,
// and how it puts notes back when a dev container was rebuilt and lost them.

import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import type { Container } from "./containers.ts";
import { copyFor, notesDirOf, putNote, removeNote, type Note, type Reading } from "./notes.ts";
import { projectOf } from "./projects.ts";

/** A copy that Collie made. */
interface Copy {
  root: string;
  /** The container's id, which changes when it is rebuilt. Missing for this computer. */
  container?: string;
  dir: string;
  file: string;
  version: string;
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

  constructor(folder: string) {
    this.folder = folder;
    fs.mkdirSync(folder, { recursive: true });
  }

  all(): Share[] {
    return fs
      .readdirSync(this.folder)
      .filter((f) => f.endsWith(".json"))
      .flatMap((f) => this.get(f.slice(0, -5)) ?? []);
  }

  /** Shares a note as it is now with exactly these projects. */
  async share(note: Note, to: string[], day: string, containers: Container[]): Promise<void> {
    await this.locked(async () => {
      const id = shareId(note);
      const was = this.get(id);
      const { root, dir, file, text, title, description } = note;
      const copies = (was?.copies ?? []).map(({ leaving: _, ...c }): Copy => (to.includes(c.root) ? c : { ...c, leaving: true }));
      const homes = note.container && { homes: [note.container.id] };
      const { name } = projectOf(root);
      const isTaken = this.all().some((s) => s.root !== root && s.from === name);
      const from = was?.from ?? (isTaken ? `${path.basename(path.dirname(root))}/${name}` : name);
      const share: Share = { id, root, from, dir, file, ...homes, text, title, description, day, to, copies };
      await this.settle(share, containers);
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
        await removeNote(byId(c.container), c.dir, c.file);
        share.copies = share.copies.filter((x) => x !== c);
      }
      const { file, text, line } = copyFor(share);
      for (const c of missing(share, containers, allowed)) {
        await putNote(byId(c.container), c.dir, file, text, "replace", line);
        share.copies = [...share.copies.filter((x) => !isSamePlace(x, c)), c];
      }
      for (const c of lostHomes(share, containers)) {
        await putNote(c, share.dir, share.file, share.text, "new", `- [${share.title}](${share.file}) — ${share.description}`);
        share.homes!.push(c.id);
      }
    } finally {
      this.write(share);
    }
  }

  private get(id: string): Share | undefined {
    try {
      return JSON.parse(fs.readFileSync(path.join(this.folder, `${id}.json`), "utf8")) as Share;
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

  /** Every VS Code window has a Collie, and they all work on the same files. */
  private async locked(work: () => Promise<void>): Promise<void> {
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
  const { file, text, line } = copyFor(share);
  const version = hash(text + line);
  return share.to
    .filter((root) => allowed(share.root, root))
    .flatMap((root): Copy[] => [
      { root, dir: notesDirOf(root), file, version },
      ...containersOf(root, containers).map((c) => ({ root, container: c.id, dir: notesDirOf(root, c), file, version })),
    ])
    .filter((c) => !share.copies.some((x) => isSamePlace(x, c) && x.version === version));
}

/** Containers of the note's own project that never had it, because they were rebuilt. */
function lostHomes(share: Share, containers: Container[]): Container[] {
  return share.homes && share.to.length ? containersOf(share.root, containers).filter((c) => !share.homes!.includes(c.id)) : [];
}

function containersOf(root: string, containers: Container[]): Container[] {
  return containers.filter((c) => projectOf(c.folder).root === root);
}
