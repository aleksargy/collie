// The old pull requests that skills are tried on, in a folder of the person's: https://github.com/aleksargy/collie/blob/main/vscode/README.md#the-exam

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

/** How much a mistake matters. Something `big` has to be fixed before the change is merged. */
export type Weight = "big" | "small" | "nit" | "question";
export const WEIGHTS: Weight[] = ["big", "small", "nit", "question"];

/** A mistake that people know of. */
export interface Known {
  /** In the case's list. */
  n: string;
  weight: Weight;
  what: string;
  where: string;
}

/** An old pull request. */
export interface Case {
  /** For example "shop-118". */
  name: string;
  known: Known[];
  /** What else the list says about them, for whoever compares. */
  hints: string;
}

const CODE = "head.tar.gz";
const CHANGE = "change.patch";
/** Its description, and what the checks said. */
const PAPERS = ["pr-body.md", "ci.md"];
const SUMS = "SHA256SUMS";

export const isExamSet = (folder: string) => casesIn(folder).length > 0;

/** Those that are complete, and have something to find. */
export function casesIn(folder: string): Case[] {
  const all = path.join(folder, "cases");
  if (!fs.existsSync(all)) return [];
  return fs.readdirSync(all).sort((a, b) => a.localeCompare(b, "en", { numeric: true })).flatMap((name) => {
    const list = path.join(folder, "answers", `${name}.md`);
    if (![CODE, CHANGE].every((f) => fs.existsSync(path.join(all, name, f))) || !fs.existsSync(list)) return [];
    const { known, hints } = knownIn(fs.readFileSync(list, "utf8"));
    return known.length ? [{ name, known, hints }] : [];
  });
}

const HINTS_LENGTH = 4000;

/** They are in the first table that has a column "What is wrong". */
export function knownIn(markdown: string): { known: Known[]; hints: string } {
  const lines = markdown.split(/\r?\n/);
  const isRow = (line: string | undefined) => /^\s*\|/.test(line ?? "");
  const top = lines.findIndex((line) => isRow(line) && cellsOf(line).some((c) => /^what is wrong$/i.test(c)));
  if (top < 0) return { known: [], hints: "" };
  const titles = cellsOf(lines[top]!).map((t) => t.toLowerCase());
  const [n, weight, what, where] = ["#", "weight", "what is wrong", "where"].map((t) => titles.indexOf(t)) as [number, number, number, number];
  const after = lines.slice(top + 1);
  const end = after.findIndex((line) => !isRow(line));
  const rows = after.slice(0, end < 0 ? undefined : end).map(cellsOf).filter((row) => !row.every((c) => /^:?-+:?$/.test(c)));
  const known = rows.flatMap((row, i): Known[] => {
    // Something else, for example "doesn't count", is there for people to read.
    const how = weight < 0 ? "small" : WEIGHTS.find((w) => row[weight]?.toLowerCase().startsWith(w));
    return how && row[what] ? [{ n: row[n] || String(i + 1), weight: how, what: row[what], where: row[where] ?? "" }] : [];
  });
  const rest = end < 0 ? [] : after.slice(end);
  const next = rest.findIndex((line) => line.startsWith("#"));
  return { known, hints: rest.slice(0, next < 0 ? undefined : next).join("\n").trim().slice(0, HINTS_LENGTH) };
}

/** Without what markdown puts around the words. */
const cellsOf = (line: string) => line.trim().replace(/^\||\|$/g, "").split(/(?<!\\)\|/).map((c) => c.replaceAll("\\|", "|").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/[`*]/g, "").trim());

/**
 * Puts a case into a new folder, for a review: head/ is the code, and base/ the code before the change. What is known of
 * it isn't there.
 */
export async function layOut(folder: string, name: string, to: string): Promise<void> {
  const from = path.join(folder, "cases", name);
  // Results can only be compared when they are about the same thing.
  const list = path.join(folder, "cases", SUMS);
  const sums = fs.existsSync(list) ? fs.readFileSync(list, "utf8") : "";
  for (const [, sum, file] of sums.matchAll(/^([0-9a-f]{64}) [ *](.+)$/gm)) {
    if (!file!.startsWith(`${name}/`)) continue;
    const now = createHash("sha256").update(fs.readFileSync(path.join(folder, "cases", file!))).digest("hex");
    if (now !== sum) throw new Error(`${file} isn't what it was when ${SUMS} was written.`);
  }
  const [head, base] = [path.join(to, "head"), path.join(to, "base")];
  for (const dir of [head, base]) fs.mkdirSync(dir, { recursive: true });
  for (const f of [CHANGE, ...PAPERS]) if (fs.existsSync(path.join(from, f))) fs.copyFileSync(path.join(from, f), path.join(to, f));
  await Promise.all([head, base].map((dir) => run("tar", ["-xzf", path.join(from, CODE), "-C", dir])));
  // The code before the change is the code with the change taken out again. Git shouldn't use a repository around the folder.
  await run("git", ["apply", "-R", "--whitespace=nowarn", path.join(to, CHANGE)], { cwd: base, env: { ...process.env, GIT_CEILING_DIRECTORIES: to } });
}
