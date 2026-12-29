// Starts chats in any project while the person stays where they are, and hands work from one chat to the next: one builds,
// a fresh one reviews, and the first one fixes what that found. How a task moves on is in steps.ts.

import * as fs from "node:fs/promises";
import * as path from "node:path";
import * as vscode from "vscode";
import { nextWork, sendOnText, stepOfChat } from "./course.ts";
import { complain, inform } from "./messages.ts";
import type { Parts } from "./parts.ts";
import { defaultConfigDir, projectOf, transcriptOf } from "./projects.ts";
import type { Row } from "./rows.ts";
import { readerArgs, type End } from "./runs.ts";
import { SharedMap } from "./sharedMap.ts";
import { fixText, NOTES_SCHEMA, nextStage, readNotes, reviewText, type Handoff, type Note, type Past } from "./steps.ts";
import { conversationIn, skillIn } from "./transcripts.ts";

const KEEP_MS = 30 * 24 * 60 * 60_000;
/** The ways to work that Claude Code's extension can start a chat with, besides asking for everything. */
const MODES = ["acceptEdits", "plan", "auto", "dontAsk"];
/** Of what the person said in a chat, so much goes to the one that reviews it. */
const LAST_WORDS = 5;

export class Handoffs {
  private readonly collie: Parts;
  /** By the id of the chat that builds. */
  private readonly saved: SharedMap<Handoff>;
  /** Why a chat that Collie ran couldn't go on. */
  private readonly problems = new Map<string, string>();

  constructor(collie: Parts) {
    this.collie = collie;
    this.saved = new SharedMap(path.join(collie.shared.dir, "handoffs.json"), ({ since }, now) => now - since > KEEP_MS);
  }

  of(session: string | undefined): Handoff | undefined {
    return this.saved.get(session);
  }

  /** Goes on to the next stage. */
  private enter(session: string, now: Handoff["now"], change: { past?: Past; reviewer?: Handoff["reviewer"]; notes?: Handoff["notes"] } = {}): void {
    const { past, ...rest } = change;
    const { root, wantsReview, past: before } = this.of(session)!;
    this.saved.set(session, { root, wantsReview, now, since: Date.now(), past: [...before, ...(past ? [past] : [])], ...rest });
    this.collie.redraw();
  }

  // Chats that Collie runs

  /** A new chat. Undefined if it couldn't start, and then the person knows why. */
  start(root: string, text: string, title?: string): Promise<string | undefined> {
    return this.run(root, text, undefined, title);
  }

  /** `chat` is one that goes on. */
  private async run(root: string, text: string, chat?: { session: string; title: string }, title?: string): Promise<string | undefined> {
    const { runs, stage } = this.collie;
    const where = await stage.commandFor(root);
    if (!where) return undefined;
    const mode = vscode.workspace.getConfiguration("claudeCode").get<string>("initialPermissionMode", "");
    const args = ["--permission-prompt-tool=stdio", ...(MODES.includes(mode) ? [`--permission-mode=${mode}`] : [])];
    const run = runs.start(where.command, { root, text, container: where.container, args, chat, ...(title === undefined ? {} : { title }) });
    void run.ended.then((end) => this.ended(root, run.session, end));
    this.collie.lookAgain();
    return run.session;
  }

  private ended(root: string, session: string, { problem }: End): void {
    this.problems.delete(session);
    if (!problem) return;
    const why = problem.split("\n")[0]!;
    this.collie.log.warn(`Claude Code couldn't go on with ${session}: ${why}`);
    this.problems.set(session, why);
    // What is on the list gets a notification anyway.
    const isListed = this.collie.chats.rows.some((r) => r.entry.agent.sessionId === session);
    if (!isListed) void complain(`${projectOf(root).name}: Claude Code couldn't go on. ${why}`);
  }

  problemOf(session: string | undefined): string | undefined {
    return session === undefined ? undefined : this.problems.get(session);
  }

  /** Tells the chat something. If it is open in Claude Code's chat, it goes into the box there, and the person sends it. */
  async tell(row: Row, text: string): Promise<boolean> {
    const { chatPane, navigation, runs } = this.collie;
    const { pid, sessionId = "" } = row.entry.agent;
    if (runs.isAtWork(sessionId)) {
      void inform(`“${row.title}” is still at work. Try again when Claude is done.`);
      return false;
    }
    // Two programs with the same chat would each know only half of it.
    if (pid === undefined) return (await this.run(row.root, text, { session: sessionId, title: row.title })) !== undefined;
    await navigation.open(row);
    const isThere = () => chatPane.session === sessionId;
    if (isThere() && (await chatPane.write(text, false, isThere))) return true;
    await vscode.env.clipboard.writeText(text);
    void inform(`Collie can't write to “${row.title}”, because it doesn't run in the chat on the right. The text is copied, so that you can paste it.`);
    return false;
  }

  // Along the course

  /** The skill that a chat ran last, and when. */
  skillOf(row: Row) {
    return skillIn(this.collie.chats.transcriptOf(row.entry.agent) ?? transcriptOf(row.entry.agent));
  }

  /**
   * Sends a chat on to the next step: from the spec to the build, on to the review and to the pull request. If the person
   * has a skill for that step, the chat gets its command. If not, it gets plain words, and a fresh chat does the review.
   */
  async sendOn(row: Row): Promise<boolean> {
    const work = stepOfChat(this.skillOf(row), this.of(row.entry.agent.sessionId));
    const to = work && nextWork(work);
    if (!to) return false;
    // What chats of this project ran lately is what works there: a skill of the person's account has a longer name.
    const used = this.collie.chats.all.filter((r) => r.root === row.root).sort((a, b) => b.at - a.at).flatMap((r) => this.skillOf(r) ?? []).filter((s) => !s.isWords).map((s) => s.name);
    const text = sendOnText(to, used, await skillsIn(row.root));
    if (text !== undefined) return this.tell(row, text);
    await this.review(row);
    return true;
  }

  /** The one that is at work for this chat: a fresh one that reviews it, or the chat itself. Undefined if Collie can't stop it. */
  atWorkFor(session: string | undefined): string | undefined {
    const { now, reviewer } = this.of(session) ?? {};
    const id = now === "review" ? reviewer?.session : session;
    return this.collie.runs.isAtWork(id) ? id : undefined;
  }

  // From one stage to the next

  /** Called after each reading. */
  async follow(): Promise<void> {
    const { chats, shared, work } = this.collie;
    const windows = this.collie.windows.all().map((w) => w.pid);
    for (const [session, handoff] of this.saved.all) {
      const { now, since, notes, reviewer, past } = handoff;
      // VS Code was closed, and the reviewer went with it.
      if (now === "review" && reviewer && !windows.includes(reviewer.window)) this.enter(session, "done");
      if (now !== "build" && now !== "fix") continue;
      const row = chats.all.find((r) => r.entry.agent.sessionId === session);
      if (!row || row.entry.failed) continue;
      const done = work.doneBy(row.key);
      const next = nextStage(handoff, row.entry, done);
      if (!next || !shared.claim(`${row.key}-${now}`, since)) continue; // another window is at it
      if (next === "review") void this.review(row).catch((e) => this.collie.failed(e));
      else if (now === "build" || notes) this.enter(session, "done");
      else this.enter(session, "done", { past: { what: "fixed", at: row.entry.since!, notes: past.findLast((p) => p.what === "reviewed")?.notes ?? 0 } });
    }
  }

  /** Whether a fresh chat should look at this one once Claude is done with what it does now. */
  async planReview(row: Row, isWanted: boolean): Promise<void> {
    const session = row.entry.agent.sessionId;
    const { now, past = [] } = this.of(session) ?? {};
    if (!session || now === "review" || now === "fix") return;
    // It got done while the person was still choosing.
    if (isWanted && (row.bucket === "finished" || row.bucket === "quiet")) return this.review(row);
    this.saved.set(session, { root: row.root, now: isWanted ? "build" : "done", since: Date.now(), wantsReview: isWanted, past });
    this.collie.redraw();
  }

  /** Has a fresh chat look at what this one did. */
  async review(row: Row): Promise<void> {
    const { chats, notifications, runs, stage, work } = this.collie;
    const { root, key, title, entry } = row;
    const session = entry.agent.sessionId;
    if (!session || this.of(session)?.now === "review") return;
    await work.lookAt(row);
    const [changes, done] = [work.changesOf(key), work.doneBy(key)];
    if (!done) return void inform(`“${title}” hasn't changed any files, so there is nothing to review.`);
    if (!this.of(session)) this.saved.set(session, { root, now: "build", since: 0, wantsReview: true, past: [] });
    this.enter(session, "review", { reviewer: { window: process.pid }, past: { what: "built", at: entry.since ?? row.at, done } });

    const where = await stage.commandFor(root).catch((e: Error) => void complain(e.message));
    if (!where) return this.enter(session, "done");
    const task = conversationIn(chats.transcriptOf(entry.agent) ?? chats.fileOf(root, session), 200).filter((s) => s.who === "person").map((s) => s.text);
    const files = changes.map((c) => ({ file: path.relative(root, c.file), done: c.count }));
    const run = runs.start(where.command, { root, text: reviewText(task.slice(-LAST_WORDS), files), reviews: session, title: `Review: ${title}`, container: where.container, args: readerArgs(NOTES_SCHEMA) });
    this.enter(session, "review", { reviewer: { window: process.pid, session: run.session } });
    const { answer, problem, isStopped } = await run.ended;

    if (isStopped) return this.enter(session, "done");
    const notes = readNotes(answer);
    const past: Past = { what: "reviewed", at: Date.now(), notes: notes?.length ?? 0 };
    if (!notes) {
      void complain(`The review of “${title}” didn't work. ${problem ?? ""}`.trim());
      return this.enter(session, "done");
    }
    this.enter(session, notes.length ? "fix" : "done", { past, ...(notes.length ? { notes } : {}) });
    const now = chats.all.find((r) => r.entry.agent.sessionId === session) ?? row;
    // As long as nobody has the chat open, it can go on by itself.
    if (notes.length && now.entry.agent.pid === undefined && (await this.handOver(session))) return;
    await notifications.sayReviewed(now);
  }

  /** The notes that the chat doesn't have yet. From now on they are no longer waiting for it. */
  takeNotes(session: string): Note[] {
    const { notes = [] } = this.of(session) ?? {};
    if (notes.length) this.enter(session, "done");
    return notes;
  }

  /** Gives the notes of the review to the chat that built it. */
  async handOver(session: string): Promise<boolean> {
    const { notes } = this.of(session) ?? {};
    const row = this.collie.chats.all.find((r) => r.entry.agent.sessionId === session);
    if (!notes || !row || !(await this.tell(row, fixText(notes)))) return false;
    this.enter(session, "fix");
    return true;
  }
}

/** The names of the skills and commands in a project's folder, and of the person's own for all projects. */
async function skillsIn(root: string): Promise<string[]> {
  const names = async (dir: string, isFile: boolean) => {
    const all = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
    return all.filter((e) => (isFile ? e.isFile() && e.name.endsWith(".md") : e.isDirectory() && e.name !== "synced")).map((e) => e.name.replace(/\.md$/, ""));
  };
  const places = [path.join(root, ".claude"), defaultConfigDir()];
  return (await Promise.all(places.flatMap((dir) => [names(path.join(dir, "skills"), false), names(path.join(dir, "commands"), true)]))).flat();
}
