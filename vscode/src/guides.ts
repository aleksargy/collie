// The files that tell Claude how to work: skills, rules, checks and settings. Those of a project, those that the person has for
// all projects on this computer, and the skills that Claude Code gets from their account on claude.ai.

import * as fs from "node:fs/promises";
import * as path from "node:path";
import { repositoriesIn } from "./projects.ts";

export interface Guide {
  /** The same one has always the same, also when Claude Code moves its folder. */
  id: string;
  file: string;
  /** The skill that it belongs to. */
  skill?: string;
}

/** What was in it at one look. */
export interface Read extends Guide {
  /** Undefined if nobody could read it. */
  text: string | undefined;
  /** When it was saved last. */
  at: number;
}

/** They stand for a project's folder where something is for all projects: on this computer, and in the account. */
export const ALL = "~";
export const ACCOUNT = "claude.ai";

/** https://code.claude.com/docs/en/memory */
const RULES = ["CLAUDE.md", "CLAUDE.local.md", "AGENTS.md"];
/** What belongs to how Claude works, of all that is in a .claude folder. */
const FOLDERS = ["rules", "skills", "agents", "commands", "hooks", "scripts", "output-styles"];
const SETTINGS = "settings.json";
/** The rest of the settings changes with every click on a model or a theme, and can have secrets in it. */
const SETTINGS_THAT_COUNT = ["permissions", "hooks", "attribution", "includeCoAuthoredBy"];

/** Claude Code keeps the skills of the account among the person's own. */
const SYNCED = "skills/synced/";

const isNoise = (name: string) => /^\.(?!claude$)|~$|\.(bak|orig|tmp|swp|pyc)\b|^(node_modules|__pycache__)$/.test(name);
/** Whoever has more files or longer ones there keeps something else in them. */
const MOST_FILES = 500;
const MOST_BYTES = 300_000;

/** Every file in it, by its path in there. */
export async function filesIn(dir: string, before = "", depth = 0): Promise<string[]> {
  if (depth > 5 || before === SYNCED) return [];
  const names = await fs.readdir(dir).catch(() => []);
  const all = await Promise.all(names.sort().filter((n) => !isNoise(n)).map(async (name) => {
    const stat = await fs.stat(path.join(dir, name)).catch(() => undefined); // follows links, and one can lead nowhere
    if (stat?.isDirectory()) return filesIn(path.join(dir, name), `${before}${name}/`, depth + 1);
    return stat?.isFile() ? [before + name] : [];
  })); // prettier-ignore
  return all.flat();
}

/** `dir` is a .claude folder, and `before` how its ids begin. */
async function guidesInFolder(dir: string, before: string): Promise<Guide[]> {
  const top = (await fs.readdir(dir).catch(() => [])).filter((n) => (n.endsWith(".md") || n === SETTINGS) && !isNoise(n));
  const inside = await Promise.all(FOLDERS.map((f) => filesIn(path.join(dir, f), `${f}/`)));
  return [...top, ...inside.flat()].map((name) => {
    const skill = /^skills\/([^/]+)\/./.exec(name)?.[1];
    return { id: before + name, file: path.join(dir, name), ...(skill ? { skill } : {}) };
  }); // prettier-ignore
}

async function guidesAt(dir: string, before: string): Promise<Guide[]> {
  const rules = RULES.map((name): Guide => ({ id: before + name, file: path.join(dir, name) }));
  const isThere = await Promise.all(rules.map((g) => fs.stat(g.file).then((s) => s.isFile(), () => false)));
  return [...rules.filter((_, i) => isThere[i]), ...(await guidesInFolder(path.join(dir, ".claude"), `${before}.claude/`))];
}

/** Those of a project, and of the repositories right in it. Undefined if its folder isn't there. */
export async function guidesOf(root: string): Promise<Guide[] | undefined> {
  if (!(await fs.stat(root).then((s) => s.isDirectory(), () => false))) return undefined;
  const inside = (await ownRepositoriesIn(root)).filter((dir) => dir !== root);
  const all = await Promise.all([guidesAt(root, ""), ...inside.map((dir) => guidesAt(dir, `${path.basename(dir)}/`))]);
  return all.flat().slice(0, MOST_FILES);
}

/** The project's own repository, and those right in it. A worktree in it has the same files as its repository. */
export async function ownRepositoriesIn(root: string): Promise<string[]> {
  const all = repositoriesIn(root);
  const isOwn = await Promise.all(all.map((dir) => dir === root || fs.stat(path.join(dir, ".git")).then((s) => s.isDirectory(), () => false)));
  return all.filter((_, i) => isOwn[i]);
}

/** Those for all projects on this computer. `home` is the .claude folder of the person. */
export const guidesForAll = async (home: string): Promise<Guide[]> => (await guidesInFolder(home, "")).slice(0, MOST_FILES);

/**
 * The person's own skills on claude.ai. Claude Code downloads them when a chat starts, along with those of Anthropic:
 * https://code.claude.com/docs/en/skills. How it notes down whose they are isn't documented (looked up in 2.1.358).
 */
export async function guidesOfAccount(home: string): Promise<(Guide & { at?: number })[]> {
  const synced = path.join(home, "skills", "synced");
  const accounts = (await fs.readdir(synced).catch(() => [])).filter((n) => !isNoise(n));
  const all = await Promise.all(accounts.map(async (account) => {
    const dir = path.join(synced, account);
    const list = await fs.readFile(path.join(dir, "manifest.json"), "utf8").then((text) => JSON.parse(text) as { skills?: unknown }).catch(() => undefined);
    const skills = (Array.isArray(list?.skills) ? list.skills : []) as { name?: unknown; source?: unknown; updatedAt?: unknown }[];
    const own = skills.filter(({ name, source }) => typeof name === "string" && /^[\w-]+$/.test(name) && !String(source).startsWith("anthropic"));
    return Promise.all(own.map(async ({ name, updatedAt }) => {
      const skill = name as string;
      const at = Date.parse(String(updatedAt));
      return (await filesIn(path.join(dir, skill))).map((f) => ({ id: `${ACCOUNT}/${skill}/${f}`, file: path.join(dir, skill, f), skill, ...(at ? { at } : {}) }));
    }));
  })); // prettier-ignore
  // With two accounts, a skill can be there twice. The newer one counts.
  const newest = all.flat(2).sort((a, b) => (a.at ?? 0) - (b.at ?? 0));
  return [...new Map(newest.map((g) => [g.id, g])).values()];
}

/** What it says to Claude. Nobody can if it isn't a text, or is a very long one. */
export async function readGuide(guide: Guide & { at?: number }): Promise<Read> {
  const { id, file } = guide;
  const stat = await fs.stat(file).catch(() => undefined);
  const text = stat && stat.size <= MOST_BYTES ? await fs.readFile(file, "utf8").catch(() => undefined) : undefined;
  return { ...guide, at: guide.at ?? stat?.mtimeMs ?? 0, text: text === undefined || text.includes("\0") ? undefined : saidIn(id, text) };
}

/** The part of a file that counts. */
export function saidIn(id: string, text: string): string | undefined {
  if (path.posix.basename(id) === SETTINGS && !/(^|\/)skills\//.test(id)) return settingsIn(text);
  return id.startsWith(`${ACCOUNT}/`) && id.endsWith("/SKILL.md") ? inPlainHead(text) : text;
}

function settingsIn(text: string): string | undefined {
  try {
    const all = JSON.parse(text) as Record<string, unknown>;
    return `${JSON.stringify(Object.fromEntries(SETTINGS_THAT_COUNT.filter((k) => k in all).map((k) => [k, all[k]])), null, 2)}\n`;
  } catch {
    return undefined; // someone is writing it
  }
}

/** claude.ai writes the head of a skill in its own way, and leaves out what it doesn't know. The same skill should be the same here. */
function inPlainHead(text: string): string {
  const [head, inside] = /^---\n([^]*?)\n---\n/.exec(text) ?? [];
  if (head === undefined) return text;
  const lines = inside!.split("\n").map((l) => /^([\w-]+): (.*)$/.exec(l));
  if (lines.some((l) => !l || /^[|>]/.test(l[2]!))) return text;
  const kept = lines.filter((l) => l![1] === "name" || l![1] === "description").map((l) => `${l![1]}: ${unquoted(l![2]!)}`);
  return `---\n${kept.join("\n")}\n---\n${text.slice(head.length).trimEnd()}\n`;
}

function unquoted(value: string): string {
  if (!/^".*"$/.test(value)) return value;
  try {
    return String(JSON.parse(value));
  } catch {
    return value;
  }
}
