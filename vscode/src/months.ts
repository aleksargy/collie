// The page about a month: what was missed most, which mistakes were made most, and what to change. It is ready on the first of
// the next month, with a line in the Inbox. The counting is in month.ts, what the page says in monthLines.ts, and what to ask
// of Claude in monthText.ts.

import * as fs from "node:fs";
import * as path from "node:path";
import * as vscode from "vscode";
import { Counting } from "./counting.ts";
import { EditorTab } from "./editorTab.ts";
import { repositoryIn } from "./finished.ts";
import { monthAfter, monthOf, pullsIn, startOf, type Pull, type Source } from "./month.ts";
import { choiceOfMonth, hitsOfMonth, monthPageOf, sayHit, suggestedIn, titleOfMonth, type MonthPage } from "./monthLines.ts";
import { askText, monthText, MONTHS_BEFORE, pointsToRead, readMonth, TELLER_ARGS, writeDownText, type Written } from "./monthText.ts";
import { nameOfMonth, type MonthDo } from "./monthWords.ts";
import type { Parts } from "./parts.ts";
import { Texts } from "./points.ts";
import { projectOf, repositoriesIn } from "./projects.ts";
import { readRecord, RECORD, type Book } from "./record.ts";
import { shareOf, type WorkIn } from "./share.ts";
import { SharedMap } from "./sharedMap.ts";
import { changedText } from "./trialLines.ts";
import { dateOf, isInPlace, trialIn, type Change } from "./trials.ts";
import { Tries } from "./tries.ts";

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
  /** Suggestions for which the person has opened a chat, and those that they don't want now, by their ids. */
  asked?: Record<string, number>;
  hidden?: Record<string, number>;
}

interface Known {
  month: string;
  at: number;
  pulls: Pull[];
  /** Of the months before, and of those after it. */
  before: Pull[];
  after: Pull[];
  broken: number;
  unknown: string[];
  stale: { repo: string; at: number }[];
  /** What the chats took. */
  effort: ReturnType<Counting["effort"]>;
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
  private readonly tries: Tries;
  private readonly counting: Counting;
  private readonly texts = new Texts();
  private readonly books = new Map<string, { text: string; book: Book }>();
  private readonly startedAt = Date.now();
  /** The one in the tab. */
  private month: string | undefined;
  private readonly known = new Map<string, Known>();
  private isBusy = false;

  constructor(collie: Parts, extension: vscode.Uri) {
    this.collie = collie;
    this.kept = new SharedMap(path.join(collie.shared.dir, "months.json"), () => false);
    this.tries = new Tries(collie);
    this.counting = new Counting(collie);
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

  /** The changes in how the person works, the newest first. */
  get changes(): Change[] {
    return this.tries.changesOf(this.collie.projectList.roots.map((root) => ({ root, name: projectOf(root).name, book: this.bookOf(root) })));
  }

  /** When the first line was written. */
  private get beganAt(): number | undefined {
    const all = this.collie.projectList.roots.map((r) => this.bookOf(r)).flatMap((b) => [...b.starts, ...b.findings, ...b.remarks]).map((l) => l.at).filter(Boolean);
    return all.length ? all.reduce((a, b) => Math.min(a, b)) : undefined;
  }

  private async read(month: string): Promise<Known> {
    const was = this.known.get(month);
    if (was && Date.now() - was.at < KNOWN_MS) return was;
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
    const after = sources.flatMap((s) => pullsIn(s, to, Math.max(to, now)));
    const known = { month, at: now, pulls, before, after, broken: broken.reduce((a, b) => a + b, 0), unknown, stale, effort: this.counting.effort(sources) };
    this.known.set(month, known);
    return known;
  }

  /** What was finished this month and in those before, and what the chats took for it. */
  async lately(): Promise<{ pulls: Pull[]; work: WorkIn }> {
    const { pulls, before, effort } = await this.read(monthOf(Date.now()));
    return { pulls: [...before, ...pulls], work: effort.work };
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
    const all = this.month === undefined ? undefined : this.known.get(this.month);
    if (!all) return undefined;
    const { effort, ...known } = all;
    const { written, problem, asked = {}, hidden = {} } = this.kept.get(known.month) ?? {};
    const sentBack = this.collie.inspection.sentBack.map((s) => s.at);
    return monthPageOf({ ...known, ...effort, uncounted: effort.uncounted.map((root) => projectOf(root).name), sentBack, written, problem, asked, hidden, changes: this.changes, watched: this.tries.watched, claude: this.isReading(known.month) ? "reads" : this.isNear ? "near" : undefined, now: Date.now() });
  }

  async show(month: string): Promise<void> {
    if (!/^\d{4}-\d{2}$/.test(month)) return;
    this.month = month;
    await this.read(month);
    this.tab.show();
    if (startOf(month, 1) <= Date.now() && !this.kept.get(month)?.openedAt) this.save(month, { openedAt: Date.now() });
    await this.readAgain(month); // the first time, counting can take a minute
  }

  /** Draws what is new since then. */
  private async readAgain(month: string): Promise<void> {
    await this.count();
    await this.read(month);
    this.tab.draw();
  }

  /** Without a record, nobody could tell what the reviews were good for. */
  private async count(): Promise<void> {
    if (this.beganAt !== undefined && (await this.counting.refresh())) this.known.clear();
  }

  /** Called after each reading of the list. */
  look(now = Date.now()): void {
    const { log, settings, stage } = this.collie;
    if (!stage.isHere) return;
    const failed = (e: Error) => log.error(e);
    if (this.tab.isVisible && this.month) this.readAgain(this.month).catch(failed);
    const last = monthAfter(monthOf(now), -1);
    if (now - this.startedAt < FIRST_MS) return;
    if (this.beganAt !== undefined) this.counting.look(now);
    if (!settings.writesMonth || this.isBusy || this.isNear || !this.isRecorded(last)) return;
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
    await this.count();
    const { pulls, before, effort } = await this.read(month);
    if (!pointsToRead(pulls).length) return {};
    const claude = claudeCode.bundled() ?? claudeCode.find();
    if (!claude) return { problem: "Collie can't find Claude Code on this computer." };
    // It has nothing to do with one project more than with another.
    const root = path.join(shared.dir, "months");
    fs.mkdirSync(root, { recursive: true });
    const { work } = effort;
    const hits = hitsOfMonth(month, pulls, work);
    const { watched } = this.tries;
    const changed = this.changes.filter((c) => isInPlace(c) && dateOf(c) >= startOf(month, -1)).map(changedText);
    const text = monthText({ name: nameOfMonth(month), pulls, hits, sayHit, shareOf: (root) => shareOf(work(startOf(month), startOf(month, 1), root)), before, lastTime: this.suggestionsOf(monthAfter(month, -1), before, work), changed, watched });
    const { answer, problem } = await runs.start([claude], { root, text, reviews: "month", title: titleOfMonth(month, startOf(month, 1)), args: TELLER_ARGS }).ended;
    const written = readMonth(answer, pulls, hits, watched, Date.now());
    if (written) return { written };
    log.warn(`Claude gave no answer about ${month}. ${problem ?? ""}`);
    return { problem: problem?.split("\n")[0] ?? "The answer wasn't in the right form." };
  }

  /** What that page said. Without a page of Claude's, it was what the rules say. */
  private suggestionsOf(month: string, pulls: Pull[], work: WorkIn): string[] {
    const { written } = this.kept.get(month) ?? {};
    return written?.changes.map((c) => c.says) ?? hitsOfMonth(month, pulls.filter((p) => monthOf(p.at) === month), work).slice(0, 2).map(sayHit);
  }

  // What the person does on the page

  private async obey(what: MonthDo): Promise<void> {
    const { month, collie, tries, changes } = this;
    if (!month) return;
    if (what.do === "read") return this.write(month);
    const { pulls, before, after, effort } = await this.read(month);
    const all = [...before, ...pulls, ...after];
    const { work } = effort;
    switch (what.do) {
      case "writeDown": {
        const { root, repo } = what;
        const gaps = pulls.filter((p) => p.root === root && p.repo === repo && !p.isNoted).map((p) => p.number);
        return gaps.length ? collie.write(root, writeDownText(repo, gaps)) : undefined;
      }
      case "ask":
        return this.askAbout(month, pulls);
      case "own":
        return tries.tryOwn(trialIn(changes, all, work).trial);
      case "try":
      case "watch":
      case "notNow":
      case "takeBack": {
        const { written, asked, hidden } = this.kept.get(month) ?? {};
        const { chosen, hits } = suggestedIn({ pulls, written, month, changes, work });
        const one = [...chosen, ...hits.map((h) => h.one)].find((s) => s.id === what.id);
        if (!one) return;
        if (what.do === "watch") tries.watch(one.says, true);
        else if (what.do === "try") {
          await tries.try(one, month, trialIn(changes, all, work).trial);
          this.save(month, { asked: { ...asked, [one.id]: Date.now() } });
        } else this.save(month, { hidden: { ...hidden, [one.id]: what.do === "notNow" ? Date.now() : 0 } });
        break;
      }
      case "unwatch":
        tries.watch(what.says, false);
        break;
      default:
        await tries.obey(what, changes, all, work);
    }
    this.tab.draw();
  }

  private async askAbout(month: string, pulls: Pull[]): Promise<void> {
    const roots = [...new Set(pulls.map((p) => p.root))];
    const countOf = (root: string) => pulls.filter((p) => p.root === root).length;
    const [first, ...others] = roots.sort((a, b) => countOf(b) - countOf(a));
    if (first) await this.collie.write(first, askText(nameOfMonth(month), pulls, [RECORD, ...others.map((r) => path.join(r, RECORD)).filter((f) => fs.existsSync(f))]));
  }
}
