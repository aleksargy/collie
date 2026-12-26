// Looks at what a chat did once it is done: which tests ran, whether all is there that the person asked for, and what was
// found and never settled. The lines that come of it are in proof.ts, and the points in points.ts.

import * as fs from "node:fs";
import * as path from "node:path";
import * as vscode from "vscode";
import type { Agent } from "./agents.ts";
import { CHECK_SCHEMA, checkText, firstSentence, missingText, readChecked, type Asked, type Checked } from "./check.ts";
import { findMark } from "./marks.ts";
import { complain, inform } from "./messages.ts";
import { HISTORY_MS } from "./pane.ts";
import type { Parts } from "./parts.ts";
import { afterWork, idOf, openOf, sayPoint, settleText, Texts, type Point } from "./points.ts";
import { transcriptOf } from "./projects.ts";
import { ANY_REASON, hasTests, isCode, proofsOf, REASONS, RUN_TESTS, type Proof, type Reason, type Why } from "./proof.ts";
import { FIND_RAN, readRan, type Ran } from "./ran.ts";
import type { Row } from "./rows.ts";
import { readerArgs } from "./runs.ts";
import { SharedMap } from "./sharedMap.ts";
import { run } from "./shell.ts";
import { isFromCollie } from "./steps.ts";
import { conversationIn } from "./transcripts.ts";

const DAY_MS = 24 * 60 * 60_000;
/** A check of a chat that was done longer ago has to be asked for. */
const FRESH_MS = 30 * 60_000;
/** What a chat ran can't be read while its container is stopped. */
const RETRY_MS = 60_000;
/** Of what was said in a chat, so many turns go to the one that checks it. */
const LAST_WORDS = 8;

/** What a fresh chat found out about another one. */
interface Check {
  /** When the chat was done that it is about. */
  about: number;
  at: number;
  /** The window that runs it, as long as it does. */
  window?: number;
  asked?: Asked[];
}

/** That the person sent something back, and why. */
export interface SentBack {
  root: string;
  session: string;
  title: string;
  at: number;
  why?: Reason;
  text: string;
}

interface Seen {
  mark: string;
  at: number;
  /** Undefined if Collie couldn't read it. */
  ran: Ran[] | undefined;
  says: string;
  /** Whether the project has any. */
  hasTests: boolean;
}

/** What the card of a chat says. */
export interface Findings {
  proofs: Proof[];
  /** How Claude itself puts it. */
  says: string;
  /** What the person asked for and isn't there. */
  missing: string[];
}

export class Inspection {
  private readonly collie: Parts;
  /** By the id of the chat that it is about. */
  private readonly checks: SharedMap<Check>;
  private readonly points: SharedMap<Point>;
  private readonly back: SharedMap<SentBack>;
  private readonly seen = new Map<string, Seen>();
  private readonly texts = new Texts();
  private isChecking = false;

  constructor(collie: Parts) {
    this.collie = collie;
    const file = (name: string) => path.join(collie.shared.dir, `${name}.json`);
    const isOlder = (days: number) => ({ at }: { at: number }, now: number) => now - at > days * DAY_MS;
    this.checks = new SharedMap<Check>(file("checks"), isOlder(30));
    this.points = new SharedMap<Point>(file("points"), isOlder(90));
    // The page about a month counts them for the months before too.
    this.back = new SharedMap<SentBack>(file("sentBack"), isOlder(220));
  }

  /** Called after each reading. */
  async look(now = Date.now()): Promise<void> {
    const { chats, log } = this.collie;
    const done = chats.rows.filter((r) => r.bucket === "finished" || r.bucket === "quiet");
    for (const row of done) this.collect(row, now);
    const ready = done.filter((r) => r.bucket === "finished");
    for (const key of this.seen.keys()) if (!ready.some((r) => r.key === key)) this.seen.delete(key);
    for (const row of ready) await this.lookAt(row, now).catch((e: Error) => log.warn(`What “${row.title}” ran: ${e.message}`));
    for (const row of ready) {
      if (this.isChecking || !(await this.wantsCheck(row, now)) || !this.collie.shared.claim(`${row.key}-check`, row.entry.since!)) continue;
      void this.check(row).catch((e) => log.error(e as Error));
    }
  }

  // What the chat left in the code

  /** Notes what the chat left behind, and closes what it was given to settle. */
  private collect({ key, root, title, at, bucket, entry }: Row, now: number): void {
    const session = entry.agent.sessionId;
    if (!session || now - at > HISTORY_MS) return;
    for (const { file, marks = [] } of this.collie.work.changesOf(key)) {
      for (const mark of marks) this.add({ ...mark, root, session, title, file, at });
    }
    const { since = 0 } = entry;
    // The check that comes next tells more than that the chat is done.
    if (bucket === "finished" && this.isDue(session, since)) return;
    for (const [id, p] of this.points.all) if (p.given?.session === session && since > p.given.at) this.points.set(id, afterWork(p, now));
  }

  /** Whether the check of what the chat did last is still to come, or going on. */
  private isDue(session: string, since: number): boolean {
    const check = this.checks.get(session);
    if (check?.window !== undefined) return this.isRunning(check);
    return this.collie.settings.comparesWork && check?.about !== since && Date.now() - since < FRESH_MS;
  }

  private add(point: Point): void {
    const id = idOf(point);
    const known = this.points.get(id);
    // What the person left on purpose stays left. What was settled and is found again wasn't.
    if (!known || (known.settled?.how === "done" && point.at > known.settled.at)) this.points.set(id, point);
  }

  /** The notes of a review that the person takes the work without. */
  private keepNotes(row: Row): void {
    const session = row.entry.agent.sessionId!;
    for (const { text, file, line } of this.collie.handoffs.takeNotes(session)) {
      this.add({ kind: "note", root: row.root, session, title: row.title, text, at: Date.now(), ...(file ? { file: path.resolve(row.root, file) } : {}), ...(line ? { line } : {}) });
    }
  }

  // What it ran, and what it says

  /** Unless nothing has happened in it since the last time. */
  private async lookAt({ key, root, title, entry }: Row, now: number): Promise<void> {
    const { agent, since } = entry;
    const { sessionId = "", container } = agent;
    if (!/^[\w-]+$/.test(sessionId)) return;
    const file = this.fileOf(agent);
    const mark = `${since} ${agent.statusAt} ${fs.statSync(file, { throwIfNoEntry: false })?.size}`;
    const before = this.seen.get(key);
    if (before?.mark === mark && (before.ran || now - before.at < RETRY_MS)) return;
    const says = firstSentence(conversationIn(file).findLast((s) => s.who === "claude" && s.text)?.text ?? "");
    const ran = await run(container, FIND_RAN, [sessionId]).then((out) => readRan(out.toString("utf8").split("\n")), (e: Error) => {
      if (before?.mark !== mark) this.collie.log.warn(`What “${title}” ran: ${e.message}`);
      return undefined;
    });
    const names = fs.existsSync(root) ? fs.readdirSync(root) : [];
    this.seen.set(key, { mark, at: now, says, ran, hasTests: hasTests(names, this.texts.of(path.join(root, "package.json"))) });
  }

  private fileOf(agent: Agent): string {
    return this.collie.chats.transcriptOf(agent) ?? transcriptOf(agent);
  }

  /** What is known about it for its card in the Inbox. Undefined before Collie has looked. */
  of({ key, entry }: Row): Findings | undefined {
    const seen = this.seen.get(key);
    if (!seen) return undefined;
    const { ran, says, hasTests } = seen;
    const session = entry.agent.sessionId;
    const check = this.checks.get(session);
    const isRunning = this.isRunning(check);
    const asked = check?.about === entry.since ? check?.asked : undefined;
    const edits = this.collie.work.changesOf(key).filter((c) => isCode(c.file)).map((c) => Date.parse(c.last));
    const proofs = proofsOf({ changedAt: edits.length ? Math.max(...edits) : undefined, ran, hasTests, handoff: this.collie.handoffs.of(session), asked: isRunning ? "checking" : asked });
    return { proofs, says, missing: isRunning ? [] : (asked ?? []).filter((a) => !a.isThere).map((a) => a.what) };
  }

  // Whether all is there

  private isRunning(check: Check | undefined): boolean {
    return check?.window !== undefined && this.collie.windows.all().some((w) => w.pid === check.window);
  }

  /** Only for a chat that is done and that nobody has looked at yet, and not when little of the plan is left. */
  private async wantsCheck({ key, root, entry }: Row, now: number): Promise<boolean> {
    const { handoffs, meter, settings, stage, work } = this.collie;
    const { agent, failed, since } = entry;
    const check = this.checks.get(agent.sessionId);
    if (!settings.comparesWork || failed || since === undefined || now - since > FRESH_MS || check?.about === since || this.isRunning(check)) return false;
    if (!work.doneBy(key) || meter.plan()?.isNear) return false;
    const handoff = handoffs.of(agent.sessionId);
    // The review comes first, and what it leads to.
    const isThrough = !handoff || handoff.now === "done" || (handoff.now === "build" && !handoff.wantsReview);
    return isThrough && (await stage.isReadyFor(root));
  }

  /** Has a fresh chat compare what the person asked for with what is there. */
  async check(row: Row, isAsked = false): Promise<void> {
    const { log, runs, stage, work } = this.collie;
    const { root, key, title, entry } = row;
    const session = entry.agent.sessionId;
    if (!session || this.isRunning(this.checks.get(session))) return;
    const about = entry.since ?? row.at;
    const save = (more: Partial<Check>) => {
      this.checks.set(session, { about, at: Date.now(), ...more });
      this.collie.draw();
    };
    this.isChecking = true;
    save({ window: process.pid });
    let checked: Checked | undefined;
    try {
      await work.lookAt(row);
      const where = await stage.commandFor(root);
      if (!where) return;
      const said = conversationIn(this.fileOf(entry.agent), 400);
      const own = said.filter((s) => s.who === "person" && !isFromCollie(s.text));
      const files = work.changesOf(key).map((c) => path.relative(root, c.file));
      const open = [...this.points.all].filter(([, p]) => p.source === undefined && !p.settled && (p.given?.session ?? p.session) === session);
      const text = checkText({ asked: own.slice(-LAST_WORDS).map((s) => s.text), said: said.slice(said.lastIndexOf(own.at(-1)!) + 1).filter((s) => s.who === "claude" && s.text).map((s) => s.text), files, open: open.map(([, p]) => p.text) });
      const { answer, problem, isStopped } = await runs.start(where.command, { root, text, reviews: session, title: `Check: ${title}`, container: where.container, args: [...readerArgs(CHECK_SCHEMA), "--model=sonnet"] }).ended;
      checked = readChecked(answer);
      if (!checked && !isStopped) {
        log.warn(`The check of “${title}” gave no answer. ${problem ?? ""}`);
        if (isAsked) void complain(`Claude couldn't compare “${title}” with what you asked for. ${problem ?? ""}`.trim());
      }
      if (!checked) return;
      if (isAsked && !checked.asked.length) void inform(`Claude found nothing to compare: in “${title}”, you didn't ask for anything to be done.`);
      const now = Date.now();
      open.forEach(([id, { given: _, ...point }], i) => this.points.set(id, checked!.settled.includes(i) ? { ...point, settled: { at: now, how: "done" } } : point));
      for (const { text, file } of checked.left) this.add({ kind: "left", root, session, title, text, at: now, ...(file ? { file: path.resolve(root, file) } : {}) });
    } finally {
      this.isChecking = false;
      save(checked ? { asked: checked.asked } : {});
    }
  }

  /** Tells the chat what is missing. */
  async sendMissing(row: Row): Promise<void> {
    const { missing = [] } = this.of(row) ?? {};
    if (missing.length) await this.sendBack(row, missingText(missing), "halfDone");
  }

  async runTests(row: Row): Promise<void> {
    await this.collie.handoffs.tell(row, RUN_TESTS);
  }

  /** Asks the person what should be different, and tells the chat. */
  async askWhatIsWrong(row: Row, why?: Reason): Promise<void> {
    const { missing = [] } = this.of(row) ?? {};
    const { prompt, instead }: Why = why ? REASONS[why] : ANY_REASON;
    const value = why === "halfDone" && missing.length ? `This is missing: ${missing.join("; ")}` : "";
    const text = await vscode.window.showInputBox({ title: `Send “${row.title}” back`, prompt: `${prompt} This goes to the chat.`, value, ignoreFocusOut: true });
    if (text === undefined || !(text.trim() || instead)) return;
    await this.sendBack(row, text.trim() || instead!, why);
  }

  private async sendBack(row: Row, text: string, why?: Reason): Promise<void> {
    if (!(await this.collie.handoffs.tell(row, text))) return;
    const { root, title, entry } = row;
    const at = Date.now();
    this.back.set(`${entry.agent.sessionId}-${at}`, { root, session: entry.agent.sessionId!, title, at, text, ...(why ? { why } : {}) });
  }

  // Points that nobody has settled

  /** Without those of chats that are still at work. */
  open(now = Date.now()): [string, Point][] {
    const busy = new Set(this.collie.chats.rows.filter((r) => r.bucket === "working" || r.bucket === "needs").map((r) => r.entry.agent.sessionId));
    return openOf([...this.points.all].filter(([, p]) => !busy.has(p.session)), (file) => this.texts.of(file), now);
  }

  /** Those that the person left on purpose. */
  get left(): [string, Point][] {
    return [...this.points.all].filter(([, p]) => p.settled?.how === "left").sort(([, a], [, b]) => b.settled!.at - a.settled!.at);
  }

  /** What the person sent back lately, and why. */
  get sentBack(): SentBack[] {
    return [...this.back.all.values()];
  }

  /** Takes the chat's work as it is. What a review found in it stays as a point. */
  accept(row: Row): void {
    this.keepNotes(row);
    this.collie.chats.see([row]);
  }

  /** Has the chat that it is from settle it, or a new one if that chat is long over. */
  async settle(id: string): Promise<void> {
    const point = this.points.get(id);
    if (!point) return;
    const { chats, handoffs } = this.collie;
    const row = chats.rows.find((r) => r.entry.agent.sessionId === point.session);
    const session = row ? (await handoffs.tell(row, settleText(point))) && point.session : await handoffs.start(point.root, settleText(point));
    if (session) this.save(id, { ...point, given: { session, at: Date.now() } });
  }

  /** The person says why that is fine. */
  async leave(id: string): Promise<void> {
    const point = this.points.get(id);
    if (!point) return;
    const why = await vscode.window.showInputBox({ title: `Leave it: ${sayPoint(point)}`, prompt: "Why is that fine? You can leave this empty.", ignoreFocusOut: true });
    if (why !== undefined) this.save(id, { ...point, settled: { at: Date.now(), how: "left", ...(why.trim() ? { why: why.trim() } : {}) } });
  }

  takeBack(id: string): void {
    const { settled: _, ...point } = this.points.get(id) ?? {};
    if ("root" in point) this.save(id, point as Point);
  }

  private save(id: string, point: Point): void {
    this.points.set(id, point);
    this.collie.draw();
  }

  /** Shows where it is: in the code, or else in the chat. */
  async show(id: string): Promise<void> {
    const point = this.points.get(id);
    if (!point) return;
    const { file, line = 1, root, session, source } = point;
    if (!(await this.collie.navigation.go(root))) return;
    if (!file || !fs.existsSync(file)) return this.collie.navigation.openNamed(root, session);
    const at = (source === undefined ? line : findMark({ source, line }, this.texts.of(file) ?? "")) ?? line;
    const place = new vscode.Range(at - 1, 0, at - 1, 0);
    await vscode.window.showTextDocument(vscode.Uri.file(file), { selection: place });
  }
}
