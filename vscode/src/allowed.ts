// What Claude Code may do in a project without asking. Its own answer "don't ask again" goes into the same file.

import { execFile } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";

/** The person's own settings for a project, which git leaves out. */
const OWN = path.join(".claude", "settings.local.json");
const FILES = [OWN, path.join(".claude", "settings.json")];

interface Settings {
  permissions?: { allow?: unknown };
}

function read(file: string): Settings {
  const text = fs.existsSync(file) ? fs.readFileSync(file, "utf8").trim() : "";
  const settings = JSON.parse(text || "{}") as unknown;
  if (typeof settings !== "object" || settings === null || Array.isArray(settings)) throw new Error("it isn't a list of settings");
  return settings;
}

const rulesOf = ({ permissions }: Settings) => (Array.isArray(permissions?.allow) ? (permissions.allow as unknown[]) : []);

/** Whether the project's settings have all of these rules. */
export function isAllowed(root: string, rules: string[]): boolean {
  const all = FILES.flatMap((name) => {
    try {
      return rulesOf(read(path.join(root, name)));
    } catch {
      return []; // Claude Code can't read it either
    }
  });
  return rules.every((r) => all.includes(r));
}

/** Leaves everything else in the file as it is. */
export async function allow(root: string, rules: string[]): Promise<void> {
  const file = path.join(root, OWN);
  const isNew = !fs.existsSync(file);
  let settings: Settings;
  try {
    settings = read(file);
  } catch (e) {
    throw new Error(`Collie can't read ${file}: ${(e as Error).message}`);
  }
  const own = rulesOf(settings);
  const next = { ...settings, permissions: { ...settings.permissions, allow: [...own, ...rules.filter((r) => !own.includes(r))] } };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(`${file}.tmp`, `${JSON.stringify(next, null, 2)}\n`);
  fs.renameSync(`${file}.tmp`, file);
  if (isNew) await hideFromGit(root);
}

/** Claude Code does so when it makes this file itself. Only this copy of the repository knows of it. */
async function hideFromGit(root: string): Promise<void> {
  const git = (...args: string[]) => new Promise<string | undefined>((done) => execFile("git", ["-C", root, ...args], (e, out) => done(e ? undefined : out.trim())));
  if ((await git("check-ignore", "-q", OWN)) !== undefined) return;
  const exclude = await git("rev-parse", "--git-path", "info/exclude");
  if (!exclude) return; // it isn't in git
  const list = path.resolve(root, exclude);
  fs.mkdirSync(path.dirname(list), { recursive: true });
  const before = fs.existsSync(list) ? fs.readFileSync(list, "utf8") : "";
  fs.writeFileSync(list, `${before}${before && !before.endsWith("\n") ? "\n" : ""}**/.claude/settings.local.json\n`);
}
