// The notes Claude Code keeps for each project, which it calls auto memory:
// https://code.claude.com/docs/en/memory.md#auto-memory
//
// Every project has a folder with one file per note, and MEMORY.md, a list with a line for each. Claude
// Code loads that list into every new chat, and Claude opens a note when it needs it.

import * as fs from "node:fs";
import * as path from "node:path";
import type { Container } from "./containers.ts";
import type { NotesFolder } from "./notesFolder.ts";
import { dirNameOf, listedAs, projectOf, realPath } from "./projects.ts";
import { run } from "./shell.ts";

export interface Note {
  /** The project's folder on this computer. */
  root: string;
  /** Set when the note is in a dev container. */
  container?: Container;
  /** The full path of the folder it is in, on this computer or in the container. */
  folder: string;
  file: string;
  text: string;
  title: string;
}

/** Everything found on this computer, or in one container. */
export interface Reading {
  container?: Container;
  notes: Note[];
  /** What Claude Code calls the folders it has worked in, with or without notes. */
  dirs: string[];
  /** The text of each MEMORY.md, by the folder it is in. */
  lists: Map<string, string>;
}

const LIST = "MEMORY.md";

// First how long each note is, then all of them in one piece. A program for each note would take seconds with some hundred.
// $1 is the last sum, and after it come the folders that projects chose themselves.
const READ = `
was=$1
shift
base="\${CLAUDE_CONFIG_DIR:-$HOME/.claude}/projects"
for f do shift; case $f in "~/"*) f=$HOME/\${f#"~/"};; esac; set -- "$@" "$f"; done
chosen=$([ $# = 0 ] || printf '%s\\n' "$@")
for f do shift; set -- "$@" "$f"/*.md; done
set -- "$base"/*/memory/*.md "$@"
sum=$( (ls -d "$base"/*/; ls "$@"; cat "$@") 2>/dev/null | cksum)
echo "$sum"
[ "$sum" = "$was" ] && exit 0
printf '%s\\n' "$base"
for d in "$base"/*/; do [ -d "$d" ] && printf '%s\\n' "$d"; done
echo
[ "$chosen" ] && printf '%s\\n' "$chosen"
echo
wc -c "$@" 2>/dev/null
echo
cat "$@" 2>/dev/null
exit 0`;

// The list without a note. $WAS, the line that is only about the note, goes. Other lines about it keep their words and only
// lose the link.
const NEW_LIST = String.raw`
function unlinked(text,  at, before) {
  while (at = index(text, link)) {
    before = substr(text, 1, at - 1)
    if (match(before, /\[[^\[]*$/)) before = substr(before, 1, RSTART - 1) substr(before, RSTART + 1)
    text = before substr(text, at + length(link))
  }
  return text
}
BEGIN { link = ENVIRON["LINK"]; was = ENVIRON["WAS"] }
was != "" && $0 == was { next }
{ print unlinked($0) }`;

// $1 is the folder, $2 the note, and $3 its line in the list, if there is one that is only about this note.
//
// Claude writes in the list too. So a new one takes the place of the old one in a single step. Whoever had the old one
// open at that moment has written into that. Then it comes back, and this starts again.
const REMOVE = `
cd "$1" 2>/dev/null || exit 0
rm -f "./$2"
grep -qsF "]($2)" ${LIST} || exit 0
tmp=$(mktemp ./.collie.XXXXXX) || exit 1
trap 'rm -f "$tmp" "$tmp.old"' EXIT
for try in 1 2 3 4 5; do
  before=$(cksum <${LIST})
  cp -p ${LIST} "$tmp" && LC_ALL=C LINK="]($2)" WAS="$3" awk '${NEW_LIST}' ${LIST} >"$tmp" || exit 1
  # Someone may keep their list elsewhere, with a link here.
  if [ -L ${LIST} ]; then cat "$tmp" >${LIST}; exit; fi
  ln ${LIST} "$tmp.old" 2>/dev/null
  mv "$tmp" ${LIST} || exit 1
  [ -f "$tmp.old" ] && [ "$(cksum <"$tmp.old")" != "$before" ] || exit 0
  mv "$tmp.old" ${LIST}
done
echo "the list of notes keeps changing" >&2
exit 1`;

/** `chosen` are those of all projects. Reads again only when something changed: undefined means that it is still as `sum` says. */
export async function readNotes(container: Container | undefined, chosen: NotesFolder[], sum = ""): Promise<{ sum: string; reading: Reading } | undefined> {
  const out = await run(container, READ, [sum, ...foldersIn(chosen, container)]);
  const end = out.indexOf("\n");
  const now = out.toString("utf8", 0, Math.max(end, 0));
  if (now && now === sum) return undefined;
  return { sum: now, reading: parseReading(out.subarray(end + 1), container, chosen) };
}

/** Those to read on this computer, or in this container. Several projects can have the same one. */
function foldersIn(chosen: NotesFolder[], container?: Container): string[] {
  const here = chosen.filter((c) => (container ? c.isInContainer && c.root === projectOf(container.folder).root : !c.isInContainer));
  return [...new Set(here.map((c) => c.folder))];
}

export function parseReading(out: Buffer, container?: Container, chosen: NotesFolder[] = []): Reading {
  let at = 0;
  const line = () => {
    const end = out.indexOf("\n", at);
    const text = out.toString("utf8", at, end < 0 ? out.length : end);
    at = end < 0 ? out.length : end + 1;
    return text;
  };
  const lines = () => {
    const all: string[] = [];
    for (let one = line(); one; one = line()) all.push(one);
    return all;
  };
  const base = line();
  const dirs = lines().map((d) => path.posix.basename(d));
  // The same folders as in the question, and in the same order, but with their full paths.
  const asked = foldersIn(chosen, container);
  const rootsOf = new Map(lines().map((folder, i) => [folder, chosen.filter((c) => c.folder === asked[i]).map((c) => c.root)]));

  // The last line is the sum of all, if there are several.
  const sizes = lines().flatMap((one) => {
    const [, size, folder, file] = /^\s*(\d+) (.*)\/([^/]+)$/.exec(one) ?? [];
    return folder && file ? [{ folder, file, size: Number(size) }] : [];
  });
  if (sizes.reduce((sum, { size }) => sum + size, at) !== out.length) throw new Error("a note changed while Collie was reading it");
  const reading: Reading = { notes: [], dirs, lists: new Map(), ...(container ? { container } : {}) };
  // A folder that a project chose can be one of the usual ones. Then everything in it comes twice.
  const files = new Map(sizes.map(({ folder, file, size }) => [`${folder}/${file}`, { folder, file, text: out.toString("utf8", at, (at += size)) }]));
  for (const { folder, file, text } of files.values()) if (file === LIST) reading.lists.set(folder, text);
  for (const { folder, file, text } of files.values()) {
    if (file === LIST) continue;
    const title = entryOf(reading.lists.get(folder) ?? "", file).title ?? spoken(nameIn(text) || file.replace(/\.md$/, ""));
    const usual = folder.startsWith(`${base}/`) ? rootOf(path.posix.basename(path.posix.dirname(folder)), container) : undefined;
    // Claude doesn't look in the usual place any more once a project has chosen another.
    const roots = rootsOf.get(folder) ?? (usual === undefined || chosen.some((c) => c.root === usual) ? [] : [usual]);
    for (const root of roots) reading.notes.push({ root, folder, file, text, title, ...(container ? { container } : {}) });
  }
  return reading;
}

/** The same for as long as the note is there, also when its container was made anew. */
export const idOf = ({ container, folder, file }: Note) => `${container ? "container" : ""}${folder}/${file}`;

/** The name that Claude gave a note, in the lines between the --- marks at the top. */
function nameIn(text: string): string {
  const head = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? "";
  return (/^\s*name:[ \t]*(.*?)\s*$/m.exec(head)?.[1] ?? "").replace(/^(["'])(.*)\1$/, "$2");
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

/** `line` is the one in the list that goes with the note. */
export async function removeNote({ container, folder, file }: Note, line = ""): Promise<void> {
  await run(container, REMOVE, [folder, file, line]);
}
