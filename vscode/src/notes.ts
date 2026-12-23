// The notes Claude Code keeps for each project, which it calls auto memory:
// https://code.claude.com/docs/en/memory.md#auto-memory
//
// Every project has a folder with one file per note, and MEMORY.md, a list with a line for each. Claude
// Code loads that list into every new chat, and Claude opens a note when it needs it.

import * as fs from "node:fs";
import * as path from "node:path";
import type { Container } from "./containers.ts";
import { dirNameOf, listedAs, projectOf, realPath } from "./projects.ts";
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

// First how long each note is, then all of them in one piece. A program for each note would take seconds with some hundred.
const READ = `
${CD} || exit 0
sum=$( (ls -d ./*/; ls ./*/memory/*.md; cat ./*/memory/*.md) 2>/dev/null | cksum)
echo "$sum"
[ "$sum" = "$1" ] && exit 0
pwd
for d in ./*/; do [ -d "$d" ] && echo "$d"; done
echo
wc -c ./*/memory/*.md 2>/dev/null
echo
cat ./*/memory/*.md 2>/dev/null
exit 0`;

// What becomes of the list. $LINE takes the place of $WAS, or goes to the end, unless something in the list leads to the
// note already. Without a $LINE, $WAS goes, and other lines about the note keep their words and only lose the link.
const NEW_LIST = String.raw`
function unlinked(text,  at, before) {
  while (at = index(text, link)) {
    before = substr(text, 1, at - 1)
    if (match(before, /\[[^\[]*$/)) before = substr(before, 1, RSTART - 1) substr(before, RSTART + 1)
    text = before substr(text, at + length(link))
  }
  return text
}
BEGIN { link = ENVIRON["LINK"]; line = ENVIRON["LINE"]; was = ENVIRON["WAS"] }
was != "" && $0 == was { if (line != "" && !isThere++) print line; next }
index($0, link) { if (line == "") $0 = unlinked($0); else isLinked = 1 }
{ print }
END { if (line != "" && !isThere && !isLinked) print line }`;

// Claude writes in the list too. So a new one takes the place of the old one in a single step. Whoever had the old one
// open at that moment has written into that. Then it comes back, and this starts again.
const CHANGE_LIST = `
change_list() {
  for try in 1 2 3 4 5; do
    before=$(cksum <${LIST})
    cp -p ${LIST} "$tmp" && LC_ALL=C LINK="]($1)" LINE="$2" WAS="$3" awk '${NEW_LIST}' ${LIST} >"$tmp" || exit 1
    # Someone may keep their list elsewhere, with a link here.
    if [ -L ${LIST} ]; then cat "$tmp" >${LIST}; return; fi
    ln ${LIST} "$tmp.old" 2>/dev/null
    mv "$tmp" ${LIST} || exit 1
    [ -f "$tmp.old" ] && [ "$(cksum <"$tmp.old")" != "$before" ] || return 0
    mv "$tmp.old" ${LIST}
  done
  echo "the list of notes keeps changing" >&2
  exit 1
}`;

// "new" leaves a note alone that is already there. $4 is its line for the list, empty to leave the list alone, and $5 the
// line that it had until now.
const PUT = `
${CHANGE_LIST}
umask 077
mkdir -p "\${CLAUDE_CONFIG_DIR:-$HOME/.claude}/projects/$1/memory"
${CD} && cd "./$1/memory" || exit 1
[ "$3" = new ] && [ -f "./$2" ] && exit 0
tmp=$(mktemp ./.collie.XXXXXX) || exit 1
trap 'rm -f "$tmp" "$tmp.old"' EXIT
cat >"$tmp" && mv "$tmp" "./$2" || exit 1
[ "$4" ] || exit 0
[ -f ${LIST} ] || : >${LIST}
change_list "$2" "$4" "$5"`;

// $3 is its line in the list, if there is one that is only about this note.
const REMOVE = `
${CHANGE_LIST}
${CD} && cd "./$1/memory" 2>/dev/null || exit 0
rm -f "./$2"
grep -qsF "]($2)" ${LIST} || exit 0
tmp=$(mktemp ./.collie.XXXXXX) || exit 1
trap 'rm -f "$tmp" "$tmp.old"' EXIT
change_list "$2" "" "$3"`;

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

  // The last line is the sum of all, if there are several.
  const sizes: { dir: string; file: string; size: number }[] = [];
  for (let one = line(); one; one = line()) {
    const [, size, dir, file] = /^\s*(\d+) \.\/([^/]+)\/memory\/([^/]+)$/.exec(one) ?? [];
    if (dir && file) sizes.push({ dir, file, size: Number(size) });
  }
  if (sizes.reduce((sum, { size }) => sum + size, at) !== out.length) throw new Error("a note changed while Collie was reading it");
  const files: { dir: string; file: string; text: string }[] = [];
  for (const { dir, file, size } of sizes) {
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
    const title = entryOf(reading.lists.get(dir) ?? "", file).title ?? spoken(head.name || file.replace(/\.md$/, ""));
    const from = head["shared-from"];
    reading.notes.push({
      root, dir, file, text, title, description: head.description ?? "",
      ...(container ? { container } : {}), ...(from ? { from } : {}),
    }); // prettier-ignore
  }
  return reading;
}

export function isSameNote(a: string, b: string): boolean {
  return withoutTime(a) === withoutTime(b);
}

/** What a note says. Claude Code writes the time of the last change into the file itself. */
export function withoutTime(text: string): string {
  return text.replace(/^\s*modified:.*\n/m, "").trim();
}

/** The lines between the --- marks at the top. Claude writes them as YAML, but only ever simple ones. */
export function readHead(text: string): Record<string, string> {
  const head = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? "";
  const pairs = [...head.matchAll(/^\s*([\w-]+):[ \t]*(.*?)\s*$/gm)].map((m) => [m[1]!, m[2]!.replace(/^(["'])(.*)\1$/, "$2")]);
  return Object.fromEntries(pairs);
}

/** What the list calls a note, and the line that is only about this one. A line can lead to several notes. */
export function entryOf(list: string, file: string): { title?: string; line?: string } {
  const link = `](${file})`;
  const mentions = list.split("\n").flatMap((line) => {
    const end = line.indexOf(link);
    const start = line.lastIndexOf("[", end);
    if (end < 0 || start < 0) return [];
    const others = line.slice(0, start) + line.slice(end + link.length);
    return [{ line, title: line.slice(start + 1, end), isFirst: /^\s*[-*+]?\s*$/.test(line.slice(0, start)), isAlone: !others.includes("](") }];
  });
  const title = (mentions.find((m) => m.isFirst) ?? mentions[0])?.title;
  const line = mentions.find((m) => m.isFirst && m.isAlone)?.line;
  return { ...(title ? { title } : {}), ...(line ? { line } : {}) };
}

/** "azure-sign-in" as "Azure sign in" */
function spoken(name: string): string {
  const words = name.replace(/[-_]+/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The folder with a project's notes, on this computer or in its container. */
export function notesDirOf(root: string, container?: Container): string {
  if (container) return dirNameOf(path.posix.resolve(container.mount, path.relative(container.folder, root)));
  return dirNameOf(realPath(root));
}

const folders = new Map<string, string>();

/** The project behind a folder under ~/.claude/projects. Undefined when it isn't on this computer any more. */
export function rootOf(dir: string, container?: Container): string | undefined {
  if (container) {
    // Containers can share one ~/.claude, so there may be other projects in it.
    const { root } = projectOf(container.folder);
    return `${dir}-`.startsWith(`${notesDirOf(root, container)}-`) ? root : undefined;
  }
  // "my-app" can also stand for "my/app".
  const onList = listedAs(dir);
  if (onList) return onList;
  const known = folders.get(dir);
  if (known && fs.existsSync(known)) return projectOf(known).root;
  // The empty folder of Collie's window has a link to the notes of the project on show.
  const found = foldersNamed(dir).filter((f) => !/[\\/]window-\w+[\\/]\.collie$/.test(f));
  const folder = found.find((f) => fs.existsSync(path.join(f, ".git"))) ?? found[0];
  if (folder) folders.set(dir, folder);
  return folder && projectOf(folder).root;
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
export function copyFor(note: { file: string; text: string; title: string; description: string; from: string; day: string; mark?: string }): { file: string; text: string; line: string } {
  const { from, day, mark } = note;
  const file = `from-${dirNameOf(from)}-${note.file.replace(/\.md$/, "").replace(/[^\w.-]/g, "-")}${mark ? `-${mark}` : ""}.md`.toLowerCase();
  const [, head = "", body = note.text] = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(note.text) ?? [];
  const kept = head.split(/\r?\n/).filter((l) => l && !/^(name|shared-from):/.test(l));
  if (!kept.some((l) => l.startsWith("description:"))) kept.unshift(`description: ${JSON.stringify(note.title)}`);
  const text = [
    "---", `name: ${file.replace(/\.md$/, "")}`, ...kept, `shared-from: ${from}`, "---", "",
    `Shared from the project ${from} on ${day}. Check that it applies here.`, "",
    body.trimStart(),
  ].join("\n"); // prettier-ignore
  return { file, text, line: `${entryFor(note.title, file, note.description)} (from ${from})`.replace(/\s+/g, " ") };
}

/** The line for a note in the list, the way Claude Code writes them. */
export function entryFor(title: string, file: string, description = ""): string {
  const about = description && description !== title ? ` — ${description}` : "";
  return `- [${title.replace(/[[\]]/g, "")}](${file})${about}`.replace(/\s+/g, " ");
}

/** Empty if it isn't there. */
export async function readNote(container: Container | undefined, dir: string, file: string): Promise<string> {
  return (await run(container, `${CD} && cat "./$1/memory/$2" 2>/dev/null; exit 0`, [dir, file])).toString("utf8");
}

/** `line` is what the list then says about the note, in place of `was`. */
export async function putNote(container: Container | undefined, dir: string, file: string, text: string, how: "new" | "replace", line = "", was = ""): Promise<void> {
  await run(container, PUT, [dir, file, how, line, was], text);
}

/** `line` is the one in the list that goes with the note. */
export async function removeNote(container: Container | undefined, dir: string, file: string, line = ""): Promise<void> {
  await run(container, REMOVE, [dir, file, line]);
}

/** Whether a project's list is close to where Claude Code stops reading it. */
export function isNearlyFull(list: string): boolean {
  return list.split("\n").length > LIST_LINES * 0.9 || Buffer.byteLength(list) > LIST_BYTES * 0.9;
}
