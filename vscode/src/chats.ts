// The chats of all projects: reads the list again and again, and sorts it for the pane.

import * as path from "node:path";
import { activityOf, EXTENSION, isInterrupted, keyOf, nameOf, OWN, type Agent } from "./agents.ts";
import { listAgents } from "./claude.ts";
import { helpersOf } from "./helpers.ts";
import { withDetails } from "./host.ts";
import { canArchive, isArchived, isOpened, lastOf, step, toLookUp, type Move } from "./ledger.ts";
import type { OldChat } from "./pane.ts";
import type { Parts } from "./parts.ts";
import { projectOf, transcriptOf } from "./projects.ts";
import { isBlank, toRow, type Row } from "./rows.ts";
import { SharedMap } from "./sharedMap.ts";
import { Tasks } from "./tasks.ts";
import { endingIn, isFromExtension, lastWordIn, titleIn, type Ending } from "./transcripts.ts";

/** One failed reading shouldn't empty the list. */
const HICCUP_MS = 30_000;
/** How many chats that aren't running any more Collie looks for in a project. */
const MOST_OLD = 500;
/** To read them all can take a second. Claude Code's chat runs in the same process, so it gets a turn after so long. */
const TURN_MS = 15;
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
  private readonly collie: Pick<Parts, "log" | "settings" | "shared" | "containers" | "claudeCode" | "one" | "projectList" | "runs" | "handoffs" | "answers" | "docker" | "draw" | "redraw">;
  /** What Collie found in the folders of the projects, running or not. */
  private readonly inFolders = new Map<string, Omit<OldChat, "isArchived">[]>();
  private isReadingFolders = false;
  /** Who went into the archive and came out. */
  private moves = new Map<string, Move>();
  /** The first time that this window read the list. */
  private openedAt: number | undefined;
  private lastProblem = "";
  private readonly tasks: Tasks;
  /** Commands that go on for ever, as the person has said. */
  private readonly endless: SharedMap<{ at: number }>;
  /** When the person last opened a chat from one of Collie's lists. By name, as in `nameOf`. */
  private readonly looks: SharedMap<{ at: number }>;

  constructor(collie: Chats["collie"]) {
    this.collie = collie;
    this.endless = new SharedMap(path.join(collie.shared.dir, "endless.json"), ({ at }, now) => now - at > DAY_MS);
    this.looks = new SharedMap(path.join(collie.shared.dir, "looks.json"), ({ at }, now) => now - at > DAY_MS);
    this.tasks = new Tasks((id) => this.endless.get(id) !== undefined);
  }

  /** Reads the list, unless that was done less than `every` milliseconds ago, by this window or another. */
  async read(every: number): Promise<void> {
    const age = () => Date.now() - this.readAt;
    const status = age() > every ? await this.poll() : "ok";
    const isRecent = age() < HICCUP_MS;
    this.status = status === "error" && isRecent ? "ok" : (status ?? this.status);
    this.isKnown = status === "ok" || status === undefined || (status === "error" && isRecent);
    this.sort();
  }

  /** When Claude Code last said what the chats are doing. */
  get readAt(): number {
    return this.collie.shared.state()?.polledAt ?? 0;
  }

  /** All that Claude Code knew then, also those that Collie doesn't show. */
  get agents(): Agent[] {
    return Object.values(this.collie.shared.state()?.entries ?? {}).map((e) => e.agent);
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
        const before = shared.state();
        const all = [...here.map((a) => withDetails(a)), ...inside, ...this.collie.runs.agents()].map((a) => this.withOwner(a));
        const agents = await Promise.all(all.map((a) => this.withOthers(a, before?.entries[keyOf(a)]?.agent)));
        const endings = await this.endingsOf(toLookUp(before, agents), docker);
        const now = Date.now();
        const state = step(before, agents, now, endings, (this.openedAt ??= now));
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

  /** Claude Code doesn't know which chats are Collie's. Once someone goes on with one in the chat, it is no longer. */
  private withOwner(agent: Agent): Agent {
    return agent.entrypoint !== EXTENSION && this.collie.runs.get(agent.sessionId) ? { ...agent, entrypoint: OWN } : agent;
  }

  /** With what else goes on for the chat: who helps it while it is at work, and what it waits for after that. */
  private async withOthers(agent: Agent, was: Agent | undefined): Promise<Agent> {
    return activityOf(agent) === "working" ? this.withHelpers(agent, was) : this.withTasks(agent, was);
  }

  private async withHelpers(agent: Agent, was: Agent | undefined): Promise<Agent> {
    // Collie knows itself which of its own are at work.
    if ((agent.pid === undefined && agent.entrypoint !== OWN) || (agent.container && !this.collie.docker())) return agent;
    const helpers = await helpersOf(agent).catch((e: Error) => {
      this.collie.log.warn(`Who works for “${agent.name}”: ${e.message}`);
      return was?.helpers ?? [];
    });
    return helpers.length ? { ...agent, helpers } : agent;
  }

  /** A chat whose answer is there can still wait for a command. */
  private async withTasks(agent: Agent, was: Agent | undefined): Promise<Agent> {
    if (agent.kind !== "interactive" || agent.pid === undefined || agent.entrypoint === OWN || activityOf(agent) !== "resting") return agent;
    if (agent.container && !this.collie.docker()) return agent;
    const tasks = await this.tasks.of(agent).catch((e: Error) => {
      this.collie.log.warn(`What “${agent.name}” waits for: ${e.message}`);
      return was?.tasks ?? [];
    });
    return tasks.length ? { ...agent, tasks } : agent;
  }

  /** The person says that what the chat waits for goes on for ever, like a server. */
  stopWaiting(name: string): void {
    for (const { id } of this.named(name)?.entry.agent.tasks ?? []) this.endless.set(id, { at: Date.now() });
  }

  /** By key, for those where Collie can tell. */
  private async endingsOf(agents: Agent[], docker: string | undefined): Promise<Map<string, Ending>> {
    const { containers, settings } = this.collie;
    const endings = new Map<string, Ending>();
    for (const agent of agents) {
      const { container, sessionId = "" } = agent;
      let ending: Ending | undefined;
      if (!container) ending = endingIn(transcriptOf(agent));
      else if (docker) ending = await containers.endingOf(docker, container, sessionId);
      else if (settings.looksInContainers) ending = { outcome: "unknown", at: Date.now() }; // docker is being updated, for example
      if (ending) endings.set(keyOf(agent), ending);
    }
    return endings;
  }

  private problem(text: string): void {
    if (text !== this.lastProblem) this.collie.log.error(text);
    this.lastProblem = text;
  }

  /** Sorts what was read last. */
  sort(): void {
    const { shared, projectList } = this.collie;
    const entries = this.isKnown ? (shared.state()?.entries ?? {}) : {};
    this.moves = shared.moves();
    // The chat that reviews another one's work shows with that one.
    const own = Object.entries(entries).filter(([, e]) => !this.collie.runs.get(e.agent.sessionId)?.reviews);
    this.all = own.map(([key, e]) => {
      const seen = shared.seen(key);
      const row = toRow(key, e, seen, this.transcriptOf(e.agent));
      const bucket = this.bucketOf(row);
      return { ...row, bucket, at: lastOf(row.at, this.moves.get(nameOf(e.agent))), isOpened: bucket === "quiet" && isOpened(e, seen, Date.now()) };
    });
    const listed = projectList.roots;
    const started = this.all.filter((r) => !isBlank(r));
    const mine = started.filter((r) => listed.includes(r.root));
    // Someone closed that other window themselves.
    this.elsewhere = started.filter((r) => !listed.includes(r.root) && !isInterrupted(r.entry.agent));
    this.archived = mine.filter((r) => canArchive(r.entry) && this.isArchived(nameOf(r.entry.agent), r.at));
    this.rows = mine.filter((r) => !this.archived.includes(r));
  }

  /** While a fresh chat looks at its work, a chat isn't done. With notes that it doesn't have yet, it is the person's turn. */
  private bucketOf({ bucket, entry }: Row): Row["bucket"] {
    if (bucket === "needs" && this.collie.answers.isAnswered(entry.agent.sessionId)) return "working";
    if (bucket !== "finished" && bucket !== "quiet") return bucket;
    const { now, notes } = this.collie.handoffs.of(entry.agent.sessionId) ?? {};
    return now === "review" ? "working" : notes ? "finished" : bucket;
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

  /** The person has looked at them, so that they finished is no longer news. If they are done with them, that also ends their time in the Inbox. */
  see(rows: Row[], isDone = false): void {
    for (const r of rows) this.collie.shared.markSeen(r.key, { at: Date.now(), isDone });
    this.collie.redraw();
  }

  lookAt(name: string): void {
    this.looks.set(name, { at: Date.now() });
  }

  /** By name. Without those that were more than a day ago. */
  get lookedAt(): (name: string) => number | undefined {
    const all = this.looks.all; // reads the file only once for all of them
    return (name) => all.get(name)?.at;
  }

  // The archive

  private isArchived(name: string, at: number): boolean {
    const { archiveAfter } = this.collie.settings;
    return isArchived(at, this.moves.get(name), archiveAfter ? Date.now() - archiveAfter * DAY_MS : 0);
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
    const running = new Set(this.shown.map((r) => r.entry.agent.sessionId));
    return roots.flatMap((root) => this.inFolders.get(root) ?? []).filter((c) => !running.has(c.session)).map((c) => {
      const at = lastOf(c.at, this.moves.get(c.session));
      return { ...c, at, isArchived: this.isArchived(c.session, at) };
    });
  }

  /** Looks for them, and draws again if that took a while. */
  async readFolders(roots: string[]): Promise<void> {
    if (this.isReadingFolders) return;
    this.isReadingFolders = true;
    let [start, isLong] = [Date.now(), false];
    try {
      for (const root of roots) {
        const found: Omit<OldChat, "isArchived">[] = [];
        for (const session of this.collie.one.chatsIn(root)) {
          const file = this.fileOf(root, session);
          const title = titleIn(file);
          if (title) found.push({ root, session, title, at: lastWordIn(file) ?? 0 });
          if (found.length === MOST_OLD) break;
          if (Date.now() - start < TURN_MS) continue;
          await new Promise(setImmediate);
          [start, isLong] = [Date.now(), true];
        }
        this.inFolders.set(root, found);
      }
    } finally {
      this.isReadingFolders = false;
    }
    if (isLong) this.collie.draw();
  }

  has(root: string, session: string): boolean {
    return path.basename(session) === session && (isFromExtension(this.fileOf(root, session)) || this.collie.one.isOwn(session));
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
