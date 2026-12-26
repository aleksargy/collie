// The page about a month: what was missed most, which mistakes were made most, and what to change. It is ready on the first of
// the next month, with a line in the Inbox. The counting is in month.ts, what the page says in monthLines.ts, and what to ask
// of Claude in monthText.ts.

import * as fs from "node:fs";
import * as path from "node:path";
import * as vscode from "vscode";
import { EditorTab } from "./editorTab.ts";
import { repositoryIn } from "./finished.ts";
import { hitsIn, monthAfter, monthOf, pullsIn, startOf, type Pull, type Source } from "./month.ts";
import { choiceOfMonth, monthPageOf, nameOfMonth, sayHit, titleOfMonth, type MonthDo, type MonthPage } from "./monthLines.ts";
import { askText, monthText, MONTHS_BEFORE, pointsToRead, readMonth, TELLER_ARGS, writeDownText, type Written } from "./monthText.ts";
import type { Parts } from "./parts.ts";
import { Texts } from "./points.ts";
import { projectOf, repositoriesIn } from "./projects.ts";
import { readRecord, RECORD, type Book } from "./record.ts";
import { SharedMap } from "./sharedMap.ts";

const DAY_MS = 24 * 60 * 60_000;
/** Asking git again and again would be a waste. */
const KNOWN_MS = 60_000;
/** VS Code has enough to do when it starts. */
const FIRST_MS = 2 * 60_000;
/** Git hasn't asked for so long what is new. */
const STALE_MS = 2 * DAY_MS;
const MOST_MONTHS = 12;

/** What Collie keeps about a month. Everything else is counted again each time. */
interface Kept {
  openedAt?: number;
  written?: Written;
  /** When Claude was asked last, and why nothing came of it. */
  triedAt?: number;
  problem?: string;
  /** The window that has it done, as long as it does. */
  window?: number;
}

interface Known {
  month: string;
  at: number;
  pulls: Pull[];
  /** Of the months before. */
  before: Pull[];
  broken: number;
  unknown: string[];
  stale: { repo: string; at: number }[];
}

/** What Collie's panel shows of it. */
export interface MonthsLine {
  /** The newest comes first. */
  choices: { month: string; text: string }[];
  /** The one that is finished. */
  last: string;
  /** The page about it is ready, and nobody has opened it yet. */
  news?: string;
}

export class Months implements vscode.Disposable {
  private readonly collie: Parts;
  private readonly kept: SharedMap<Kept>;
  private readonly tab: EditorTab<MonthPage, MonthDo>;
  private readonly texts = new Texts();
  private readonly books = new Map<string, { text: string; book: Book }>();
  private readonly startedAt = Date.now();
  /** The one in the tab. */
  private month: string | undefined;
  private known: Known | undefined;
  private isBusy = false;

  constructor(collie: Parts, extension: vscode.Uri) {
    this.collie = collie;
    this.kept = new SharedMap(path.join(collie.shared.dir, "months.json"), () => false);
    this.tab = new EditorTab({ extension, name: "month", title: "Month", drawing: () => ({ theme: collie.settings.theme, page: this.page() }), click: (what) => this.obey(what).catch((e) => collie.failed(e)) });
  }

  dispose(): void {
    this.tab.dispose();
  }

  private save(month: string, change: Partial<Kept>): void {
    // One that is undefined goes.
    this.kept.set(month, JSON.parse(JSON.stringify({ ...this.kept.get(month), ...change })) as Kept);
    this.collie.draw();
    this.tab.draw();
  }

  // What the skills wrote down

  private bookOf(root: string): Book {
    const text = this.texts.of(path.join(root, RECORD)) ?? "";
    const known = this.books.get(root);
    if (known?.text === text) return known.book;
    const book = readRecord(text);
    this.books.set(root, { text, book });
    return book;
  }

  /** When the first line was written. */
  private get beganAt(): number | undefined {
    const all = this.collie.projectList.roots.map((r) => this.bookOf(r)).flatMap((b) => [...b.starts, ...b.findings, ...b.remarks]).map((l) => l.at).filter(Boolean);
    return all.length ? all.reduce((a, b) => Math.min(a, b)) : undefined;
  }

  private async read(month: string): Promise<Known> {
    if (this.known?.month === month && Date.now() - this.known.at < KNOWN_MS) return this.known;
    const [from, to, now] = [startOf(month), startOf(month, 1), Date.now()];
    const [sources, broken] = [[] as Source[], [] as number[]];
    const seen = new Set<string>();
    const isWritten = ({ starts, findings, remarks }: Book) => starts.length + findings.length + remarks.length > 0;
    const projects = this.collie.projectList.roots.map((root) => ({ root, name: projectOf(root).name, book: this.bookOf(root) }));
    // A repository can be there twice, for example as a worktree. Then it belongs to the project with the record.
    for (const { root, name, book } of projects.sort((a, b) => Number(isWritten(b.book)) - Number(isWritten(a.book)))) {
      const all = await Promise.all(repositoriesIn(root).map((dir) => repositoryIn(dir, startOf(month, -MONTHS_BEFORE))));
      const repositories = all.filter((r) => r !== undefined).filter(({ page, name }) => !seen.has(page ?? name) && seen.add(page ?? name));
      sources.push({ root, name, book, repositories });
      broken.push(book.broken);
    }
    const pulls = sources.flatMap((s) => pullsIn(s, from, to));
    const own = new Set(pulls.map((p) => p.repo));
    const stale = sources.flatMap((s) => s.repositories).filter((r) => own.has(r.name) && r.fetchedAt && r.fetchedAt < Math.min(now, to) - STALE_MS).map((r) => ({ repo: r.name, at: r.fetchedAt! }));
    const unknown = sources.filter((s) => !s.repositories.length && isWritten(s.book)).map((s) => s.name);
    const before = sources.flatMap((s) => pullsIn(s, startOf(month, -MONTHS_BEFORE), from));
    this.known = { month, at: now, pulls, before, broken: broken.reduce((a, b) => a + b, 0), unknown, stale };
    return this.known;
  }

  // What the person sees

  line(now = Date.now()): MonthsLine {
    const last = monthAfter(monthOf(now), -1);
    const began = this.beganAt;
    const all = Array.from({ length: MOST_MONTHS }, (_, i) => monthAfter(monthOf(now), -i));
    const choices = all.filter((m, i) => i < 2 || (began !== undefined && startOf(m, 1) > began)).map((month) => ({ month, text: choiceOfMonth(month, now) }));
    return { choices, last, ...(this.isNews(last) ? { news: titleOfMonth(last, now) } : {}) };
  }

  /** Whether the skills had begun by then to write something down. Without that, nobody waits for the page. */
  private isRecorded(month: string): boolean {
    const began = this.beganAt;
    return began !== undefined && began < startOf(month, 1);
  }

  private isNews(month: string): boolean {
    if (!this.collie.stage.isHere || !this.isRecorded(month) || this.kept.get(month)?.openedAt) return false;
    return !this.collie.settings.writesMonth || (!this.isReading(month) && (this.hasTried(month) || this.isNear));
  }

  private get isNear(): boolean {
    return this.collie.meter.plan()?.isNear ?? false;
  }

  /** Whether Claude was asked after the month was over. */
  private hasTried(month: string): boolean {
    return (this.kept.get(month)?.triedAt ?? 0) >= startOf(month, 1);
  }

  private isReading(month: string): boolean {
    const { window } = this.kept.get(month) ?? {};
    return window !== undefined && this.collie.windows.all().some((w) => w.pid === window);
  }

  private page(): MonthPage | undefined {
    if (!this.known || this.known.month !== this.month) return undefined;
    const { written, problem } = this.kept.get(this.known.month) ?? {};
    const sentBack = this.collie.inspection.sentBack.map((s) => s.at);
    return monthPageOf({ ...this.known, sentBack, written, problem, claude: this.isReading(this.known.month) ? "reads" : this.isNear ? "near" : undefined, now: Date.now() });
  }

  async show(month: string): Promise<void> {
    if (!/^\d{4}-\d{2}$/.test(month)) return;
    this.month = month;
    await this.read(month);
    this.tab.show();
    if (startOf(month, 1) <= Date.now() && !this.kept.get(month)?.openedAt) this.save(month, { openedAt: Date.now() });
  }

  /** Called after each reading of the list. */
  look(now = Date.now()): void {
    const { log, settings, stage } = this.collie;
    if (!stage.isHere) return;
    const failed = (e: Error) => log.error(e);
    if (this.tab.isVisible && this.month) this.read(this.month).then(() => this.tab.draw(), failed);
    const last = monthAfter(monthOf(now), -1);
    if (!settings.writesMonth || this.isBusy || now - this.startedAt < FIRST_MS || this.isNear || !this.isRecorded(last)) return;
    const { openedAt, written, triedAt = 0 } = this.kept.get(last) ?? {};
    const isDone = written !== undefined && written.at >= startOf(last, 1);
    if (!isDone && !openedAt && !this.isReading(last) && (!this.hasTried(last) || now - triedAt > DAY_MS)) this.write(last).catch(failed);
  }

  // Claude's part

  /** Has Claude read the month and say what to change. */
  private async write(month: string): Promise<void> {
    if (this.isBusy || this.isReading(month)) return;
    this.isBusy = true;
    this.save(month, { window: process.pid, problem: undefined });
    let done: Partial<Kept> = {};
    try {
      done = await this.ask(month);
    } catch (e) {
      done = { problem: (e as Error).message };
    } finally {
      this.isBusy = false;
      this.save(month, { ...done, window: undefined, triedAt: Date.now() });
    }
  }

  private async ask(month: string): Promise<Partial<Kept>> {
    const { claudeCode, log, runs, shared } = this.collie;
    const { pulls, before } = await this.read(month);
    if (!pointsToRead(pulls).length) return {};
    const claude = claudeCode.bundled() ?? claudeCode.find();
    if (!claude) return { problem: "Collie can't find Claude Code on this computer." };
    // It has nothing to do with one project more than with another.
    const root = path.join(shared.dir, "months");
    fs.mkdirSync(root, { recursive: true });
    const hits = hitsIn(pulls);
    const text = monthText(nameOfMonth(month), pulls, hits, sayHit, before, this.suggestionsOf(monthAfter(month, -1), before));
    const { answer, problem } = await runs.start([claude], { root, text, reviews: "month", title: titleOfMonth(month, startOf(month, 1)), args: TELLER_ARGS }).ended;
    const written = readMonth(answer, pulls, hits, Date.now());
    if (written) return { written };
    log.warn(`Claude gave no answer about ${month}. ${problem ?? ""}`);
    return { problem: problem?.split("\n")[0] ?? "The answer wasn't in the right form." };
  }

  /** What that page said. Without a page of Claude's, it was what the rules say. */
  private suggestionsOf(month: string, pulls: Pull[]): string[] {
    const { written } = this.kept.get(month) ?? {};
    return written?.changes.map((c) => c.says) ?? hitsIn(pulls.filter((p) => monthOf(p.at) === month)).slice(0, 2).map(sayHit);
  }

  // What the person does on the page

  private async obey(what: MonthDo): Promise<void> {
    const { month, collie } = this;
    if (!month) return;
    if (what.do === "read") return this.write(month);
    const { pulls } = await this.read(month);
    if (what.do === "writeDown") {
      const { root, repo } = what;
      const gaps = pulls.filter((p) => p.root === root && p.repo === repo && !p.isNoted).map((p) => p.number);
      return gaps.length ? collie.write(root, writeDownText(repo, gaps)) : undefined;
    }
    const roots = [...new Set(pulls.map((p) => p.root))];
    const countOf = (root: string) => pulls.filter((p) => p.root === root).length;
    const [first, ...others] = roots.sort((a, b) => countOf(b) - countOf(a));
    if (first) return collie.write(first, askText(nameOfMonth(month), pulls, [RECORD, ...others.map((r) => path.join(r, RECORD)).filter((f) => fs.existsSync(f))]));
  }
}
