// Finds what the person keeps saying to Claude, about once a week, and has it made into a rule or a check. What to ask
// Claude for that is in repeated.ts, and what the Lessons tab says about it in lessonLines.ts.

import * as fs from "node:fs";
import * as path from "node:path";
import * as vscode from "vscode";
import type { SentBack } from "./inspection.ts";
import { lessonsPageOf, type LessonsPage, type RuleNow } from "./lessonLines.ts";
import { TAKES_PLACE } from "./judging.ts";
import { complain, inform } from "./messages.ts";
import { ownWordsIn } from "./ownWords.ts";
import { WRITE_DOWN } from "./monthText.ts";
import { FROM_TRIALS } from "./trialText.ts";
import type { Parts } from "./parts.ts";
import { Texts } from "./points.ts";
import { projectOf } from "./projects.ts";
import { checkFixingText, checkMakingText, FROM_LESSONS, LESSONS_SCHEMA, lessonsText, readLessons, ruleText, toRead, type Lesson, type Message, type Rules, type Way } from "./repeated.ts";
import { readerArgs } from "./runs.ts";
import { SharedMap } from "./sharedMap.ts";
import { isFromCollie } from "./steps.ts";
import { WRITE_ANSWER } from "./waitLines.ts";

const DAY_MS = 24 * 60 * 60_000;
const EVERY_MS = 7 * DAY_MS;
const LATELY_MS = 30 * DAY_MS;
/** VS Code has enough to do when it starts. */
const FIRST_MS = 2 * 60_000;
/** With fewer messages, nothing can have been said again and again. */
const FEW = 5;
/** Where a project's rules can be: https://code.claude.com/docs/en/memory */
const RULE_FILES = ["CLAUDE.md", ".claude/CLAUDE.md", "CLAUDE.local.md", "AGENTS.md"];
const RULES_DIR = ".claude/rules";
const HOOKS_DIR = ".claude/hooks";

/** The last time that Claude read the messages. */
interface Look {
  /** When it was done, and how many there were. */
  at?: number;
  count?: number;
  /** Also when nothing came of it. */
  triedAt: number;
  /** The window that has it done, as long as it does. */
  window?: number;
}

/** Collie writes these for the person. */
const NOT_TYPED = [...FROM_LESSONS, WRITE_ANSWER, TAKES_PLACE, WRITE_DOWN, ...FROM_TRIALS];

export class Lessons {
  private readonly collie: Parts;
  private readonly saved: SharedMap<Lesson>;
  private readonly looks: SharedMap<Look>;
  private readonly texts = new Texts();
  private readonly startedAt = Date.now();
  private isBusy = false;

  constructor(collie: Parts) {
    this.collie = collie;
    // One that isn't found again goes by itself. A rule stays for as long as the person keeps it.
    this.saved = new SharedMap(path.join(collie.shared.dir, "lessons.json"), ({ at, made, noAt }, now) => at === 0 || (!made && !noAt && now - at > LATELY_MS));
    this.looks = new SharedMap(path.join(collie.shared.dir, "lessonsRead.json"), () => false);
  }

  private get last(): Look | undefined {
    return this.looks.get("last");
  }

  private get isReading(): boolean {
    const { window } = this.last ?? {};
    return window !== undefined && this.collie.windows.all().some((w) => w.pid === window);
  }

  private get all(): [string, Lesson][] {
    return [...this.saved.all].filter(([, l]) => l.at > 0);
  }

  /** Called after each reading of the list. */
  look(now = Date.now()): void {
    const { meter, settings, stage } = this.collie;
    if (!stage.isHere || !settings.findsLessons || this.isBusy || now - this.startedAt < FIRST_MS || this.isReading) return;
    const { at = 0, triedAt = 0 } = this.last ?? {};
    if (now - at < EVERY_MS || now - triedAt < DAY_MS || meter.plan()?.isNear) return;
    this.read().catch((e: Error) => this.collie.log.error(e));
  }

  /** Has Claude read what the person wrote. */
  async read(isAsked = false): Promise<void> {
    if (this.isBusy || this.isReading) return;
    this.isBusy = true;
    const before = this.last;
    const save = (look: Omit<Look, "triedAt">) => {
      this.looks.set("last", { ...look, triedAt: Date.now() });
      this.collie.draw();
    };
    save({ ...before, window: process.pid });
    let done: { at: number; count: number } | undefined;
    try {
      const { claudeCode, runs, shared } = this.collie;
      const now = Date.now();
      const { messages, stops } = await this.collect(now - LATELY_MS);
      if (messages.length < FEW) {
        if (isAsked) void inform("There is too little to go by yet. Claude looks at what you wrote in the last 30 days, in the projects on your list.");
        return;
      }
      const claude = claudeCode.bundled() ?? claudeCode.find();
      if (!claude) throw new Error("Collie can't find Claude Code on this computer.");
      // It has nothing to do with one project more than with another.
      const root = path.join(shared.dir, "lessons");
      fs.mkdirSync(root, { recursive: true });
      const rules = this.rules();
      const known = this.all;
      const text = lessonsText(messages, (r) => projectOf(r).name, rules, known);
      const { answer, problem, isStopped } = await runs.start([claude], { root, text, reviews: "lessons", title: "What you keep saying", args: [...readerArgs(LESSONS_SCHEMA), "--model=sonnet"] }).ended;
      const found = readLessons(answer, messages, rules, known, now);
      if (!found) {
        if (isStopped) return;
        this.collie.log.warn(`Claude gave no answer about what you keep saying. ${problem ?? ""}`);
        if (isAsked) void complain(`Claude couldn't read your messages. ${problem ?? ""}`.trim());
        return;
      }
      this.keep(known, found, stops);
      done = { at: now, count: messages.length };
    } finally {
      this.isBusy = false;
      const { window: _, ...rest } = this.last ?? { triedAt: 0 };
      save({ ...rest, ...done });
    }
  }

  private keep(known: [string, Lesson][], found: Map<string, Lesson>, stops: { check: string; at: number }[]): void {
    for (const [id, lesson] of known) if (!found.has(id)) this.saved.set(id, { ...lesson, at: 0 });
    for (const [id, lesson] of found) {
      const { made } = lesson;
      // The person may have decided something meanwhile.
      const now = this.saved.get(id);
      if (now && !made && !lesson.noAt && (now.made || now.noAt)) continue;
      this.saved.set(id, made ? { ...lesson, made: { ...made, stops: stops.filter((s) => s.check === id && s.at > made.at).map((s) => s.at) } } : lesson);
    }
  }

  /** What the person wrote since then in the projects on the list, and what stopped Claude there. */
  private async collect(from: number): Promise<{ messages: Message[]; stops: { check: string; at: number }[] }> {
    const { one, projectList, runs } = this.collie;
    const messages: Message[] = [];
    const stops: { check: string; at: number }[] = [];
    const back = this.collie.inspection.sentBack;
    // The chats that write a check try it out.
    const writers = new Set(this.all.flatMap(([, l]) => Object.values(l.made?.chats ?? {})));
    for (const root of projectList.roots) {
      const dir = one.chatsOf(root);
      for (const name of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
        const file = path.join(dir, name);
        const session = path.basename(name, ".jsonl");
        const stat = fs.statSync(file, { throwIfNoEntry: false });
        if (!name.endsWith(".jsonl") || !stat?.isFile() || stat.mtimeMs < from || runs.get(session)?.reviews) continue;
        const words = await ownWordsIn(file, from, one.isOwn(session));
        if (!writers.has(session)) stops.push(...words.stops);
        for (const { text, at } of words.wrote) {
          if (isFromCollie(text) || NOT_TYPED.some((start) => text.startsWith(start))) continue;
          const why = whyOf(back, session, text);
          messages.push({ root, session, at, text, ...(why ? { why } : {}) });
        }
      }
    }
    return { messages: toRead(messages), stops };
  }

  /** What the projects on the list have already. */
  private rules(): Rules[] {
    return this.collie.projectList.roots.flatMap((root) => {
      const dir = path.join(root, RULES_DIR);
      const more = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith(".md")).map((f) => `${RULES_DIR}/${f}`) : [];
      const { name } = projectOf(root);
      return [...RULE_FILES, ...more].flatMap((file) => {
        const text = this.texts.of(path.join(root, file));
        return text?.trim() ? [{ root, project: name, file, text }] : [];
      });
    });
  }

  // What the person decides

  /** Has it written into the projects in which they said it. */
  async make(id: string, how: Way): Promise<void> {
    const lesson = this.saved.get(id);
    if (!lesson) return;
    const { projectList, handoffs } = this.collie;
    const roots = [...new Set(lesson.there ? [lesson.there.root] : (lesson.made ? Object.keys(lesson.made.chats) : lesson.times.map((m) => m.root)))].filter((r) => projectList.has(r));
    const isShared = lesson.made?.isShared ?? (await this.askForWhom(lesson, how, roots));
    if (isShared === undefined) return;
    const text = how === "rule" ? ruleText(lesson, isShared) : checkMakingText(id, lesson, isShared);
    const chats: Record<string, string> = {};
    for (const root of roots) {
      const session = await handoffs.start(root, text, `${how === "rule" ? "Make it a rule" : "Make it a check"}: ${lesson.said}`);
      if (session) chats[root] = session;
    }
    if (Object.keys(chats).length) this.save(id, { ...lesson, made: { how, at: Date.now(), isShared, chats, again: [], stops: [] } });
  }

  private async askForWhom({ said }: Lesson, how: Way, roots: string[]): Promise<boolean | undefined> {
    const where = roots.map((r) => projectOf(r).name).join(", ");
    const [shared, own] = how === "rule" ? ["CLAUDE.md", "CLAUDE.local.md"] : [".claude/settings.json", ".claude/settings.local.json"];
    const items = [
      { label: "For everyone in the project", description: shared!, detail: `${where}. The others get it with the next commit.`, isShared: true },
      { label: "Only for me", description: own!, detail: `${where}. It stays out of git.`, isShared: false },
    ];
    const title = `${how === "rule" ? "Make it a rule" : "Make it a check"}: “${said}”`;
    return (await vscode.window.showQuickPick(items, { title, placeHolder: "Who should it be for? A chat in the project writes it, and its change is in your Inbox." }))?.isShared;
  }

  /** The check let something through. */
  async fix(id: string): Promise<void> {
    const lesson = this.saved.get(id);
    if (!lesson?.made) return;
    const chats: Record<string, string> = { ...lesson.made.chats };
    let isStarted = false;
    for (const root of Object.keys(chats)) {
      const session = await this.collie.handoffs.start(root, checkFixingText(id, lesson), `Mend the check: ${lesson.said}`);
      if (session) [chats[root], isStarted] = [session, true];
    }
    if (isStarted) this.save(id, { ...lesson, made: { ...lesson.made, at: Date.now(), chats, again: [], stops: [] } });
  }

  /** It is no rule, or no longer one. */
  refuse(id: string): void {
    const { made: _, ...lesson } = this.saved.get(id) ?? {};
    if ("rule" in lesson) this.save(id, { ...(lesson as Lesson), noAt: Date.now() });
  }

  takeBack(id: string): void {
    const { noAt: _, ...lesson } = this.saved.get(id) ?? {};
    if ("rule" in lesson) this.save(id, lesson as Lesson);
  }

  private save(id: string, lesson: Lesson): void {
    this.saved.set(id, lesson);
    this.collie.draw();
  }

  // What the person sees

  page(now = Date.now()): LessonsPage {
    const { projectList, settings } = this.collie;
    const { at, count = 0 } = this.last ?? {};
    const isListed = (l: Lesson) => [...l.times.map((m) => m.root), ...Object.keys(l.made?.chats ?? {})].some((r) => projectList.has(r));
    return lessonsPageOf({
      lessons: this.all.filter(([, l]) => isListed(l)),
      read: at === undefined ? undefined : { at, count },
      isReading: this.isReading,
      isOn: settings.findsLessons,
      nameOf: (root) => projectOf(root).name,
      ruleNow: (id, lesson) => this.ruleNow(id, lesson),
      now,
    });
  }

  private ruleNow(id: string, { rule, made }: Lesson): RuleNow {
    const { how, chats } = made!;
    const { rows } = this.collie.chats;
    const isWriting = (session: string) => this.collie.runs.isAtWork(session) || rows.some((r) => r.entry.agent.sessionId === session && (r.bucket === "working" || r.bucket === "needs"));
    const roots = Object.keys(chats).filter((r) => this.collie.projectList.has(r));
    const writing = roots.filter((r) => isWriting(chats[r]!));
    const isThere = (root: string) => (how === "check" ? this.hasCheck(root, id) : RULE_FILES.some((f) => this.texts.of(path.join(root, f))?.replace(/\s+/g, " ").includes(rule)));
    return { writing, missing: roots.filter((r) => !writing.includes(r) && !isThere(r)) };
  }

  private hasCheck(root: string, id: string): boolean {
    const dir = path.join(root, HOOKS_DIR);
    return fs.existsSync(dir) && fs.readdirSync(dir).some((f) => fs.statSync(path.join(dir, f)).isFile() && this.texts.of(path.join(dir, f))?.includes(`[check: ${id}]`));
  }
}

/** Collie knows why the person sent it back, if they said so. */
const whyOf = (back: SentBack[], session: string, text: string) => back.find((b) => b.session === session && b.text === text)?.why;
