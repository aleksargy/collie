// The person answers what a chat asks, from Collie, without going there.

import * as vscode from "vscode";
import { NO, yes, type Ask, type Decision, type Open, type Question } from "./asks.ts";
import { inform } from "./messages.ts";
import type { Parts } from "./parts.ts";

/** Claude Code offers this with every question, too. */
const OTHER = "Something else…";
/** If the next question comes later than that, nobody takes it for the last one. */
const NEXT_MS = 60_000;
/** Nobody has read a question that came up only now. A click right then was for what was there before. */
const GLANCE_MS = 500;
/** Claude Code needs about so long until its list of chats knows of an answer. */
const HEARD_MS = 1200;

export class Answers {
  private readonly collie: Parts;
  /** When the person last answered each chat. */
  private readonly answeredAt = new Map<string, number>();
  /** What they said to each chat last, when they did that in Collie. */
  readonly last = new Map<string, { at: number; decision: Decision }>();

  constructor(collie: Parts) {
    this.collie = collie;
  }

  /** Allow or deny. Does nothing if the chat asks something else by now, or somebody has answered in the chat. */
  async reply(ask: Ask, isYes: boolean): Promise<void> {
    const open = this.collie.asks.of(ask.session);
    if (!open || JSON.stringify(open.ask) !== JSON.stringify(ask)) return void inform("That question has been answered already.");
    if (isYes && Date.now() - open.at < GLANCE_MS) return;
    await this.give(open, isYes ? yes(ask) : NO);
  }

  private async give(open: Open, decision: Decision): Promise<void> {
    this.answeredAt.set(open.ask.session, Date.now());
    this.last.set(open.ask.session, { at: Date.now(), decision });
    await open.answer(decision);
    this.collie.redraw();
    this.collie.lookAgain();
  }

  /** Whether the chat still counts as waiting only because its state was read before the person's answer. */
  isAnswered(session: string | undefined): boolean {
    const at = this.answeredAt.get(session ?? "");
    return at !== undefined && this.collie.chats.readAt < at + HEARD_MS && !this.collie.asks.of(session);
  }

  /** What became of the last question, if the chat asks the next one right after it. */
  saysNext(session: string | undefined): string | undefined {
    const open = this.collie.asks.of(session);
    const last = session === undefined ? undefined : this.last.get(session);
    if (!open || last?.decision.behavior !== "allow" || open.at - last.at > NEXT_MS) return undefined;
    return last.decision.updatedInput ? "Answered." : "Allowed.";
  }

  /** The same for the chat with this name, when someone clicks. `object` is what they saw. */
  async replyTo(session: string, object: string, isYes: boolean): Promise<void> {
    const open = this.collie.asks.of(session);
    if (!open || open.ask.object !== object) return void inform("That question has been answered already.");
    await this.reply(open.ask, isYes);
  }

  /** Lets the person choose an answer, one question after the other. False if they would rather go to the chat, which only `canGo` offers. */
  async choose(session: string, title: string, canGo = true): Promise<boolean> {
    const open = this.collie.asks.of(session);
    if (!open || open.ask.kind !== "question" || !open.ask.questions.length) return false;
    const answers: Record<string, string> = {};
    for (const question of open.ask.questions) {
      const answer = await askOne(question, title, canGo);
      if (answer === undefined) return true;
      if (answer === SHOW) return false;
      answers[question.question] = answer;
    }
    if (this.collie.asks.of(session)?.ask !== open.ask) {
      void inform("That question has been answered already.");
      return true;
    }
    await this.give(open, yes(open.ask, answers));
    return true;
  }
}

const SHOW = Symbol("show");

/** Undefined if they changed their mind. */
async function askOne({ question, choices, isMulti }: Question, title: string, canGo: boolean): Promise<string | typeof SHOW | undefined> {
  const show = "Go to the chat";
  const items = [
    ...choices.map(({ label, description }) => ({ label, detail: description })),
    ...(isMulti ? [] : [{ label: "", kind: vscode.QuickPickItemKind.Separator }, { label: OTHER }, ...(canGo ? [{ label: show }] : [])]),
  ];
  const options = { title, placeHolder: question, ignoreFocusOut: true };
  const picked = isMulti ? await vscode.window.showQuickPick(items, { ...options, canPickMany: true as const }) : await vscode.window.showQuickPick(items, options);
  if (!picked) return undefined;
  if (Array.isArray(picked)) return picked.map((p) => p.label).join(", ") || undefined;
  if (picked.label === show) return SHOW;
  if (picked.label !== OTHER) return picked.label;
  return (await vscode.window.showInputBox({ title, prompt: question, ignoreFocusOut: true })) || undefined;
}
