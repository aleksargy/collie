// Which project an agent belongs to, given the folder it runs in.

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { Agent } from "./agents.ts";
import { firstPromptIn, readStart } from "./transcripts.ts";

export interface Project {
  root: string;
  name: string;
  worktree?: string;
}

/** The folders on the list, also by the address that Claude Code has for them: there can be a link on the way. */
let listed = new Map<string, string>();
/** What to call those that would have the same name. */
let longNames = new Map<string, string>();
const cache = new Map<string, Project>();
const keepers = new Map<string, Project>();

/** A folder on the list is a project of its own, whatever is around it. */
export function useList(roots: string[]): void {
  listed = new Map([...roots.map((r) => [realPath(r), r] as const), ...roots.map((r) => [r, r] as const)]);
  longNames = new Map(roots.flatMap((r) => (roots.some((o) => o !== r && path.basename(o) === path.basename(r)) ? [[r, longName(r, roots)] as const] : [])));
  cache.clear();
  keepers.clear();
}

/** With as many of the folders around it as it takes to tell it from the others, for example "old/shop". */
function longName(root: string, roots: string[]): string {
  const end = (r: string, length: number) => r.split(path.sep).filter(Boolean).slice(-length).join("/");
  let length = 2;
  while (length < root.length && roots.some((o) => o !== root && end(o, length) === end(root, length))) length++;
  return end(root, length);
}

export function projectOf(cwd: string): Project {
  let p = cache.get(cwd);
  if (!p) cache.set(cwd, (p = find(cwd)));
  return p;
}

function find(cwd: string): Project {
  const place = realPath(cwd);
  // Claude Code keeps its own worktrees here: https://code.claude.com/docs/en/worktrees
  const own = /^(.+?)[\\/]\.claude[\\/]worktrees[\\/]([^\\/]+)/.exec(place);
  if (own && !listed.has(place)) return projectAt(own[1]!, own[2]!);
  for (const dir of upFrom(place)) {
    const found = listed.has(dir) ? projectAt(dir) : repositoryAt(dir);
    if (found) return found;
  }
  return projectAt(place);
}

function projectAt(dir: string, worktree?: string): Project {
  const root = listed.get(dir) ?? dir;
  return { root, name: longNames.get(root) ?? (path.basename(root) || root), ...(worktree === undefined ? {} : { worktree }) };
}

/** The project of the repository that starts in this folder. */
function repositoryAt(dir: string): Project | undefined {
  const git = path.join(dir, ".git");
  let stat: fs.Stats | undefined;
  try {
    stat = fs.statSync(git, { throwIfNoEntry: false });
  } catch {
    // Collie may not look in there, for example.
  }
  if (stat?.isDirectory()) return projectAt(dir);
  if (!stat?.isFile()) return undefined;
  // A worktree's .git is a file that points into the main checkout.
  const main = /^gitdir: (.+?)[\\/]\.git[\\/]worktrees[\\/][^\\/\n]+/m.exec(readStart(git));
  return main ? projectAt(realPath(main[1]!), path.basename(dir)) : projectAt(dir);
}

/** The folder itself, the one around it, and so on. */
function* upFrom(dir: string): Generator<string> {
  for (; ; dir = path.dirname(dir)) {
    yield dir;
    if (path.dirname(dir) === dir) return;
  }
}

/** The project that has the notes of this one. Claude Code only goes by git there, and not by Collie's list. */
export function keeperOfNotes(root: string): Project {
  const known = keepers.get(root);
  const keeper = known ?? [...upFrom(realPath(root))].map(repositoryAt).find(Boolean) ?? projectOf(root);
  keepers.set(root, keeper);
  return keeper;
}

/** The project on the list whose folder Claude Code calls this. */
export function listedAs(dirName: string): string | undefined {
  return [...listed].find(([address]) => dirNameOf(address) === dirName)?.[1];
}

/**
 * A folder's address the way Claude Code writes it: without links, and on a Mac with upper and lower case as on the disk
 * and with each umlaut as one letter. The Finder writes them as two.
 */
export function realPath(folder: string): string {
  try {
    return inOneLetter(fs.realpathSync.native(folder));
  } catch {
    return inOneLetter(folder); // it isn't there
  }
}

/** On Linux, the two ways to write an umlaut are two different folders. */
function inOneLetter(folder: string): string {
  return process.platform === "darwin" ? folder.normalize("NFC") : folder;
}

/** What Claude Code calls a folder under ~/.claude/projects. */
export function dirNameOf(folder: string): string {
  return inOneLetter(folder).replace(/[^a-zA-Z0-9]/g, "-");
}

/** The project's own repository, and those of the folders right in it. That is as far as VS Code looks when it opens a folder. */
export function repositoriesIn(root: string): string[] {
  if (!fs.existsSync(root)) return [];
  const inside = fs.readdirSync(root, { withFileTypes: true }).filter((f) => f.isDirectory() && f.name !== "node_modules");
  return [root, ...inside.map((f) => path.join(root, f.name))].filter((dir) => fs.existsSync(path.join(dir, ".git")));
}

export function isInside(child: string, parent: string): boolean {
  const rel = path.relative(parent, child);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

const titles = new Map<string, string>();
/** What every chat is called that a project on claude.ai starts on this computer. */
const FROM_A_PROJECT = "Local session (from a project)";

/**
 * The agent's name. Claude Code calls a new chat something like `my-app-3f` until it has a title, and
 * three of those side by side are no help. Until then, use the first thing the person asked.
 */
export function titleOf(a: Agent, transcript = transcriptOf(a)): string {
  const name = a.name ?? path.basename(ownFolder(a));
  if (a.name && a.name !== FROM_A_PROJECT && !isPlaceholder(a.name, ownFolder(a))) return a.name;
  if (!a.sessionId) return name;
  let title = titles.get(a.sessionId);
  if (title === undefined) {
    title = firstPromptIn(transcript);
    if (title) titles.set(a.sessionId, title);
  }
  return title || name;
}

/** The agent's folder by the name it has where the agent runs. In a container that is another one. */
export function ownFolder({ cwd, container: c }: Agent): string {
  return c ? path.posix.join(c.mount, path.relative(c.folder, cwd)) : cwd;
}

export function transcriptOf(a: Agent, configDir = defaultConfigDir()): string {
  return path.join(configDir, "projects", dirNameOf(a.cwd), `${a.sessionId}.jsonl`);
}

/** Whether a tab with this label shows the chat with this title. Long labels end in "…". */
export function isLabelOf(label: string, title: string): boolean {
  const [l, t] = [label, title].map((s) => s.replace(/\s+/g, " ").trim()) as [string, string];
  return l.endsWith("…") && l.length > 1 ? t.startsWith(l.slice(0, -1)) : l === t;
}

export function isPlaceholder(name: string, cwd: string): boolean {
  const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  return plain(name).replace(/-[a-z0-9]{2}$/, "") === plain(path.basename(cwd));
}

export function defaultConfigDir(): string {
  return process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude");
}
