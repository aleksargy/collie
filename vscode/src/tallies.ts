// Counts once a day what all chats took, on this computer and in the dev containers that are running. Claude Code deletes old
// chats, so Collie keeps the sums: when, in which folder, and whether it was for building or for reviewing. No words of them.

import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { childEnv } from "./claude.ts";
import { docker, inside, toHost, type Container } from "./containers.ts";
import { defaultConfigDir, dirNameOf, projectOf } from "./projects.ts";
import { readOn, SPAN_MS, turns, type Reviews, type Tally } from "./tally.ts";
import { parse } from "./transcripts.ts";

const DAY_MS = 24 * 60 * 60_000;
/** A year, and the month that is running. */
const KEEP_MS = 400 * DAY_MS;
/** After so many days without a word, Claude Code deletes a chat, unless its settings say something else. */
const USUAL_DAYS = 30;
/** An answer that is older has all its parts. */
const LIVE_MS = 2 * DAY_MS;
const CHUNK = 1024 * 1024;
/** This computer, among the places that have chats. A container goes by the folder that it is for. */
const HERE = "here";

interface Saved {
  version: 1;
  readAt: number;
  /** For each place, from when on nothing is missing. */
  since: Record<string, number>;
  /** By the file's name in Claude Code's folder for the project. It has the chat's id, so it is the same wherever the file is. */
  files: Record<string, Tally>;
  /**
   * What Claude Code's folders are for, as this computer knows it. Claude can work somewhere else later on, and a helper in a
   * folder of its own, but the file stays where the chat began.
   */
  folders: Record<string, string>;
}

/** What one chat or helper took. */
export interface Took {
  root: string;
  /** The id of the chat, also for its helpers. */
  session: string;
  reviews?: Reviews;
  /** By spans of ten minutes. */
  spans: [span: number, weight: number][];
}

/** A file with a chat, or with what a helper did. */
interface ChatFile {
  /** Claude Code's folder for the project, for example "-code-shop-app". */
  folder: string;
  name: string;
  size: number;
  /** See `About`. */
  task(): string | undefined;
  /** What comes after so many bytes. */
  from(start: number): AsyncIterable<Buffer>;
}

export class Tallies {
  private readonly file: string;
  private readonly projects: string;
  private readonly isReview: (session: string) => boolean;
  private known: Saved | undefined;
  private reading: Promise<void> | undefined;

  /** `file` keeps the sums. `isReview` tells which chats Collie itself has started to look at what another one did. */
  constructor(file: string, isReview: (session: string) => boolean, configDir = defaultConfigDir()) {
    this.file = file;
    this.isReview = isReview;
    this.projects = path.join(configDir, "projects");
  }

  private get saved(): Saved {
    return (this.known ??= readSaved(this.file));
  }

  /** When Collie counted last. 0 if it never has. */
  get readAt(): number {
    return this.saved.readAt;
  }

  /** Reads what is new. Whatever is wrong with one place or one file doesn't hold up the others: `warn` hears of it. */
  read(program: string | undefined, containers: Container[], warn: (problem: string) => void, now = Date.now()): Promise<void> {
    return (this.reading ??= this.readAll(program, containers, warn, now).finally(() => (this.reading = undefined)));
  }

  private async readAll(program: string | undefined, containers: Container[], warn: (problem: string) => void, now: number): Promise<void> {
    // Another window may have counted since.
    const saved = readSaved(this.file);
    const kept = daysKept(path.dirname(this.projects)) * DAY_MS;
    const pause = turns();
    const count = async (place: string, files: ChatFile[], cwdOf: (cwd: string) => string) => {
      for (const file of files) {
        const before = saved.files[file.name];
        if (before && before.size >= file.size) continue;
        const folder = place === HERE ? file.folder : `${place} ${file.folder}`;
        const tally: Tally = before ? structuredClone(before) : { size: 0, folder, spans: {} };
        const hear = (cwd: string) => dirNameOf(cwd) === file.folder && (saved.folders[folder] ??= cwdOf(cwd));
        try {
          await readOn(tally, file.from(tally.size), { session: sessionOf(file.name), task: before?.isSorted ? undefined : file.task(), hear }, pause);
        } catch (e) {
          warn(`Couldn't count ${file.name}: ${(e as Error).message}`); // it may have been deleted just now
          continue;
        }
        if (!isHelper(file.name) && this.isReview(sessionOf(file.name))) tally.reviews ??= { numbers: [] };
        saved.files[file.name] = tally;
        await pause();
      }
      saved.since[place] ??= now - kept;
    };
    // By now, Claude Code has deleted chats that nobody has counted.
    if (now - saved.readAt > kept) delete saved.since[HERE];
    await count(HERE, filesHere(this.projects), (cwd) => cwd);
    for (const container of program ? containers : []) {
      const files = await filesIn(program!, container).catch((e: Error) => warn(`Couldn't count the chats in the container of ${container.folder}: ${e.message}`));
      if (files) await count(container.folder, files, (cwd) => toHost(cwd, container));
    }
    saved.readAt = now;
    for (const [name, tally] of Object.entries(saved.files)) {
      const at = Math.max(0, ...Object.keys(tally.spans).map(Number)) * SPAN_MS;
      if (at < now - LIVE_MS) delete tally.last;
      if (at && at < now - KEEP_MS) delete saved.files[name];
    }
    const tmp = `${this.file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(saved), { mode: 0o600 });
    fs.renameSync(tmp, this.file);
    this.known = saved;
  }

  /** What each chat took, with its project as it is listed now. */
  all(): Took[] {
    const { files, folders } = this.saved;
    return Object.entries(files).flatMap(([name, { folder, reviews, spans }]): Took[] => {
      const cwd = folders[folder];
      if (cwd === undefined) return [];
      return [{ root: projectOf(cwd).root, session: sessionOf(name), ...(reviews ? { reviews } : {}), spans: Object.entries(spans).map(([span, weight]) => [Number(span), weight]) }];
    });
  }

  /** From when on nothing of the project is missing. Undefined if Collie has never counted where its chats are. */
  sinceFor(root: string, isInContainer: boolean): number | undefined {
    const { since } = this.saved;
    const places = Object.keys(since).filter((p) => p !== HERE && projectOf(p).root === root);
    if (since[HERE] === undefined || (isInContainer && !places.length)) return undefined;
    return Math.max(...[HERE, ...places].map((p) => since[p]!));
  }
}

function readSaved(file: string): Saved {
  try {
    const saved = JSON.parse(fs.readFileSync(file, "utf8")) as Saved;
    if (saved.version === 1) return saved;
  } catch {
    // The first time.
  }
  return { version: 1, readAt: 0, since: {}, files: {}, folders: {} };
}

/** How long Claude Code keeps a chat: https://code.claude.com/docs/en/settings */
function daysKept(configDir: string): number {
  try {
    const { cleanupPeriodDays } = JSON.parse(fs.readFileSync(path.join(configDir, "settings.json"), "utf8")) as { cleanupPeriodDays?: unknown };
    return typeof cleanupPeriodDays === "number" ? cleanupPeriodDays : USUAL_DAYS;
  } catch {
    return USUAL_DAYS;
  }
}

/** A helper has a small file beside its own that says what it is there for. */
const metaOf = (name: string) => name.replace(/\.jsonl$/, ".meta.json");
const isHelper = (name: string) => name.includes("/");
const sessionOf = (name: string) => name.split("/")[0]!.replace(/\.jsonl$/, "");
const taskIn = (meta: string) => String(parse(meta).description ?? "");

function filesHere(projects: string): ChatFile[] {
  // Collie's window has a link among them, to the chats of the project on show. If these are in a container, they are copies.
  const folders = fs.existsSync(projects) ? fs.readdirSync(projects, { withFileTypes: true }).filter((f) => f.isDirectory()).map((f) => path.join(projects, f.name)) : []; // prettier-ignore
  return folders.flatMap((folder) =>
    chatsIn(folder).flatMap((name): ChatFile[] => {
      const file = path.join(folder, name);
      const { size } = fs.statSync(file, { throwIfNoEntry: false }) ?? {};
      if (!size) return [];
      return [{ folder: path.basename(folder), name, size, task: () => (isHelper(name) ? taskIn(readText(path.join(folder, metaOf(name)))) : undefined), from: (start) => fs.createReadStream(file, { start, end: size - 1, highWaterMark: CHUNK }) }];
    }),
  );
}

function chatsIn(folder: string, below = ""): string[] {
  return fs.readdirSync(path.join(folder, below), { withFileTypes: true }).flatMap((f) => {
    const name = below ? `${below}/${f.name}` : f.name;
    return f.isDirectory() ? chatsIn(folder, name) : f.name.endsWith(".jsonl") ? [name] : [];
  });
}

function readText(file: string): string {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return "";
  }
}

// In a container

/** The size and the name of each chat, and what each helper is there for. */
const LIST = `
cd "\${CLAUDE_CONFIG_DIR:-$HOME/.claude}/projects" 2>/dev/null || exit 0
find . -name '*.jsonl' -exec stat -c '%s %n' {} +
find . -name '*.meta.json' -exec grep -H . {} +
true`;
/** The bytes of the file $1 after the first $2, up to $3 of them. */
const REST = `tail -c "+$(($2 + 1))" "\${CLAUDE_CONFIG_DIR:-$HOME/.claude}/projects/$1" | head -c "$3"`;
/** For the list. A project can have thousands of helpers. */
const LIST_MS = 60_000;

async function filesIn(program: string, container: Container): Promise<ChatFile[]> {
  const listed = await docker(program, ["exec", ...inside(container), "sh", "-c", LIST], LIST_MS);
  const abouts = new Map<string, string>();
  const sizes: [place: string, size: number][] = [];
  for (const line of listed.split("\n")) {
    const [, meta, text] = /^\.\/(.+?\.meta\.json):(.*)$/.exec(line) ?? [];
    if (meta) abouts.set(meta, `${abouts.get(meta) ?? ""}${text}`);
    const [, size, place] = /^(\d+) \.\/(.+\.jsonl)$/.exec(line) ?? [];
    if (place) sizes.push([place, Number(size)]);
  }
  return sizes.filter(([, size]) => size).map(([place, size]): ChatFile => {
    const [folder, ...rest] = place.split("/");
    const name = rest.join("/");
    return { folder: folder!, name, size, task: () => (isHelper(name) ? taskIn(abouts.get(metaOf(place)) ?? "") : undefined), from: (start) => restOf(program, container, place, start, size) };
  }); // prettier-ignore
}

async function* restOf(program: string, container: Container, place: string, start: number, size: number): AsyncGenerator<Buffer> {
  const child = spawn(program, ["exec", ...inside(container), "sh", "-c", REST, "sh", place, String(start), String(size - start)], { env: childEnv(), stdio: ["ignore", "pipe", "ignore"] });
  const problem = new Promise<Error | undefined>((resolve) => child.on("error", resolve).on("close", (code) => resolve(code ? new Error(`docker ended with ${code}`) : undefined)));
  try {
    for await (const part of child.stdout) yield part as Buffer;
  } finally {
    child.kill();
  }
  const failed = await problem;
  if (failed) throw failed;
}
