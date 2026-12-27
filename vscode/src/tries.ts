// What the person does with the changes in how they work: try one, test it, keep it or drop it. Collie only writes the request
// into a new chat's box. What the chat did about it is in the record, and what the person decided is kept here.

import * as path from "node:path";
import * as vscode from "vscode";
import { monthOf, startOf, type Pull } from "./month.ts";
import type { Suggested } from "./monthLines.ts";
import { dayOf, nameOfMonth, upper, type MonthDo } from "./monthWords.ts";
import type { Parts } from "./parts.ts";
import { projectOf } from "./projects.ts";
import { KINDS, type Book } from "./record.ts";
import { SharedMap } from "./sharedMap.ts";
import type { WorkIn } from "./share.ts";
import { betterText } from "./trialLines.ts";
import { dropText, itsTurnText, sayBetter, testOneText, testText, tryText } from "./trialText.ts";
import { casesFor, changesIn, idOfChange, LEFT_OPEN, REVIEWING, trialIn, type Change, type Choice, type Trial } from "./trials.ts";

type Click = Extract<MonthDo, { do: "test" | "keep" | "drop" | "more" | "putBack" | "itsTurn" | "isSmall" | "isBig" | "runOld" }>;

/** The day on which a big change would be decided that is made today. */
const untilDay = (now: number) => dayOf(startOf(monthOf(now), 1));

export class Tries {
  private readonly collie: Parts;
  private readonly choices: SharedMap<Choice>;
  private readonly watchedFor: SharedMap<{ at: number }>;

  constructor(collie: Parts) {
    this.collie = collie;
    this.choices = new SharedMap(path.join(collie.shared.dir, "tries.json"), () => false);
    this.watchedFor = new SharedMap(path.join(collie.shared.dir, "watched.json"), ({ at }) => at === 0);
  }

  changesOf(sources: { root: string; name: string; book: Book }[]): Change[] {
    return changesIn(sources, (id) => this.choices.get(id));
  }

  /** What the person wants Claude to look for every month. */
  get watched(): string[] {
    return [...this.watchedFor.all].filter(([, { at }]) => at).map(([says]) => says);
  }

  watch(says: string, isOn: boolean): void {
    this.watchedFor.set(says, { at: isOn ? Date.now() : 0 });
  }

  /** Has a new chat make a change that the page suggests. */
  async try({ id, says, better, root, about, points }: Suggested, month: string, trial: Trial | undefined): Promise<void> {
    const countOf = (r: string) => points.filter((p) => p.pull.root === r).length;
    const here = root ?? [...new Set(points.map((p) => p.pull.root))].sort((a, b) => countOf(b) - countOf(a))[0] ?? this.collie.projectList.roots[0];
    if (!here) return;
    const why = { month: nameOfMonth(month), about, points: points.map((p) => `${p.pull.repo} #${p.pull.number}: ${p.what}${p.isSerious ? " (serious)" : ""}`) };
    await this.write(here, root === undefined, { id, says, better, why }, trial);
  }

  private write(here: string, isForAll: boolean, wish: Pick<Parameters<typeof tryText>[0], "id" | "says" | "better" | "why">, trial: Trial | undefined): Promise<unknown> {
    const { projectList } = this.collie;
    const now = Date.now();
    const others = isForAll ? projectList.roots.filter((r) => r !== here) : [];
    const busy = trial && { what: trial.change.what, until: dayOf(Math.max(trial.until, now)) };
    return Promise.resolve(this.collie.write(here, tryText({ ...wish, others, until: untilDay(now), busy })));
  }

  /** Asks what the person wants to try, and what should get better. */
  async tryOwn(trial: Trial | undefined): Promise<void> {
    const says = (await vscode.window.showInputBox({ title: "Try an idea of my own", prompt: "What do you want to try?", placeHolder: "For example: Two small reviewers instead of one big one" }))?.trim();
    if (!says) return;
    const choices = [...[LEFT_OPEN, REVIEWING, ...KINDS.filter((k) => k !== "other")].map((better) => ({ label: upper(sayBetter(better)), better })), { label: "Something else…", better: undefined }];
    const picked = await vscode.window.showQuickPick(choices, { title: "What should get better?", placeHolder: "Collie can count the first two well enough to judge a trial by them" });
    if (!picked) return;
    const better = picked.better ?? (await vscode.window.showInputBox({ title: "What should get better?", prompt: "In a few words. Collie can't count it, so a test has to tell." }))?.trim();
    if (!better) return;
    const { roots } = this.collie.projectList;
    const all = { label: "All projects", root: undefined as string | undefined };
    const where = roots.length === 1 ? { label: "", root: roots[0] } : await vscode.window.showQuickPick([all, ...roots.map((root) => ({ label: projectOf(root).name, root: root as string | undefined }))], { title: "For which project?" });
    if (!where) return;
    const here = where.root ?? this.collie.stage.root ?? roots[0];
    if (here) await this.write(here, !where.root, { id: idOfChange(`${where.root ? projectOf(where.root).name : "all"} ${says}`, monthOf(Date.now())), says: says.replace(/\.$/, ""), better }, trial);
  }

  private choose(id: string, choice: Choice): void {
    this.choices.set(id, { ...this.choices.get(id), ...choice });
  }

  /** What the person clicks about a change that is in the record. */
  async obey(what: Click, changes: Change[], pulls: Pull[], work: WorkIn): Promise<void> {
    const all = changes.filter((c) => c.id === what.id);
    const [change] = all;
    if (!change) return;
    // Two projects can have the same one, each in its own words. What the person decides counts for both.
    const drop = () => dropText({ ...change, records: all.flatMap((c) => c.records) });
    const { collie } = this;
    const { root, id } = change;
    const { trial } = trialIn(changes, pulls, work);
    const decide = (how: "keep" | "drop") => this.choose(id, { decided: { how, at: Date.now(), result: trial?.change === change ? betterText(trial) : "" } });
    switch (what.do) {
      case "isSmall":
        return this.choose(id, { size: "small" });
      case "isBig":
        return this.choose(id, { size: "big" });
      case "more":
        return this.choose(id, { hasMore: true });
      case "keep":
        return decide("keep");
      case "drop":
        decide("drop");
        return void (await collie.write(root, drop()));
      case "putBack":
        return void (await collie.write(root, drop()));
      case "itsTurn":
        return void (await collie.write(root, itsTurnText(change, change.isEverywhere ? collie.projectList.roots.filter((r) => r !== root) : [], untilDay(Date.now()))));
      case "test":
        return void (await collie.write(root, testText(change, { folder: collie.exams.folder, cases: casesFor(change, pulls) })));
      case "runOld": {
        const slipped = trial?.slipped.find(({ pull }) => pull.repo === what.repo && pull.number === what.number);
        if (slipped) await collie.write(root, testOneText(change, slipped.pull, slipped.points.map((p) => p.what)));
      }
    }
  }
}
