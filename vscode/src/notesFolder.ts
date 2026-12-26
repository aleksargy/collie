// Where a project keeps its notes, if its settings name a folder for them:
// https://code.claude.com/docs/en/memory.md#storage-location
//
// A project that works in a dev container names a folder in there. Most often that is one in the project itself, and then
// this computer has it too, also while the container isn't running.

import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import type { Container } from "./containers.ts";
import { isInside } from "./projects.ts";

/** What the files of a project say about it. */
export interface NotesSetting {
  /** The folder for the notes, as the settings have it. */
  named: string;
  /** Where the project's dev container has the project, as far as that can be seen without the container. Empty if it has none. */
  mounts: string[];
}

export interface NotesFolder {
  root: string;
  /** On this computer, or in the container if only that has it. In there it can start with "~/". */
  folder: string;
  isInContainer: boolean;
}

/** The later ones only count where the first says nothing. */
const SETTINGS = [".claude/settings.local.json", ".claude/settings.json"];
const DEVCONTAINER = [".devcontainer/devcontainer.json", ".devcontainer.json"];

export async function readNotesSetting(root: string): Promise<NotesSetting | undefined> {
  const [settings, devcontainers] = await Promise.all([SETTINGS, DEVCONTAINER].map((files) => Promise.all(files.map((f) => fs.readFile(path.join(root, f), "utf8").catch(() => undefined)))));
  const named = settings!.map(namedIn).find(Boolean);
  const devcontainer = devcontainers!.find((text) => text !== undefined);
  return named === undefined ? undefined : { named, mounts: devcontainer === undefined ? [] : mountsIn(devcontainer, path.basename(root)) };
}

function namedIn(settings: string | undefined): string | undefined {
  try {
    const { autoMemoryDirectory: folder } = JSON.parse(settings ?? "{}") as { autoMemoryDirectory?: unknown };
    // Claude Code ignores all others.
    return typeof folder === "string" && /^~?\/./.test(folder) ? folder.replace(/\/+$/, "") : undefined;
  } catch {
    return undefined; // someone is just writing in it, for example
  }
}

function mountsIn(devcontainer: string, name: string): string[] {
  const text = devcontainer.replace(/^\s*\/\/.*$/gm, "");
  const valueOf = (key: string) => new RegExp(`"${key}"\\s*:\\s*"([^"]*)"`).exec(text)?.[1]?.replaceAll("${localWorkspaceFolderBasename}", name);
  const target = /(?:^|,)\s*(?:target|destination|dst)=([^,]+)/.exec(valueOf("workspaceMount") ?? "")?.[1];
  // The last one is where it is if nothing else is said.
  return [target, valueOf("workspaceFolder"), `/workspaces/${name}`].filter((p): p is string => p !== undefined && /^\/./.test(p));
}

/** `container` is the project's own, if it is running. */
export function notesFolderOf(root: string, { named, mounts }: NotesSetting, container?: Container): NotesFolder {
  const places = [...(container ? [{ here: container.folder, there: container.mount }] : []), ...mounts.map((there) => ({ here: root, there }))];
  const place = places.find(({ there }) => isInside(named, there));
  if (place) return { root, folder: path.join(place.here, path.relative(place.there, named)), isInContainer: false };
  if (places.length) return { root, folder: named, isInContainer: true };
  return { root, folder: named.replace(/^~(?=\/)/, os.homedir()), isInContainer: false };
}
