// Skills, and copies of them, so that a skill can be tried while the person goes on changing it.

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

export const SKILLS = path.join(".claude", "skills");
const MAIN = "SKILL.md";

/** A folder with a SKILL.md: https://code.claude.com/docs/en/skills */
export interface Skill {
  name: string;
  dir: string;
}

/** The skills in this folder. */
export function skillsIn(dir: string): Skill[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).sort().map((name) => ({ name, dir: path.join(dir, name) })).filter((s) => isSkill(s.dir));
}

export const isSkill = (dir: string) => fs.existsSync(path.join(dir, MAIN));

/** Every file in it, by its path in there. */
function filesIn(dir: string, before = ""): Map<string, string> {
  const files = new Map<string, string>();
  for (const name of fs.existsSync(dir) ? fs.readdirSync(dir).sort() : []) {
    const [full, short] = [path.join(dir, name), before + name];
    const stat = fs.statSync(full, { throwIfNoEntry: false });
    if (stat?.isDirectory() && name !== "node_modules" && name !== "__pycache__") for (const [f, at] of filesIn(full, `${short}/`)) files.set(f, at);
    else if (stat?.isFile() && name !== ".DS_Store") files.set(short, full);
  }
  return files;
}

/** Whether two skills say the same. */
export const isSame = (a: string, b: string) => markOf(filesIn(a)) === markOf(filesIn(b));

function markOf(files: Map<string, string>): string {
  const hash = createHash("sha256");
  for (const [name, file] of files) hash.update(`${name}\0${fs.statSync(file).size}\0`).update(fs.readFileSync(file));
  return hash.digest("hex").slice(0, 12);
}

/** What a skill may read besides its own files: the project's rules, and its helpers. */
const ALSO = ["rules", "agents"];

/**
 * Copies the skill into a folder of its own in `to`, along with what it needs of the project: the other skills that it names,
 * and the rules in .claude. Returns the name of the folder, which is always the same for the same files.
 */
export function copySkill({ name, dir }: Skill, root: string | undefined, to: string): string {
  const others = root === undefined ? [] : skillsIn(path.join(root, SKILLS)).filter((s) => s.name !== name);
  const all = new Map<string, string>();
  const take = (skill: Skill) => {
    const files = filesIn(skill.dir);
    for (const [f, at] of files) all.set(`${SKILLS}/${skill.name}/${f}`, at);
    const text = textOf(files);
    for (const s of others) if (!all.has(`${SKILLS}/${s.name}/${MAIN}`) && names(text, s.name)) take(s);
  };
  take({ name, dir });
  if (root !== undefined) {
    const own = path.join(root, ".claude");
    for (const f of fs.existsSync(own) ? fs.readdirSync(own) : []) if (f.endsWith(".md")) all.set(`.claude/${f}`, path.join(own, f));
    for (const also of ALSO) for (const [f, at] of filesIn(path.join(own, also))) all.set(`.claude/${also}/${f}`, at);
  }
  const mark = markOf(all);
  const copy = path.join(to, mark);
  if (!fs.existsSync(copy)) {
    // Half a copy never has the name of a whole one.
    const half = fs.mkdtempSync(path.join(to, "half-"));
    for (const [f, at] of all) {
      fs.mkdirSync(path.dirname(path.join(half, f)), { recursive: true });
      fs.copyFileSync(at, path.join(half, f));
    }
    fs.renameSync(half, copy);
  }
  return mark;
}

/** Whether the text names the skill. One that is called like an ordinary word has to stand out, for example as `review` or /review. */
function names(text: string, name: string): boolean {
  const before = name.includes("-") ? "(?<![\\w-])" : "[`/\"“]";
  return new RegExp(`${before}${name.replace(/[^\w-]/g, "\\$&")}(?![\\w-])`).test(text);
}

const textOf = (files: Map<string, string>) => [...files].filter(([f]) => f.endsWith(".md")).map(([f, at]) => `# ${f}\n\n${fs.readFileSync(at, "utf8")}`).join("\n\n");

/** All that a copy says, for whoever reads it as a whole. */
export const textOfCopy = (copy: string) => textOf(filesIn(copy));

/** A project's skills as they were last committed, in `to`. None if git doesn't have them. */
export async function committedSkills(root: string, to: string): Promise<Skill[]> {
  fs.rmSync(to, { recursive: true, force: true });
  fs.mkdirSync(to, { recursive: true });
  const tar = path.join(to, "skills.tar");
  try {
    await run("git", ["-C", root, "archive", `--output=${tar}`, "HEAD", SKILLS]);
    await run("tar", ["-xf", tar, "-C", to]);
  } catch {
    return []; // it has none, or there is no git
  }
  return skillsIn(path.join(to, SKILLS));
}
