// What changed in how the person works: skills, rules and checks, in every project and on claude.ai. Collie looks at the files
// themselves again and again, and keeps each text that it finds, because git often ignores them. The projects' records say why
// something changed. Nothing here changes a file: to undo something, the person asks Claude.

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { promisify } from "node:util";
import * as vscode from "vscode";
import { nameOf } from "./agents.ts";
import { closeLists } from "./changedFiles.ts";
import { goToFiles } from "./filesColumn.ts";
import { ACCOUNT, ALL, filesIn, guidesForAll, guidesOf, guidesOfAccount, ownRepositoriesIn, readGuide, saidIn, type Guide, type Read } from "./guides.ts";
import { inform } from "./messages.ts";
import { dayOf, listed, plural } from "./monthWords.ts";
import type { Parts } from "./parts.ts";
import { branchOf } from "./projectFolders.ts";
import { defaultConfigDir, isInside, projectOf } from "./projects.ts";
import { SharedMap } from "./sharedMap.ts";
import { fileOf, pairsOf, sharedBy, shiftedOf, shiftLinesOf, shownPath, type OldFile, type Pair, type ShiftFacts, type ShiftLine } from "./shiftLines.ts";
import type { Change } from "./trials.ts";
import { lookedAt, textsIn, type Kept, type Seen } from "./versions.ts";

const run = promisify(execFile);

const EVERY_MS = 20_000;
/** Asking git for the finished pull requests takes longer, and there are few new ones. */
const RESULTS_MS = 10 * 60_000;
/** VS Code has enough to do when it starts. */
const FIRST_MS = 30_000;
/** The chat that changes a file writes it down a moment later. After this, nobody asks any more. */
const AUTHOR_MS = 10 * 60_000;
const DAY_MS = 24 * 60 * 60_000;
/** Addresses of files as they were at some time. */
const VERSION = "collie-version";

export class History implements vscode.Disposable {
  private readonly collie: Parts;
  private readonly kept: SharedMap<Kept>;
  /** The folder with the texts. Each is there once, and its name comes from what is in it. */
  private readonly dir: string;
  private readonly provider: vscode.Disposable;
  /** The files that haven't changed since the last look needn't be read again. */
  private readonly reads = new Map<string, { mark: string; read: Read }>();
  private readonly texts = new Map<string, string>();
  private readonly startedAt = Date.now();
  /** By where they are. */
  private oldFiles = new Map<string, OldFile[]>();
  private facts: ShiftFacts | undefined;
  private lines: ShiftLine[] = [];
  private results: ShiftFacts["results"];
  private lookedAt = 0;
  private askedAt = 0;
  private tidiedAt = 0;
  private isBusy = false;

  constructor(collie: Parts) {
    this.collie = collie;
    this.dir = path.join(collie.shared.dir, "versions");
    this.kept = new SharedMap(path.join(collie.shared.dir, "guides.json"), () => false);
    this.provider = vscode.workspace.registerTextDocumentContentProvider(VERSION, { provideTextDocumentContent: ({ query }) => this.textOf(query) });
    // VS Code brought these back, and Collie may not have the texts any more.
    void closeLists((left) => left.length > 0 && left.every((uri) => uri.startsWith(`${VERSION}:`)));
  }

  dispose(): void {
    this.provider.dispose();
  }

  /** For the Lessons tab. */
  get list(): ShiftLine[] {
    return this.lines;
  }

  /** Called after each reading of the list. */
  look(now = Date.now()): void {
    if (!this.collie.stage.isHere || this.isBusy || now - this.lookedAt < EVERY_MS) return;
    this.isBusy = true;
    this.lookAtAll(now)
      .catch((e: Error) => this.collie.log.error(e))
      .finally(() => {
        this.isBusy = false;
        this.lookedAt = Date.now();
      });
  }

  private async lookAtAll(now: number): Promise<void> {
    const { roots } = this.collie.projectList;
    for (const place of [...roots, ALL, ACCOUNT]) await this.lookAt(place, now);
    await this.findAuthors(roots, now);
    await this.readOldFiles();
    this.count(); // what is in the files counts for the list, and not how many pull requests there are
    if (now - this.startedAt < FIRST_MS || now - this.askedAt < RESULTS_MS) return;
    this.askedAt = now;
    if (this.lines.length) this.results = await this.collie.months.lately();
    this.count();
    if (now - this.tidiedAt > DAY_MS) this.tidy(now);
  }

  /** Compares the files with how they were at the last look. */
  private async lookAt(place: string, now: number): Promise<void> {
    const isProject = place !== ALL && place !== ACCOUNT;
    const guides = await (isProject ? guidesOf(place) : place === ALL ? guidesForAll(defaultConfigDir()) : guidesOfAccount(defaultConfigDir()));
    // Without a single one of the account, Claude Code is about to get them again, or nobody is signed in.
    if (!guides || (place === ACCOUNT && !guides.length)) return;
    const kept = this.kept.get(place);
    const found = await Promise.all(guides.map((g) => this.read(g)));
    const repositories = isProject ? await ownRepositoriesIn(place) : [];
    const branch = (await Promise.all(repositories.map(branchOf))).join("\n");
    // Pictures and the like have no text.
    const texts = found.filter((f) => f.text !== undefined || kept?.known[f.id]);
    const isSame = kept !== undefined && kept.branch === branch && texts.length === Object.keys(kept.known).length && texts.every((f) => f.text === undefined || f.text === kept.known[f.id]?.text);
    if (isSame) return;
    // What git brought from another branch is no change in how the person works.
    const tracked = kept && kept.branch !== branch ? await trackedIn(place, repositories) : undefined;
    this.kept.set(place, lookedAt(kept, found, branch, now, (id) => tracked?.has(id) ?? false));
  }

  private async read(guide: Guide): Promise<Read> {
    const { mtimeMs, ctimeMs, size } = (await fs.promises.stat(guide.file).catch(() => undefined)) ?? {};
    const mark = `${mtimeMs} ${ctimeMs} ${size} ${guide.id}`;
    const known = this.reads.get(guide.file);
    if (known?.mark === mark) return { ...known.read, ...guide };
    const read = await readGuide(guide);
    const named = { ...read, text: read.text === undefined ? undefined : this.keep(read.text) };
    if (mtimeMs !== undefined) this.reads.set(guide.file, { mark, read: named });
    return named;
  }

  // The texts

  /** Returns its name. */
  private keep(text: string): string {
    const name = createHash("sha256").update(text).digest("hex").slice(0, 20);
    const file = path.join(this.dir, name);
    if (!fs.existsSync(file)) {
      fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 });
      fs.writeFileSync(`${file}.tmp`, text, { mode: 0o600 });
      fs.renameSync(`${file}.tmp`, file);
    }
    return name;
  }

  private textOf(name: string): string {
    let text = this.texts.get(name);
    if (text === undefined && /^[0-9a-f]+$/.test(name)) {
      try {
        text = fs.readFileSync(path.join(this.dir, name), "utf8");
        this.texts.set(name, text);
      } catch {} // someone has deleted it
    }
    return text ?? "";
  }

  /** Those that nobody can ask for any more go. */
  private tidy(now: number): void {
    this.tidiedAt = now;
    const needed = new Set([...[...this.kept.all.values()].flatMap(textsIn), ...[...this.oldFiles.values()].flat().map((o) => o.text)]);
    for (const name of fs.existsSync(this.dir) ? fs.readdirSync(this.dir) : []) if (!needed.has(name)) fs.rmSync(path.join(this.dir, name), { force: true });
    this.reads.clear(); // so that a text is written again if it comes back
    this.texts.clear();
  }

  // Who did it, and why

  /** Looks for the chat behind what is new. */
  private async findAuthors(roots: string[], now: number): Promise<void> {
    for (const root of roots) {
      const kept = this.kept.get(root);
      const last = kept?.seen.at(-1);
      if (!last || last.chat || now - last.last > AUTHOR_MS) continue;
      const chat = await this.authorOf(root, last);
      if (chat) this.kept.set(root, { ...kept!, seen: [...kept!.seen.slice(0, -1), { ...last, chat }] });
    }
  }

  private async authorOf(root: string, { at, steps }: Seen): Promise<Seen["chat"]> {
    for (const { file } of steps.slice(-3)) {
      const author = await this.collie.changedFiles.lastAuthorOf(root, file, at - AUTHOR_MS);
      if (author && author !== "unknown") return { root, name: nameOf(author.agent), title: author.title };
    }
    return undefined;
  }

  /** The files that belong to the records, as they were before each change. */
  private async readOldFiles(): Promise<void> {
    const all = new Map<string, OldFile[]>();
    for (const { records, isEverywhere } of this.collie.months.changes) {
      for (const { root, old } of records) {
        const dir = old === undefined ? undefined : path.resolve(root, old);
        if (!dir || !isInside(dir, root) || dir === root) continue;
        const key = `${dir}\n${isEverywhere ?? false}`;
        if (all.has(key)) continue;
        const copies = await filesIn(dir);
        const files = await Promise.all(copies.map(async (copy): Promise<OldFile[]> => {
          const placed = fileOf(copy, root, isEverywhere ?? false, this.kept.all);
          if (!placed) return [];
          const { text } = await this.read({ id: placed.id, file: path.join(dir, copy) });
          const isKnown = this.kept.get(placed.place)?.known[placed.id] !== undefined;
          return text === undefined ? [] : [{ ...placed, text, now: isKnown ? undefined : (await this.read(placed)).text }];
        })); // prettier-ignore
        all.set(key, files.flat());
      }
    }
    this.oldFiles = all;
  }

  private readonly oldOf = ({ records, isEverywhere }: Change): OldFile[] =>
    records.flatMap(({ root, old }) => (old === undefined ? [] : (this.oldFiles.get(`${path.resolve(root, old)}\n${isEverywhere ?? false}`) ?? [])));

  private count(): void {
    const { projectList, months } = this.collie;
    const places = new Set([...projectList.roots, ALL, ACCOUNT]);
    const kept = new Map([...this.kept.all].filter(([place]) => places.has(place)));
    this.facts = { changes: months.changes, oldOf: this.oldOf, kept, results: this.results, now: Date.now(), nameOf: (root) => projectOf(root).name, textOf: (name) => this.textOf(name) };
    const lines = shiftLinesOf(this.facts);
    const isNew = JSON.stringify(lines) !== JSON.stringify(this.lines);
    this.lines = lines;
    if (isNew) this.collie.draw();
  }

  // What the person sees

  /** The files of a change, each beside what was in it before. */
  async show(id: string): Promise<void> {
    const { facts } = this;
    const all = facts ? shiftedOf(facts) : [];
    const shifted = all.find((s) => s.id === id);
    if (!facts || !shifted) return;
    const { pairs, waiting } = pairsOf(shifted, facts);
    if (!pairs.length) {
      const why = waiting.length ? `On claude.ai, ${listed(waiting)} ${waiting.length === 1 ? "is" : "are"} still as before. Maybe nobody has saved the new version there yet.` : "Collie has no files from before this change.";
      return void inform(why);
    }
    const n = sharedBy(shifted, all, facts);
    const title = `Before and after ${n > 1 ? `${plural(n, "change")} up to` : "the change of"} ${dayOf(shifted.at)}`;
    const uriOf = (pair: Pair, name: string | undefined) => (name === undefined ? undefined : vscode.Uri.from({ scheme: VERSION, path: shownPath(pair, facts.nameOf), query: name }));
    await goToFiles();
    await vscode.commands.executeCommand("vscode.changes", title, pairs.map((p) => [vscode.Uri.file(p.file), uriOf(p, p.before), uriOf(p, p.after)]));
  }
}

/** The ids of the files that git has. */
async function trackedIn(root: string, repositories: string[]): Promise<Set<string>> {
  const all = await Promise.all(repositories.map(async (dir) => {
    const { stdout } = await run("git", ["-C", dir, "ls-files", "-z"], { maxBuffer: 64 * 1024 * 1024 }).catch(() => ({ stdout: "" }));
    const before = dir === root ? "" : `${path.basename(dir)}/`;
    return stdout.split("\0").filter(Boolean).map((f) => before + f);
  })); // prettier-ignore
  return new Set(all.flat());
}
