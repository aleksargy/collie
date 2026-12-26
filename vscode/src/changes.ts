// The files an agent changed, and what was in them before.
//
// Claude Code writes every edit into the chat's transcript, and keeps a copy of each file as it was before
// the chat's first edit: https://code.claude.com/docs/en/checkpointing. It keeps no copies for subagents,
// so for their files Collie takes the last commit from before the edit.

import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import type { Agent } from "./agents.ts";
import { toHost, type Container } from "./containers.ts";
import { countLines, type Count } from "./count.ts";
import { marksIn, type Mark } from "./marks.ts";
import { run } from "./shell.ts";

export interface Change {
  /** On this computer. */
  file: string;
  /** Where the agent itself has it. Differs in a container. */
  inner: string;
  kind: "new" | "edited" | "deleted";
  /** Missing when nobody knows, empty for a new file. */
  before?: string;
  /** How many lines. Missing when nobody knows what was in it before. */
  count?: Count;
  /** The TODOs and turned off tests that it left in the file. */
  marks?: Mark[];
  /** When the agent first edited it, and when it last did. */
  at: string;
  last: string;
}

/** An agent's edits of a file. */
export interface Edit {
  /** The first one. */
  at: string;
  last: string;
  /** Whether it made the file. Undefined when the transcript doesn't say. */
  isNew: boolean | undefined;
}

export interface Touched {
  edits: Map<string, Edit>;
  /** Claude Code's copy of the file from before that, or null if there was no file yet. */
  copies: Map<string, string | null>;
}

const EDIT_TOOLS = ["Edit", "Write", "NotebookEdit"];

const FIND = `
cd "\${CLAUDE_CONFIG_DIR:-$HOME/.claude}/projects" || exit 1
files="$(ls -d ./*/"$1.jsonl" 2>/dev/null) $(find ./*/"$1"/subagents -name '*.jsonl' 2>/dev/null)"
[ "$files" != " " ] || exit 0
sum=$(ls -ln $files | cksum)
echo "$sum"
[ "$sum" = "$2" ] && exit 0
grep -hE '"type":"file-history-|"name":"(${EDIT_TOOLS.join("|")})"|"is_error":true' $files
# What else a result says can be long, so take only these parts, each as a line of its own.
grep -ohE '"tool_use_id":"[^"]*"|"toolResultWriteKind":"[a-z]*"' $files | sed 's/.*/{&}/'
exit 0`;

// For each file, its size on one line and then its content. "none" and "unknown" stand alone.
const READ = `
copies="\${CLAUDE_CONFIG_DIR:-$HOME/.claude}/file-history/$1"
shift
tmp=$(mktemp) || exit 1
trap 'rm -f "$tmp"' EXIT
show() { wc -c <"$1" | tr -d ' '; cat "$1"; }
while [ $# -gt 0 ]; do
  copy=$1 when=$2 file=$3
  shift 3
  if [ "$copy" ] && [ -f "$copies/$copy" ]; then show "$copies/$copy"; continue; fi
  dir=$(dirname "$file")
  commit=$(git -C "$dir" rev-list -1 --before="$when" HEAD 2>/dev/null)
  if [ -z "$commit" ]; then echo unknown
  elif git -C "$dir" cat-file blob "$commit:./$(basename "$file")" >"$tmp" 2>/dev/null; then show "$tmp"
  else echo none; fi
done`;

/**
 * Goes through what FIND prints. The format is internal to Claude Code, so skip what doesn't fit.
 * `nameOf` makes one name of those that the agent has for a file.
 */
export function readTranscript(lines: string[], cwd: string, nameOf = (file: string) => file): Touched {
  const uses: { id: string; file: string; at: string; needsFile: boolean }[] = [];
  /** The tools that are done. An edit that isn't still waits for the person's OK. */
  const done = new Set<string>();
  const failed = new Set<string>();
  /** For each Write, whether it made the file. */
  const made = new Map<string, boolean>();
  let last = "";
  const copies = new Map<string, string | null>();
  const keep = (tracked: string, copy: { backupFileName?: string | null; realParentDir?: string } | undefined) => {
    if (copy?.backupFileName === undefined) return;
    const places = [path.posix.resolve(cwd, tracked)];
    if (copy.realParentDir) places.push(path.posix.join(copy.realParentDir, path.posix.basename(tracked)));
    for (const p of places.map(nameOf)) if (!copies.has(p)) copies.set(p, copy.backupFileName);
  };
  for (const line of lines) {
    try {
      const entry = JSON.parse(line);
      if (entry.tool_use_id) done.add((last = entry.tool_use_id));
      if (entry.toolResultWriteKind) made.set(last, entry.toolResultWriteKind === "create");
      if (entry.type === "file-history-delta") keep(entry.trackingPath, entry.backup);
      if (entry.type === "file-history-snapshot") {
        for (const [tracked, copy] of Object.entries(entry.snapshot.trackedFileBackups)) keep(tracked, copy as object);
      }
      for (const block of Array.isArray(entry.message?.content) ? entry.message.content : []) {
        if (block.type === "tool_result" && block.is_error) failed.add(block.tool_use_id);
        if (block.type !== "tool_use" || !EDIT_TOOLS.includes(block.name)) continue;
        const { file_path, notebook_path, old_string } = block.input;
        const file = file_path ?? notebook_path;
        // An Edit that replaces nothing can make a file, too.
        const needsFile = block.name !== "Write" && old_string !== "";
        if (typeof file === "string") uses.push({ id: block.id, file: nameOf(path.posix.resolve(cwd, file)), at: entry.timestamp, needsFile });
      }
    } catch {
      // Not a line Collie knows.
    }
  }
  const edits = new Map<string, Edit>();
  const worked = uses.filter((u) => done.has(u.id) && !failed.has(u.id));
  for (const { id, file, at, needsFile } of worked.sort((a, b) => (a.at < b.at ? -1 : 1))) {
    const first = edits.get(file);
    if (first) first.last = at;
    else edits.set(file, { at, last: at, isNew: needsFile ? false : made.get(id) });
  }
  return { edits, copies };
}

/** Undefined stands for "unknown", null for "there was no such file". */
export function splitContents(out: Buffer): (string | null | undefined)[] {
  const found: (string | null | undefined)[] = [];
  for (let at = 0; at < out.length; ) {
    const end = out.indexOf("\n", at);
    if (end < 0) break; // it was cut off
    const head = out.toString("utf8", at, end);
    at = end + 1;
    if (head === "none" || head === "unknown") {
      found.push(head === "none" ? null : undefined);
      continue;
    }
    found.push(textOf(out.subarray(at, at + Number(head))));
    at += Number(head);
  }
  return found;
}

/** UTF-8, or UTF-16, which says so in its first two bytes. Claude Code edits no others. */
function textOf(bytes: Buffer): string {
  const start = bytes.toString("latin1", 0, 2);
  const encoding = start === "\xff\xfe" ? "utf-16le" : start === "\xfe\xff" ? "utf-16be" : undefined;
  return encoding ? new TextDecoder(encoding).decode(bytes) : bytes.toString("utf8");
}

/** Claude's own notes, plans and scratch files are not work on the project. */
function isOwnFile(file: string): boolean {
  const home = path.join(os.homedir(), ".claude") + path.sep;
  return file.startsWith(home) || /^(\/private)?\/tmp\/claude-/.test(file);
}

interface Known {
  sum: string;
  touched: Touched;
  /** With the copy it comes from. There is none while only subagents have edited the file. */
  before: Map<string, { copy: string | null | undefined; text: string | null | undefined }>;
}

export class Changes {
  private readonly known = new Map<string, Known>();

  /** What the agent changed and is still different, in the order of the files' paths. */
  async of(key: string, agent: Agent): Promise<Change[]> {
    const { sessionId, container } = agent;
    if (!sessionId || !/^[\w-]+$/.test(sessionId)) return [];
    const was = this.known.get(key);
    const [sum = "", ...lines] = (await run(container, FIND, [sessionId, was?.sum ?? ""])).toString("utf8").split("\n");
    if (!sum) return [];
    const now = was?.sum === sum ? was : { sum, touched: readTranscript(lines, inside(agent), nameIn(container)), before: was?.before ?? new Map() };

    const { edits, copies } = now.touched;
    const files = [...edits.keys()].filter((f) => hostFile(f, container) !== undefined);
    const copyOf = (f: string) => (edits.get(f)!.isNew ? null : copies.get(f));
    // What was there before doesn't change any more, so ask once.
    for (const f of files) if (copyOf(f) === null) now.before.set(f, { copy: null, text: null });
    const missing = files.filter((f) => !now.before.has(f) || now.before.get(f)!.copy !== copyOf(f));
    if (missing.length) {
      const args = missing.flatMap((f) => [/^\w+@v\d+$/.exec(copies.get(f) ?? "")?.[0] ?? "", edits.get(f)!.at, f]);
      const contents = splitContents(await run(container, READ, [sessionId, ...args]));
      missing.forEach((f, i) => {
        // Git may not know a file that was there.
        const isUnknown = contents[i] === null && edits.get(f)!.isNew === false;
        now.before.set(f, { copy: copies.get(f), text: isUnknown ? undefined : contents[i] });
      });
    }
    this.known.set(key, now);

    const all = await Promise.all(files.map((f) => compare(hostFile(f, container)!, f, now.before.get(f)!.text)));
    return all.flatMap((c, i) => (c ? [{ ...c, at: edits.get(files[i]!)!.at, last: edits.get(files[i]!)!.last }] : [])).sort(byFile);
  }
}

const byFile = (a: { file: string }, b: { file: string }) => (a.file < b.file ? -1 : 1);

/** The folder the agent works in, as the agent itself knows it. */
function inside({ cwd, container: c }: Agent): string {
  return c ? path.posix.join(c.mount, path.relative(c.folder, cwd)) : cwd;
}

/** In a container, Collie lets a file also have the name that it has on this computer (see `nameLikeHere`). */
function nameIn(c: Container | undefined): ((file: string) => string) | undefined {
  return c && ((file) => (file.startsWith(`${c.folder}/`) ? c.mount + file.slice(c.folder.length) : file));
}

/** Undefined for files that are no part of the work, or that only the container has. */
function hostFile(file: string, c: Container | undefined): string | undefined {
  if (!c) return isOwnFile(file) ? undefined : file;
  return file.startsWith(`${c.mount}/`) ? toHost(file, c) : undefined;
}

async function compare(file: string, inner: string, before: string | null | undefined): Promise<Omit<Change, "at" | "last"> | undefined> {
  const after = await fs.readFile(file).then(textOf, () => undefined);
  if (after === undefined) return before == null ? undefined : { file, inner, kind: "deleted", before, count: countLines(before, "") };
  if (before === undefined) return { file, inner, kind: "edited" };
  const count = countLines(before ?? "", after);
  const marks = marksIn(file, plain(before ?? ""), plain(after));
  const more = { count, ...(marks.length ? { marks } : {}) };
  if (before === null) return { file, inner, kind: "new", before: "", ...more };
  return plain(before) === plain(after) ? undefined : { file, inner, kind: "edited", before, ...more };
}

const plain = (s: string) => s.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
