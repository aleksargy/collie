// What there is to say about the folder of a project: which branch it is on, where its notes are, or that it is gone. Read in the background,
// because a disk can take its time, and with Collie every other extension in the window would wait for it.

import * as fs from "node:fs/promises";
import * as path from "node:path";
import { readNotesSetting, type NotesSetting } from "./notesFolder.ts";

export interface Folder {
  isGone: boolean;
  /** Or the start of the commit when it is on none. Empty without git. */
  branch: string;
  /** If it has a folder of its own for its notes. */
  notes?: NotesSetting;
}

export class ProjectFolders {
  /** As they were the last time. */
  private readonly last = new Map<string, Folder>();
  /** Those that haven't answered yet. */
  private readonly asked = new Set<string>();

  of(root: string): Folder {
    return this.last.get(root) ?? { isGone: false, branch: "" };
  }

  /** Looks again. A folder that hasn't answered since the last time isn't asked twice. */
  async look(roots: string[]): Promise<void> {
    await Promise.all(roots.filter((r) => !this.asked.has(r)).map((r) => this.lookAt(r)));
  }

  private async lookAt(root: string): Promise<void> {
    this.asked.add(root);
    const isGone = await fs.stat(root).then((s) => !s.isDirectory(), () => true);
    const [branch, notes] = await Promise.all([branchOf(root), readNotesSetting(root)]);
    this.last.set(root, { isGone, branch, ...(notes ? { notes } : {}) });
    this.asked.delete(root);
  }
}

/** Of a repository. Empty if it isn't one. */
export async function branchOf(root: string): Promise<string> {
  try {
    const head = (await fs.readFile(path.join(await gitDirOf(root), "HEAD"), "utf8")).trim();
    return /^ref: refs\/heads\/(.+)$/.exec(head)?.[1] ?? head.slice(0, 7);
  } catch {
    return "";
  }
}

/** A submodule has a file there, which says where the folder is. */
async function gitDirOf(root: string): Promise<string> {
  const git = path.join(root, ".git");
  if ((await fs.stat(git)).isDirectory()) return git;
  return path.resolve(root, /^gitdir: (.+)$/m.exec(await fs.readFile(git, "utf8"))?.[1] ?? ".git");
}
