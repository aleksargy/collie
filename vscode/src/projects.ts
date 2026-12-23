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

const cache = new Map<string, Project>();

export function projectOf(cwd: string): Project {
  let p = cache.get(cwd);
  if (!p) cache.set(cwd, (p = find(cwd)));
  return p;
}

function find(cwd: string): Project {
  // Claude Code keeps its own worktrees here: https://code.claude.com/docs/en/worktrees
  const own = /^(.+?)[\\/]\.claude[\\/]worktrees[\\/]([^\\/]+)/.exec(cwd);
  if (own) return { root: own[1]!, name: path.basename(own[1]!), worktree: own[2]! };

  for (let dir = cwd; ; dir = path.dirname(dir)) {
    const git = path.join(dir, ".git");
    const stat = fs.statSync(git, { throwIfNoEntry: false });
    if (stat?.isDirectory()) return { root: dir, name: path.basename(dir) };
    if (stat?.isFile()) {
      // A worktree's .git is a file that points into the main checkout.
      const main = /^gitdir: (.+?)[\\/]\.git[\\/]worktrees[\\/][^\\/\n]+/m.exec(readStart(git));
      if (main) return { root: main[1]!, name: path.basename(main[1]!), worktree: path.basename(dir) };
      return { root: dir, name: path.basename(dir) };
    }
    if (path.dirname(dir) === dir) return { root: cwd, name: path.basename(cwd) || cwd };
  }
}

/** The branch a project is on, or the start of the commit when it is on none. Empty without git. */
export function branchOf(root: string): string {
  try {
    const head = fs.readFileSync(path.join(gitDirOf(root), "HEAD"), "utf8").trim();
    return /^ref: refs\/heads\/(.+)$/.exec(head)?.[1] ?? head.slice(0, 7);
  } catch {
    return "";
  }
}

/** A submodule has a file there, which says where the folder is. */
function gitDirOf(root: string): string {
  const git = path.join(root, ".git");
  if (fs.statSync(git).isDirectory()) return git;
  return path.resolve(root, /^gitdir: (.+)$/m.exec(fs.readFileSync(git, "utf8"))?.[1] ?? ".git");
}

/** The project's own repository, and those of the folders right in it. That is as far as VS Code looks when it opens a folder. */
export function repositoriesIn(root: string): string[] {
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
  return path.join(configDir, "projects", a.cwd.replace(/[^a-zA-Z0-9]/g, "-"), `${a.sessionId}.jsonl`);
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
