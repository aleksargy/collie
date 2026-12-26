// The exam: a new skill and the one that it should replace look at the same old pull requests, and Collie compares what they
// find with the mistakes that people know of. What it asks of Claude is in judging.ts, and what it says in examLines.ts.

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import * as vscode from "vscode";
import { EditorTab } from "./editorTab.ts";
import { examLineOf, examPageOf, nextStep, progressOf, resultsOf, resultsText, type Entry, type Exam, type ExamDo, type ExamFacts, type ExamLine, type ExamPage, type Look, type Looks, type Now, type Side, type Step } from "./examLines.ts";
import { casesIn, isExamSet, layOut, type Case } from "./examSet.ts";
import { EXAM_ENV, examArgs, examText, MARKS_SCHEMA, marksText, putBackText, readFindings, readMarks, readReasons, replaceText, WHY_SCHEMA, whyText, type Named, type Place } from "./judging.ts";
import { ask, complain, inform } from "./messages.ts";
import type { Parts } from "./parts.ts";
import { defaultConfigDir, projectOf } from "./projects.ts";
import { readerArgs, type End, type Wanted } from "./runs.ts";
import { SharedMap } from "./sharedMap.ts";
import { committedSkills, copySkill, isSame, isSkill, SKILLS, skillsIn, textOfCopy, type Skill } from "./skillCopies.ts";

const DAY_MS = 24 * 60 * 60_000;
/** Claude Code and its models change, so an older review by the old skill says less about today. */
const REUSE_MS = 30 * DAY_MS;
const KEEP_MS = 365 * DAY_MS;
/** Reading the lists of known mistakes again and again would be a waste. */
const KNOWN_MS = 60_000;
/** Where a review runs. The name says nothing about where its change comes from. */
const reviewDir = () => path.join(fs.realpathSync(os.tmpdir()), "review-in-collie");

/** The person stopped it. That is no problem to talk about. */
class Stopped extends Error {}

type Choice = vscode.QuickPickItem & { skill?: Skill & { root?: string }; folder?: true };

export class Exams implements vscode.Disposable {
  private readonly collie: Parts;
  private readonly saved: SharedMap<Exam>;
  private readonly reviews: SharedMap<Look>;
  private readonly tab: EditorTab<ExamPage, ExamDo>;
  private known: { folder: string; at: number; cases: Case[] } | undefined;
  /** The chat that is at work right now. */
  private session: string | undefined;
  private isBusy = false;
  private hasTidied = false;

  constructor(collie: Parts, extension: vscode.Uri) {
    this.collie = collie;
    this.saved = new SharedMap(path.join(collie.shared.dir, "exam.json"), () => false);
    this.reviews = new SharedMap(path.join(collie.shared.dir, "examReviews.json"), ({ at }, now) => now - at > KEEP_MS);
    this.tab = new EditorTab({ extension, name: "exam", title: "Exam", drawing: () => ({ theme: collie.settings.theme, page: this.page() }), click: (what) => this.obey(what).catch((e) => collie.failed(e)) });
  }

  dispose(): void {
    this.tab.dispose();
  }

  /** Where the old pull requests with their known mistakes are, if Collie knows it. */
  get folder(): string | undefined {
    return this.exam && isExamSet(this.exam.folder) ? this.exam.folder : undefined;
  }

  /** Where Collie keeps the copies of the skills. */
  private get dir(): string {
    const dir = path.join(this.collie.shared.dir, "exam");
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  private get exam(): Exam | undefined {
    return this.saved.get("now");
  }

  private change(change: Partial<Exam>): void {
    // One that is undefined goes.
    this.saved.set("now", JSON.parse(JSON.stringify({ ...this.exam, ...change })) as Exam);
    this.draw();
  }

  private draw(): void {
    this.collie.draw();
    this.tab.draw();
  }

  private readonly looks: Looks = (entry, side, nth) => {
    const look = this.reviews.get(keyOf(entry, side, nth));
    return look?.at ? look : undefined;
  };

  private casesOf(folder: string, now = Date.now()): Case[] {
    if (this.known?.folder !== folder || now - this.known.at > KNOWN_MS) this.known = { folder, at: now, cases: casesIn(folder) };
    return this.known.cases;
  }

  private get isWaiting(): boolean {
    return this.collie.meter.plan()?.isNear ?? false;
  }

  private isRunning({ window }: Exam): boolean {
    return window !== undefined && this.collie.windows.all().some((w) => w.pid === window);
  }

  // What the person sees

  private facts(): ExamFacts | undefined {
    const { exam } = this;
    return exam && { exam, cases: this.casesOf(exam.folder), looks: this.looks, isRunning: this.isBusy || this.isRunning(exam), isWaiting: this.isWaiting, now: Date.now() };
  }

  line(): ExamLine {
    return examLineOf(this.facts());
  }

  private page(): ExamPage | undefined {
    const facts = this.facts();
    return facts && examPageOf(facts);
  }

  show(): void {
    if (this.exam) this.tab.show();
  }

  /** Called after each reading of the list. */
  look(): void {
    this.tab.draw();
    // VS Code was closed during a review, and nobody should come across what is left of it.
    if (!this.hasTidied && this.exam && !this.isRunning(this.exam)) fs.rmSync(reviewDir(), { recursive: true, force: true });
    this.hasTidied = true;
    if (this.exam?.window !== process.pid) return;
    // Nobody else asks for it while the pane is out of sight.
    this.collie.meter.look();
    // It waited for more room in the plan.
    if (!this.isWaiting) void this.goOn();
  }

  private async obey(what: ExamDo): Promise<void> {
    const { exam } = this;
    if (!exam) return;
    if (what === "stop") return this.stop();
    if (what === "results") return this.showResults(exam);
    if (this.isRunning(exam)) return;
    if (what === "goOn") return this.goOn(true);
    if (what === "putBack") return this.putBack(exam);
    if (what === "use" && !(await this.use(exam))) return;
    this.change({ decided: { side: what === "use" ? "new" : "old", at: Date.now() } });
  }

  // Setting one up

  /** Asks what to try on what. Nothing starts before the person has seen how much it is. */
  async create(): Promise<void> {
    const { exam } = this;
    if (exam && this.isRunning(exam)) return this.show();
    const folder = this.folder ?? (await this.askForFolder());
    if (!folder) return;
    const skill = await this.askForNew();
    if (!skill) return;
    const picked = await this.askForCases(folder, skill);
    if (!picked?.cases.length) return;
    const olds = await this.askForOld(skill, picked.cases);
    const tries = olds && (await askHowOften());
    if (!tries) return;

    const entries = picked.cases.map((name): Entry => {
      const at = this.projectOfCase(name);
      const copy = (s: Skill) => ({ name: s.name, copy: copySkill(s, at.root, this.dir) });
      return { case: name, ...at, old: copy(olds.get(at.project)!), new: copy(skill) };
    });
    const next: Exam = { folder: picked.folder, skill, entries, tries, startedAt: Date.now(), window: process.pid, reasons: {} };
    const same = [...new Set(entries.filter((e) => e.old.copy === e.new.copy).map((e) => e.project))];
    if (same.length) return void inform(`The two skills are the same in ${same.join(" and ")}, so there is nothing to compare.`);
    const looks: Looks = (...which) => {
      const look = this.looks(...which);
      return look && Date.now() - look.at < REUSE_MS ? look : undefined;
    };
    const { done, all } = progressOf(next, looks);
    const detail = [
      `“${skill.name}” and what it should replace look at ${entries.map((e) => e.case).join(", ")}. That makes ${all} reviews${done ? `, and ${done} of them ${done === 1 ? "is" : "are"} there from last time` : ""}.`,
      done < all ? "Each one uses about as much of your plan as when you have the skill review something like it. They run one after the other, you can stop at any time, and from 80% of your plan on they wait." : "Comparing them uses little of your plan.",
    ].join("\n\n");
    const left = all - done;
    if (!(await ask(left ? `Start ${left === 1 ? "1 review" : `${left} reviews`}?` : "Compare the reviews that are there from last time?", detail, "Start"))) return;
    // The old ones that aren't used again mustn't count for this exam.
    for (const entry of entries) for (const side of ["old", "new"] as const) for (let nth = 0; nth < tries; nth++) if (!looks(entry, side, nth) && this.looks(entry, side, nth)) this.reviews.set(keyOf(entry, side, nth), { at: 0, tookMs: 0, findings: [] });
    this.saved.set("now", next);
    this.show();
    await this.goOn();
  }

  private async askForFolder(): Promise<string | undefined> {
    const [folder] = (await vscode.window.showOpenDialog({ canSelectFolders: true, canSelectFiles: false, openLabel: "Use This Folder", title: "The folder with the old pull requests and their known mistakes" })) ?? [];
    if (!folder || isExamSet(folder.fsPath)) return folder?.fsPath;
    const go = "How It Should Look";
    void complain(`There are no old pull requests in ${path.basename(folder.fsPath)}. Collie needs the folders “cases” and “answers” in it.`, go).then((choice) => choice === go && vscode.env.openExternal(vscode.Uri.parse(HELP)));
    return undefined;
  }

  private choicesOf(root: string): Choice[] {
    const { name } = projectOf(root);
    return skillsIn(path.join(root, SKILLS)).map((s) => ({ label: s.name, description: name, skill: { ...s, root } }));
  }

  private async askForNew(): Promise<(Skill & { root?: string }) | undefined> {
    const own = skillsIn(path.join(defaultConfigDir(), "skills")).map((s): Choice => ({ label: s.name, description: "for all projects", skill: s }));
    const items = [...byWords(["review"], [...own, ...this.collie.projectList.roots.flatMap((r) => this.choicesOf(r))]), OTHER_FOLDER];
    return this.pick(items, "Which skill is the new one?", "It should do the same work as the one it replaces, for example review a pull request.");
  }

  /** Undefined if they would rather not. */
  private async pick(items: Choice[], title: string, placeHolder: string): Promise<(Skill & { root?: string }) | undefined> {
    const choice = await vscode.window.showQuickPick(items, { title, placeHolder, matchOnDescription: true });
    if (!choice?.folder) return choice?.skill;
    const [folder] = (await vscode.window.showOpenDialog({ canSelectFolders: true, canSelectFiles: false, openLabel: "Use This Skill", title: "The folder with the skill's SKILL.md" })) ?? [];
    if (!folder) return undefined;
    if (isSkill(folder.fsPath)) return { name: path.basename(folder.fsPath), dir: folder.fsPath };
    void complain(`There is no SKILL.md in ${path.basename(folder.fsPath)}.`);
    return undefined;
  }

  private async askForCases(folder: string, skill: { root?: string }): Promise<{ folder: string; cases: string[] } | undefined> {
    const last = this.exam?.folder === folder ? this.exam.entries.map((e) => e.case) : [];
    const cases = casesIn(folder).filter((c) => skill.root === undefined || this.projectOfCase(c.name).root === skill.root);
    const other = { label: "$(folder) Take them from another folder…", picked: false };
    const items = cases.map(({ name, known }) => {
      const n = (weight: string) => known.filter((k) => k.weight === weight).length;
      return { label: name, description: `${this.projectOfCase(name).project} · ${known.length} known mistakes, ${n("big")} of them big`, picked: last.includes(name) };
    });
    const title = "On which old pull requests?";
    const placeHolder = items.length ? "Two or three are enough for a small change to a skill." : "None of them is from the project of this skill.";
    const chosen = await vscode.window.showQuickPick([...items, other], { title, placeHolder, canPickMany: true });
    if (!chosen?.includes(other)) return chosen && { folder, cases: chosen.map((c) => c.label) };
    const next = await this.askForFolder();
    return next === undefined ? undefined : this.askForCases(next, skill);
  }

  /** A case has the start of its project's name, for example "shop-118" for "shop-app". */
  private projectOfCase(name: string): { project: string; root?: string } {
    const start = name.replace(/-\d+$/, "").toLowerCase();
    const all = this.collie.projectList.roots.map((root) => ({ root, project: projectOf(root).name }));
    const fits = all.find((p) => p.project.toLowerCase() === start) ?? all.find((p) => p.project.toLowerCase().startsWith(`${start}-`));
    return fits ?? { project: start };
  }

  /** What the new skill should replace, for each project. */
  private async askForOld(skill: Skill, cases: string[]): Promise<Map<string, Skill> | undefined> {
    const olds = new Map<string, Skill>();
    const projects = new Map(cases.map((c) => this.projectOfCase(c)).map((p) => [p.project, p.root]));
    for (const [project, root] of projects) {
      const now = root === undefined ? [] : this.choicesOf(root).filter((c) => c.skill!.dir !== skill.dir);
      const before = root === undefined ? [] : await committedSkills(root, path.join(this.dir, "committed", projectOf(root).name.replace(/[^\w-]/g, "-")));
      const changed = before.filter((s) => !isSame(s.dir, path.join(root!, SKILLS, s.name))).map((s): Choice => ({ label: s.name, description: "as it was last committed", skill: s }));
      const items = [...byWords(skill.name.split("-"), [...changed.filter((c) => c.label === skill.name), ...now, ...changed.filter((c) => c.label !== skill.name)]), OTHER_FOLDER];
      const old = await this.pick(items, `What does ${skill.name} replace in ${project}?`, "Both get the same model, and the project's rules.");
      if (!old) return undefined;
      olds.set(project, old);
    }
    return olds;
  }

  // Running it

  private async goOn(isAsked = false): Promise<void> {
    if (this.isBusy) return;
    this.isBusy = true;
    if (isAsked) this.change({ window: process.pid, problem: undefined });
    try {
      while (this.exam?.window === process.pid && !this.isWaiting) {
        const step = nextStep(this.exam, this.looks);
        if (!step) return await this.finish();
        await this.take(this.exam, step);
      }
    } catch (e) {
      this.halt(e as Error);
    } finally {
      this.isBusy = false;
      this.draw();
    }
  }

  private halt(e: Error): void {
    this.change({ window: undefined, now: undefined, ...(e instanceof Stopped ? {} : { problem: e.message }) });
    if (e instanceof Stopped) return;
    this.collie.log.warn(`The exam stopped: ${e.message}`);
    void complain(`The exam stopped. ${e.message.split("\n")[0]}`);
  }

  private stop(): void {
    this.change({ window: undefined, now: undefined });
    this.collie.runs.stop(this.session);
  }

  private async take(exam: Exam, step: Step): Promise<void> {
    if (step.what === "why") return this.compare(exam, step.project);
    const { what, entry, side, nth } = step;
    const now = { case: entry.case, side };
    const known = this.casesOf(exam.folder).find((c) => c.name === entry.case);
    if (!known) throw new Error(`${entry.case} isn't in ${exam.folder} any more.`);
    if (what === "marks") {
      const look = this.looks(entry, side, nth)!;
      const judged = await this.have({ ...now, what }, { text: marksText(known, look.findings), title: "Exam: compare", args: comparing(MARKS_SCHEMA) }, (a) => readMarks(a, known.known, look.findings));
      return this.reviews.set(keyOf(entry, side, nth), { ...look, judged: judged.value });
    }
    const root = reviewDir();
    try {
      fs.rmSync(root, { recursive: true, force: true });
      await layOut(exam.folder, entry.case, root);
      fs.cpSync(path.join(this.dir, entry[side].copy), root, { recursive: true });
      const startedAt = Date.now();
      const wanted = { root, text: examText(entry[side].name), title: "Exam: review", args: examArgs(exam.folder, modelOfThePerson()), env: EXAM_ENV };
      const { value: findings, end } = await this.have({ ...now, what }, wanted, readFindings);
      const at = Date.now();
      this.reviews.set(keyOf(entry, side, nth), { at, tookMs: at - startedAt, findings, ...end.spent });
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  }

  /** Has a chat do it, and reads its answer. */
  private async have<T>(now: Omit<Now, "since">, wanted: Omit<Wanted, "root" | "reviews"> & { root?: string }, read: (answer: unknown, end: End) => T | undefined): Promise<{ value: T; end: End }> {
    const { claudeCode, runs } = this.collie;
    const claude = claudeCode.bundled() ?? claudeCode.find();
    if (!claude) throw new Error("Collie can't find Claude Code on this computer.");
    this.change({ now: { ...now, since: Date.now() } });
    const { session, ended } = runs.start([claude], { root: this.dir, reviews: "exam", ...wanted });
    this.session = session;
    const end = await ended;
    this.session = undefined;
    if (end.isStopped || this.exam?.window !== process.pid) throw new Stopped();
    const value = read(end.answer, end);
    if (value === undefined) throw new Error(end.problem ?? "Claude gave no answer that Collie can read.");
    return { value, end };
  }

  /** Why the new skill lost something in this project, and what it only finds because it was told. */
  private async compare(exam: Exam, project: string): Promise<void> {
    const entries = exam.entries.filter((e) => e.project === project);
    // Once the new one was changed, that is the one to read.
    const last = entries.find((e) => exam.again?.includes(e.case)) ?? entries[0]!;
    const [oldText, newText] = [last.old, last.new].map(({ copy }) => textOfCopy(path.join(this.dir, copy))) as [string, string];
    const results = resultsOf({ ...exam, entries }, this.casesOf(exam.folder), this.looks);
    const known: Named[] = results.map(({ id, n, weight, what, where }) => ({ id, n, weight, what, where }));
    const lost = known.filter((_, i) => results[i]!.isLost);
    const { value } = await this.have({ what: "why" }, { text: whyText(oldText, newText, known, lost), title: "Exam: why", args: comparing(WHY_SCHEMA) }, (a) => readReasons(a, oldText, newText, known, lost));
    this.change({ reasons: { ...this.exam!.reasons, [project]: value } });
  }

  private async finish(): Promise<void> {
    this.change({ window: undefined, now: undefined });
    if (this.exam) this.writeResults(this.exam);
    const { title = "", lead = "" } = this.page() ?? {};
    await this.collie.notifications.sayDone(title, lead, () => this.show());
  }

  // The results, for people

  private resultsDir({ folder, startedAt, skill }: Exam): string {
    const day = new Date(startedAt);
    const date = [day.getFullYear(), day.getMonth() + 1, day.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
    return path.join(folder, "results", `${date}-${skill.name}`);
  }

  /** Returns the names of the files, one for each pull request. */
  private writeResults(exam: Exam): string[] {
    const dir = this.resultsDir(exam);
    fs.mkdirSync(dir, { recursive: true });
    return exam.entries.flatMap((entry) => {
      const known = this.casesOf(exam.folder).find((c) => c.name === entry.case);
      if (!known) return [];
      fs.writeFileSync(path.join(dir, `${entry.case}.md`), resultsText(exam, entry, known, this.looks));
      return [`${entry.case}.md`];
    });
  }

  private async showResults(exam: Exam): Promise<void> {
    const files = this.writeResults(exam);
    const dir = this.resultsDir(exam);
    const file = files.length > 1 ? await vscode.window.showQuickPick(files, { title: "The results", placeHolder: dir }) : files[0];
    if (file) await vscode.commands.executeCommand("markdown.showPreview", vscode.Uri.file(path.join(dir, file)));
  }

  // What becomes of the new skill

  /** Has Claude put back what the new skill doesn't ask any more, and lets that one look again at what it lost. */
  private async putBack(exam: Exam): Promise<void> {
    const { skill } = exam;
    const lost = resultsOf(exam, this.casesOf(exam.folder), this.looks).filter((r) => r.isLost);
    const lines = [...new Set(lost.flatMap((r) => exam.reasons[r.entry.project]?.lost[r.id]?.line ?? []))];
    if (this.isBusy || !lines.length) return;
    const before = exam.entries.map((e) => path.join(this.dir, e.new.copy, SKILLS, skill.name)).find((copy) => isSame(copy, skill.dir));
    if (!before) return void inform(`${skill.name} was changed since the exam, so Collie leaves it as it is. Try it again as a new exam.`);
    this.isBusy = true;
    this.change({ window: process.pid, problem: undefined });
    try {
      // Claude Code asks before it changes anything in .claude, and nobody is there to answer. So it changes a copy.
      const draft = path.join(this.dir, "draft");
      fs.rmSync(draft, { recursive: true, force: true });
      fs.cpSync(before, draft, { recursive: true });
      const { value: said } = await this.have({ what: "change" }, { root: draft, text: putBackText(lines), title: "Exam: put it back", args: ["--permission-mode=acceptEdits", "--setting-sources=project", "--strict-mcp-config"] }, (_, end) => (end.isOk ? end.text : undefined));
      if (isSame(draft, before)) throw new Error(`Claude changed nothing in ${skill.name}. ${said}`);
      const file = changedIn(draft, before);
      fs.cpSync(draft, skill.dir, { recursive: true });
      fs.rmSync(draft, { recursive: true, force: true });
      const see = "See the Change";
      void inform(said, see).then((choice) => choice === see && vscode.commands.executeCommand("vscode.diff", vscode.Uri.file(path.join(before, file)), vscode.Uri.file(path.join(skill.dir, file)), `${file}: before and after`));
      const again = [...new Set(lost.map((r) => r.entry.case))];
      const entries = exam.entries.map((e) => (again.includes(e.case) ? { ...e, new: { name: skill.name, copy: copySkill(skill, e.root, this.dir) } } : e));
      const projects = new Set(lost.map((r) => r.entry.project));
      this.change({ entries, again, now: undefined, reasons: Object.fromEntries(Object.entries(exam.reasons).filter(([p]) => !projects.has(p))) });
    } catch (e) {
      return this.halt(e as Error);
    } finally {
      this.isBusy = false;
      this.draw();
    }
    await this.goOn();
  }

  /** Has a chat in each project put the new skill in the place of the old one. False if the person thought better of it. */
  private async use({ skill, entries }: Exam): Promise<boolean> {
    const projects = new Map(entries.flatMap((e) => (e.root === undefined || (e.root === skill.root && e.old.name === skill.name) ? [] : [[e.root, e.old] as const])));
    if (!projects.size) return true; // it is where it should be
    const isGeneral = path.dirname(skill.dir) === path.join(defaultConfigDir(), "skills");
    const place = skill.root !== undefined ? "here" : isGeneral ? "everywhere" : await this.askForPlace(skill, [...projects.keys()]);
    if (!place) return false;
    for (const [root, old] of projects) {
      const text = replaceText({ from: skill.dir, name: skill.name, old: old.name, copy: path.join(this.dir, old.copy, SKILLS, old.name), place });
      await this.collie.handoffs.start(root, text, `Use ${skill.name} instead of ${old.name}`);
    }
    return true;
  }

  private async askForPlace({ name }: Skill, roots: string[]): Promise<Place | undefined> {
    const where = roots.map((r) => projectOf(r).name).join(", ");
    const items: (vscode.QuickPickItem & { place: Place })[] = [
      { label: "Copy it into the projects", detail: `${where}. The old one goes, and whatever names it changes along.`, place: "elsewhere" },
      { label: "It is there for all projects already", detail: "For example in your account on claude.ai. Then only the old one goes, and whatever names it changes along.", place: "everywhere" },
    ];
    return (await vscode.window.showQuickPick(items, { title: `Use ${name}`, placeHolder: "A chat in each project does it, and its changes are in your Inbox. Nothing is committed." }))?.place;
  }
}

const HELP = "https://github.com/aleksargy/collie/blob/main/vscode/README.md#the-exam";
const OTHER_FOLDER: Choice = { label: "$(folder) Choose a folder…", folder: true };

const keyOf = (entry: Entry, side: Side, nth: number) => `${entry.case}/${entry[side].name}/${entry[side].copy}/${nth}`;

/** For a chat that compares, which only needs what it is told. */
const comparing = (schema: string) => [...readerArgs(schema), "--model=sonnet"];

/** Those that have most of the words in their name come first. */
function byWords(words: string[], items: Choice[]): Choice[] {
  const fits = ({ label }: Choice) => words.filter((w) => label.split("-").includes(w)).length;
  return items.map((item) => [item, fits(item)] as const).sort(([, a], [, b]) => b - a).map(([item]) => item);
}

async function askHowOften(): Promise<number | undefined> {
  const items = [
    { label: "Once", detail: "Good for a first look. A small difference can be luck.", tries: 1 },
    { label: "Three times", detail: "Takes three times as long, and shows what a skill finds every time.", tries: 3 },
  ];
  return (await vscode.window.showQuickPick(items, { title: "How often should each one look at each pull request?" }))?.tries;
}

/** What the person chose for Claude Code. Their other settings stay out of an exam. */
function modelOfThePerson(): object {
  try {
    const { model, effortLevel } = JSON.parse(fs.readFileSync(path.join(defaultConfigDir(), "settings.json"), "utf8")) as Record<string, unknown>;
    return { model, effortLevel };
  } catch {
    return {};
  }
}

/** The first file in it that isn't as in `before`. */
function changedIn(dir: string, before: string): string {
  const files = fs.readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((f) => fs.statSync(path.join(dir, f)).isFile());
  return files.find((f) => !fs.existsSync(path.join(before, f)) || !fs.readFileSync(path.join(dir, f)).equals(fs.readFileSync(path.join(before, f)))) ?? "SKILL.md";
}
