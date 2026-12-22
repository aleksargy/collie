// Which project an agent belongs to, given the folder it runs in.

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { Agent } from "./agents.ts";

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
      const main = /^gitdir: (.+?)[\\/]\.git[\\/]worktrees[\\/][^\\/\n]+/m.exec(read(git));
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

export function isInside(child: string, parent: string): boolean {
  const rel = path.relative(parent, child);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

/** The deepest folder that holds all of these. */
export function commonParent(dirs: string[]): string {
  let parent = path.dirname(dirs[0]!);
  while (!dirs.every((d) => isInside(d, parent)) && path.dirname(parent) !== parent) {
    parent = path.dirname(parent);
  }
  return parent;
}

const titles = new Map<string, string>();

/**
 * The agent's name. Claude Code calls a new chat something like `my-app-3f` until it has a title, and
 * three of those side by side are no help. Until then, use the first thing the person asked.
 */
export function titleOf(a: Agent, configDir = defaultConfigDir()): string {
  const name = a.name ?? path.basename(a.cwd);
  if (a.name && !isPlaceholder(a.name, a.cwd)) return a.name;
  if (!a.sessionId) return name;
  let title = titles.get(a.sessionId);
  if (title === undefined) {
    title = firstPrompt(a, configDir);
    if (title) titles.set(a.sessionId, title);
  }
  return title || name;
}

/** Whether a tab with this label shows the chat with this title. Long labels end in "…". */
export function isLabelOf(label: string, title: string): boolean {
  const [l, t] = [label, title].map((s) => s.replace(/\s+/g, " ").trim()) as [string, string];
  return l.endsWith("…") && l.length > 1 ? t.startsWith(l.slice(0, -1)) : l === t;
}

function isPlaceholder(name: string, cwd: string): boolean {
  const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  return plain(name).replace(/-[a-z0-9]{2}$/, "") === plain(path.basename(cwd));
}

export function defaultConfigDir(): string {
  return process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude");
}

/** Claude Code documents where transcripts are, but not what is in them. If this stops working, the name is used. */
function firstPrompt(a: Agent, configDir: string): string {
  const file = path.join(configDir, "projects", a.cwd.replace(/[^a-zA-Z0-9]/g, "-"), `${a.sessionId}.jsonl`);
  for (const line of read(file, 512 * 1024).split("\n")) {
    if (!line.includes('"user"')) continue;
    try {
      const entry = JSON.parse(line);
      if (entry.type !== "user" || entry.isMeta || entry.isSidechain) continue;
      const content = entry.message?.content;
      const texts: string[] =
        typeof content === "string"
          ? [content]
          : (content ?? []).filter((b: { type: string }) => b.type === "text").map((b: { text: string }) => b.text);
      // Editors put context in tags before the person's own words.
      const own = texts.map((t) => t.trim()).find((t) => t && !t.startsWith("<"));
      if (own) return shorten(own.split("\n")[0]!);
    } catch {
      // A line cut off by the size limit, or a format this version doesn't know.
    }
  }
  return "";
}

function shorten(s: string): string {
  return s.length > 60 ? `${s.slice(0, 57).trimEnd()}…` : s;
}

function read(file: string, limit = 4096): string {
  let fd: number | undefined;
  try {
    fd = fs.openSync(file, "r");
    const buf = Buffer.alloc(limit);
    return buf.toString("utf8", 0, fs.readSync(fd, buf, 0, limit, 0));
  } catch {
    return "";
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}
