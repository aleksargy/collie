// The chats of all projects: reads the list again and again, and sorts it for the pane.

import * as fs from "node:fs";
import * as path from "node:path";
import { nameOf, type Agent } from "./agents.ts";
import { listAgents } from "./claude.ts";
import { canArchive, isArchived, lastOf, step } from "./ledger.ts";
import type { OldChat } from "./pane.ts";
import type { Parts } from "./parts.ts";
import { projectOf } from "./projects.ts";
import { isBlank, toRow, type Row } from "./rows.ts";
import { lastWordIn, titleIn } from "./transcripts.ts";

/** One failed reading shouldn't empty the list. */
const HICCUP_MS = 30_000;
/** How many chats that aren't running any more Collie looks for in a project. */
const MOST_OLD = 100;
const DAY_MS = 24 * 60 * 60_000;

export class Chats {
  /** Those of projects on the list. */
  rows: Row[] = [];
  /** Those in the archive that are still running. */
  archived: Row[] = [];
  /** Those of projects that aren't listed. */
  elsewhere: Row[] = [];
  /** Also those that nobody has written in yet. */
  all: Row[] = [];
  /** How the last reading went. */
  status: "ok" | "noClaude" | "error" = "ok";
  /** False while nobody could read the list. */
  isKnown = true;
  private readonly collie: Pick<Parts, "log" | "settings" | "shared" | "containers" | "claudeCode" | "one" | "projectList" | "docker" | "redraw">;
  /** The titles of old chats, by file and time. */
  private readonly oldTitles = new Map<string, string>();
  private lastProblem = "";

  constructor(collie: Chats["collie"]) {
    this.collie = collie;
  }

  /** Reads the list, unless that was done less than `every` milliseconds ago, by this window or another. */
  async read(every: number): Promise<void> {
    const age = () => Date.now() - (this.collie.shared.state()?.polledAt ?? 0);
    const status = age() > every ? await this.poll() : "ok";
    const isRecent = age() < HICCUP_MS;
    this.status = status === "error" && isRecent ? "ok" : (status ?? this.status);
    this.isKnown = status === "ok" || status === undefined || (status === "error" && isRecent);
    this.sort();
  }

  /** Undefined when another window is already asking. */
  private async poll(): Promise<"ok" | "noClaude" | "error" | undefined> {
    const { shared, containers, claudeCode, log } = this.collie;
    const claude = claudeCode.find();
    if (!claude) {
      this.problem("Can't find claude. Looked in the PATH, the usual folders and the Claude Code extension.");
      return "noClaude";
    }
    let status: "ok" | "error" | undefined;
    await shared.locked(async () => {
      try {
        const docker = this.collie.docker();
        const [here, inside] = await Promise.all([listAgents(claude), docker ? containers.list(docker, Date.now()) : []]);
        const state = step(shared.state(), [...here, ...inside], Date.now());
        shared.writeState(state);
        shared.tidy(Date.now(), state.entries);
        if (this.lastProblem !== "") log.info("Working again.");
        this.lastProblem = "";
        status = "ok";
      } catch (e) {
        this.problem(`${claude}: ${(e as Error).message}`);
        status = "error";
      }
    });
    return status;
  }

  private problem(text: string): void {
    if (text !== this.lastProblem) this.collie.log.error(text);
    this.lastProblem = text;
  }

  /** Sorts what was read last. */
  sort(): void {
    const { shared, projectList } = this.collie;
    const entries = this.isKnown ? (shared.state()?.entries ?? {}) : {};
    this.all = Object.entries(entries).map(([key, e]) => {
      const row = toRow(key, e, shared.seenAt(key), this.transcriptOf(e.agent));
      return { ...row, at: lastOf(row.at, shared.moveOf(nameOf(e.agent))) };
    });
    const listed = projectList.roots;
    const started = this.all.filter((r) => !isBlank(r));
    const own = started.filter((r) => listed.includes(r.root));
    this.elsewhere = started.filter((r) => !listed.includes(r.root));
    this.archived = own.filter((r) => canArchive(r.entry) && this.isArchived(nameOf(r.entry.agent), r.at));
    this.rows = own.filter((r) => !this.archived.includes(r));
  }

  /** Those of the projects on the list. */
  get shown(): Row[] {
    return [...this.rows, ...this.archived];
  }

  /** Also those of projects that aren't listed. */
  get known(): Row[] {
    return [...this.shown, ...this.elsewhere];
  }

  /** `name` is as in `nameOf`. */
  named(name: string): Row | undefined {
    return this.known.find((r) => nameOf(r.entry.agent) === name);
  }

  /** The person has looked at them, so that they finished is no longer news. */
  see(rows: Row[]): void {
    for (const r of rows) this.collie.shared.markSeen(r.key, Date.now());
    this.collie.redraw();
  }

  // The archive

  private isArchived(name: string, at: number): boolean {
    const { archiveAfter } = this.collie.settings;
    return isArchived(at, this.collie.shared.moveOf(name), archiveAfter ? Date.now() - archiveAfter * DAY_MS : 0);
  }

  /** `name` is as in `nameOf`. Names that Collie doesn't know are ignored, and so is a chat that is at work. */
  archive(root: string, name: string, into: boolean): void {
    const row = this.named(name);
    if (row ? !canArchive(row.entry) : !this.has(root, name)) return;
    this.collie.shared.move(name, { into, at: Date.now() });
    this.collie.redraw();
  }

  // Those that aren't running any more

  old(roots: string[]): OldChat[] {
    const { one, shared } = this.collie;
    const running = new Set(this.shown.map((r) => r.entry.agent.sessionId));
    return roots.flatMap((root) => {
      const found: OldChat[] = [];
      for (const session of one.chatsIn(root)) {
        if (running.has(session)) continue;
        const file = this.fileOf(root, session);
        const key = `${file} ${fs.statSync(file, { throwIfNoEntry: false })?.size}`;
        const title = this.oldTitles.get(key) ?? titleIn(file);
        this.oldTitles.set(key, title);
        const at = lastOf(lastWordIn(file) ?? 0, shared.moveOf(session));
        if (title) found.push({ root, session, title, at, isArchived: this.isArchived(session, at) });
        if (found.length === MOST_OLD) break;
      }
      return found;
    });
  }

  has(root: string, session: string): boolean {
    return [...this.collie.one.chatsIn(root)].includes(session);
  }

  /** What Claude Code writes down of a chat. */
  fileOf(root: string, session: string): string {
    return path.join(this.collie.one.chatsOf(root), `${session}.jsonl`);
  }

  /** Collie keeps copies of the chats in containers. */
  transcriptOf({ container, cwd, sessionId }: Agent): string | undefined {
    return container && this.fileOf(projectOf(cwd).root, sessionId ?? "");
  }
}
