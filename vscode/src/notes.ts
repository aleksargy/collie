// The notes Claude Code keeps for each project, which it calls auto memory:
// https://code.claude.com/docs/en/memory.md#auto-memory
//
// Every project has a folder with one file per note, and MEMORY.md, a list with a line for each. Claude
// Code loads that list into every new chat, and Claude opens a note when it needs it.

import * as fs from "node:fs";
import * as path from "node:path";
import type { Container } from "./containers.ts";
import { projectOf } from "./projects.ts";
import { run } from "./shell.ts";

export interface Note {
  /** The project's folder on this computer. */
  root: string;
  /** Set when the note is in a dev container. */
  container?: Container;
  /** The name of the project's folder under ~/.claude/projects. */
  dir: string;
  file: string;
  text: string;
  title: string;
  description: string;
  /** The project a shared copy came from. */
  from?: string;
}

/** Everything found on this computer, or in one container. */
export interface Reading {
  container?: Container;
  /** The full path of ~/.claude/projects there. */
  base: string;
  notes: Note[];
  /** Folders under ~/.claude/projects, with or without notes. */
  dirs: string[];
  /** Every note as "<dir>/<file>", also the ones of a project that isn't on this computer any more. */
  files: Set<string>;
  /** The text of each project's MEMORY.md. */
  lists: Map<string, string>;
}

export const LIST = "MEMORY.md";

// Past these, Claude Code leaves out the rest of the list.
const LIST_LINES = 200;
const LIST_BYTES = 25_000;

const CD = 'cd "${CLAUDE_CONFIG_DIR:-$HOME/.claude}/projects" 2>/dev/null';

const READ = `
${CD} || exit 0
sum=$( (ls -d ./*/; ls ./*/memory/*.md; cat ./*/memory/*.md) 2>/dev/null | cksum)
echo "$sum"
[ "$sum" = "$1" ] && exit 0
pwd
for d in ./*/; do [ -d "$d" ] && echo "$d"; done
echo
for f in ./*/memory/*.md; do
  [ -f "$f" ] || continue
  echo "$f"
  wc -c <"$f" | tr -d ' '
  cat "$f"
done`;

// "new" leaves a note alone that is already there. $4 is its line for the list, empty to leave the list alone.
const PUT = `
umask 077
mkdir -p "\${CLAUDE_CONFIG_DIR:-$HOME/.claude}/projects/$1/memory"
${CD} && cd "./$1/memory" || exit 1
[ "$3" = new ] && [ -f "$2" ] && exit 0
tmp=$(mktemp ./.collie.XXXXXX) || exit 1
cat >"$tmp" && mv "$tmp" "$2" || exit 1
[ "$4" ] || exit 0
if grep -qsF "]($2)" ${LIST}; then
  new=$(FILE="]($2)" LINE="$4" awk 'index($0, ENVIRON["FILE"]) { print ENVIRON["LINE"]; next } { print }' ${LIST})
  printf '%s\\n' "$new" >${LIST}
else
  [ -s ${LIST} ] && [ "$(tail -c 1 ${LIST})" ] && echo >>${LIST}
  printf '%s\\n' "$4" >>${LIST}
fi`;

const REMOVE = `
${CD} && cd "./$1/memory" 2>/dev/null || exit 0
rm -f "$2"
grep -qsF "]($2)" ${LIST} || exit 0
rest=$(grep -vF "]($2)" ${LIST})
printf '%s' "$rest\${rest:+
}" >${LIST}`;

/** Reads again only when something changed. Undefined means that it is still as `sum` says. */
export async function readNotes(container: Container | undefined, sum = ""): Promise<{ sum: string; reading: Reading } | undefined> {
  const out = await run(container, READ, [sum]);
  const end = out.indexOf("\n");
  const now = out.toString("utf8", 0, Math.max(end, 0));
  if (now && now === sum) return undefined;
  return { sum: now, reading: parseReading(out.subarray(end + 1), container) };
}

export function parseReading(out: Buffer, container?: Container): Reading {
  let at = 0;
  const line = () => {
    const end = out.indexOf("\n", at);
    const text = out.toString("utf8", at, end < 0 ? out.length : end);
    at = end < 0 ? out.length : end + 1;
    return text;
  };
  const base = line();
  const reading: Reading = { base, notes: [], dirs: [], files: new Set(), lists: new Map(), ...(container ? { container } : {}) };
  for (let dir = line(); dir; dir = line()) reading.dirs.push(dir.replace(/^\.\/|\/$/g, ""));

  const files: { dir: string; file: string; text: string }[] = [];
  while (at < out.length) {
    const [, dir, file] = /^\.\/([^/]+)\/memory\/([^/]+)$/.exec(line()) ?? [];
    const size = Number(line());
    if (!dir || !file || !Number.isInteger(size)) throw new Error("a note changed while Collie was reading it");
    const text = out.toString("utf8", at, at + size);
    at += size;
    if (file === LIST) reading.lists.set(dir, text);
    else files.push({ dir, file, text });
  }
  for (const { dir, file, text } of files) {
    reading.files.add(`${dir}/${file}`);
    const root = rootOf(dir, container);
    if (!root) continue;
    const head = readHead(text);
    const title = titleIn(reading.lists.get(dir) ?? "", file) ?? spoken(head.name || file.replace(/\.md$/, ""));
    const from = head["shared-from"];
    reading.notes.push({
      root, dir, file, text, title, description: head.description ?? "",
      ...(container ? { container } : {}), ...(from ? { from } : {}),
    }); // prettier-ignore
  }
  return reading;
}

/** Whether these say the same. Claude Code notes the time of a change in the file itself. */
export function isSameNote(a: string, b: string): boolean {
  const [x, y] = [a, b].map((t) => t.replace(/^\s*modified:.*\n/m, "").trim());
  return x === y;
}

/** The lines between the --- marks at the top. Claude writes them as YAML, but only ever simple ones. */
export function readHead(text: string): Record<string, string> {
  const head = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? "";
  const pairs = [...head.matchAll(/^\s*([\w-]+):[ \t]*(.*?)\s*$/gm)].map((m) => [m[1]!, m[2]!.replace(/^(["'])(.*)\1$/, "$2")]);
  return Object.fromEntries(pairs);
}

function titleIn(list: string, file: string): string | undefined {
  const line = list.split("\n").find((l) => l.includes(`](${file})`));
  return line && /\[([^\]]+)\]\(/.exec(line)?.[1];
}

/** "azure-sign-in" as "Azure sign in" */
function spoken(name: string): string {
  const words = name.replace(/[-_]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** What Claude Code calls a project's folder under ~/.claude/projects. */
export function dirNameOf(folder: string): string {
  return folder.replace(/[^a-zA-Z0-9]/g, "-");
}

/** The folder with a project's notes, on this computer or in its container. */
export function notesDirOf(root: string, container?: Container): string {
  if (container) return dirNameOf(path.posix.resolve(container.mount, path.relative(container.folder, root)));
  try {
    return dirNameOf(fs.realpathSync(root));
  } catch {
    return dirNameOf(root);
  }
}

const roots = new Map<string, string>();

/** The project behind a folder under ~/.claude/projects. Undefined when it isn't on this computer any more. */
export function rootOf(dir: string, container?: Container): string | undefined {
  if (container) {
    // Containers can share one ~/.claude, so there may be other projects in it.
    const { root } = projectOf(container.folder);
    return `${dir}-`.startsWith(`${notesDirOf(root, container)}-`) ? root : undefined;
  }
  const known = roots.get(dir);
  if (known && fs.existsSync(known)) return known;
  // The empty folder of Collie's window has a link to the notes of the project on show.
  const found = foldersNamed(dir).filter((f) => !/[\\/]window-\w+[\\/]\.collie$/.test(f));
  const folder = found.find((f) => fs.existsSync(path.join(f, ".git"))) ?? found[0];
  const root = folder && projectOf(folder).root;
  if (root) roots.set(dir, root);
  return root;
}

/** The name has a dash for every slash, dot and space, so look which folders it can stand for. */
export function foldersNamed(name: string, parent = "/"): string[] {
  if (parent === "/") {
    if (!name.startsWith("-")) return [];
    name = name.slice(1);
  }
  let entries: string[];
  try {
    entries = fs.readdirSync(parent);
  } catch {
    return [];
  }
  return entries.flatMap((entry) => {
    const part = dirNameOf(entry);
    const full = path.join(parent, entry);
    if (part === name) return fs.statSync(full, { throwIfNoEntry: false })?.isDirectory() ? [full] : [];
    return name.startsWith(`${part}-`) ? foldersNamed(name.slice(part.length + 1), full) : [];
  });
}

/** What a project gets when a note is shared with it: the file, and its line in the list. */
export function copyFor(note: { file: string; text: string; title: string; description: string; from: string; day: string }): { file: string; text: string; line: string } {
  const { from, day } = note;
  const file = `from-${dirNameOf(from)}-${note.file.replace(/\.md$/, "").replace(/[^\w.-]/g, "-")}.md`.toLowerCase();
  const [, head = "", body = note.text] = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(note.text) ?? [];
  const kept = head.split(/\r?\n/).filter((l) => l && !/^(name|shared-from):/.test(l));
  if (!kept.some((l) => l.startsWith("description:"))) kept.unshift(`description: ${JSON.stringify(note.title)}`);
  const text = [
    "---", `name: ${file.replace(/\.md$/, "")}`, ...kept, `shared-from: ${from}`, "---", "",
    `Shared from the project ${from} on ${day}. Check that it applies here.`, "",
    body.trimStart(),
  ].join("\n"); // prettier-ignore
  const about = note.description && note.description !== note.title ? ` — ${note.description}` : "";
  const line = `- [${note.title.replace(/[[\]]/g, "")}](${file})${about} (from ${from})`.replace(/\s+/g, " ");
  return { file, text, line };
}

export async function putNote(container: Container | undefined, dir: string, file: string, text: string, how: "new" | "replace", line = ""): Promise<void> {
  await run(container, PUT, [dir, file, how, line], text);
}

export async function removeNote(container: Container | undefined, dir: string, file: string): Promise<void> {
  await run(container, REMOVE, [dir, file]);
}

/** Whether a project's list is close to where Claude Code stops reading it. */
export function isNearlyFull(list: string): boolean {
  return list.split("\n").length > LIST_LINES * 0.9 || Buffer.byteLength(list) > LIST_BYTES * 0.9;
}
