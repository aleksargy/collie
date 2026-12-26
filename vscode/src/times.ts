// Writes down when each chat works, and when it waits for the person. The ledger only knows what is going on now.

import * as fs from "node:fs";
import * as path from "node:path";
import * as vscode from "vscode";
import { isInterrupted } from "./agents.ts";
import { allow, isAllowed } from "./allowed.ts";
import type { Ask } from "./asks.ts";
import { GAP_MS } from "./ledger.ts";
import { ask } from "./messages.ts";
import type { Parts } from "./parts.ts";
import { projectOf } from "./projects.ts";
import type { Row } from "./rows.ts";
import { FIND_SAID, readSaid, type Said } from "./said.ts";
import { SharedMap } from "./sharedMap.ts";
import { run } from "./shell.ts";
import { idOf, reasonLines, type ReasonLine } from "./waitLines.ts";
import { AWAY_MS, LATELY_MS, plainRule, reasonsOf, type Stretch } from "./waits.ts";

/** One that isn't over. */
type Open = Omit<Stretch, "to"> & {
  /** The person sees it without a click, because the chat is in front of them. From then on it waits for nobody. */
  isSeen?: boolean;
  /** When the ledger says that this began. With another time, it is another one. */
  since?: number | undefined;
};

interface Now {
  /** When Collie looked last. */
  at: number;
  /** When the person last did something in VS Code. */
  activeAt: number;
  /** By the chat's id. */
  open: Record<string, Open>;
}

/** How often to write that nothing has changed, so that little is lost when VS Code quits. */
const EVERY_MS = 30_000;
/** Longer than this, nobody reads it in a list. */
const LONGEST = 200;

export class Times {
  private readonly collie: Parts;
  /** One line for each that is over. */
  private readonly log: string;
  private readonly file: string;
  /** The questions that the person had written down, by project and question, and when. */
  private readonly writtenDown: SharedMap<{ at: number }>;
  private now: Now | undefined;
  private writtenAt = 0;
  private known: { mark: string; all: Stretch[] } = { mark: "", all: [] };

  constructor(collie: Parts) {
    this.collie = collie;
    this.log = path.join(collie.shared.dir, "times.jsonl");
    this.file = path.join(collie.shared.dir, "times.json");
    this.writtenDown = new SharedMap(path.join(collie.shared.dir, "writtenDown.json"), ({ at }, now) => now - at > 2 * LATELY_MS);
  }

  /** Those of the last days, and those that are not over yet. */
  all(now = Date.now()): Stretch[] {
    const going = Object.values(this.now?.open ?? {}).filter((o) => !o.isSeen).map((o) => ended(o, now));
    return [...this.over(now), ...going];
  }

  private over(now: number): Stretch[] {
    const { at = now, activeAt = now } = this.now ?? {};
    return at - activeAt > AWAY_MS ? [...this.past, { what: "away", from: activeAt, to: at }] : this.past;
  }

  private get past(): Stretch[] {
    const { mtimeMs, size } = fs.statSync(this.log, { throwIfNoEntry: false }) ?? {};
    const mark = `${mtimeMs} ${size}`;
    if (mark !== this.known.mark) this.known = { mark, all: size === undefined ? [] : readLines(fs.readFileSync(this.log, "utf8")) };
    return this.known.all;
  }

  private tidy(now: number): void {
    const all = this.past;
    const young = all.filter((s) => s.to > now - LATELY_MS - AWAY_MS);
    if (young.length < all.length) fs.writeFileSync(this.log, young.map((s) => `${JSON.stringify(s)}\n`).join(""));
  }

  /** Called after each reading. Only Collie's own window does this, so that nothing is written twice. */
  async look(now = Date.now()): Promise<void> {
    const { chats, stage } = this.collie;
    if (!stage.isHere || !chats.isKnown) return;
    const isFirst = this.now === undefined;
    if (isFirst) this.tidy(now);
    const { focused, active } = vscode.window.state;
    const isThere = focused && active;
    const state = (this.now ??= this.read() ?? { at: now, activeAt: now, open: {} });
    // VS Code was closed, or the computer asleep.
    const wasGone = now - state.at > GAP_MS;
    const over: Stretch[] = [];
    const end = (session: string, to: number) => {
      const open = state.open[session]!;
      delete state.open[session];
      if (!open.isSeen && to > open.from) over.push(ended(open, to));
    };
    const before = { ...state.open };
    if (wasGone) for (const session of Object.keys(state.open)) end(session, state.at);
    if (isThere || (isFirst && wasGone)) {
      if (now - state.activeAt > AWAY_MS) over.push({ what: "away", from: state.activeAt, to: now });
      state.activeAt = now;
    }
    const rows = new Map(chats.rows.flatMap((r) => (r.entry.agent.sessionId ? [[r.entry.agent.sessionId, r] as const] : [])));
    for (const session of Object.keys(state.open)) if (!rows.has(session)) end(session, now);
    for (const [session, row] of rows) {
      const next = this.doing(row, now);
      const was = state.open[session];
      if (was && !(next && isSame(was, next))) end(session, now);
      if (!next) continue;
      const rest = before[session];
      state.open[session] ??= { ...next, session, ...(wasGone && rest && isSame(rest, next) ? { isRest: true, isSeen: rest.isSeen ?? false } : {}) };
      const open = state.open[session]!;
      // Collie may only read a moment later what the chat asks.
      if (next.verb) Object.assign(open, { what: next.what, verb: next.verb, object: next.object, rules: next.rules });
      if (next.what !== "look" || open.isSeen || !isThere || !this.isInFront(row)) continue;
      if (now > open.from) over.push(ended(open, now));
      open.isSeen = true;
    }
    state.at = now;
    for (const s of over) this.write(await this.withAnswer(s, rows.get(s.session ?? "")));
    if (over.length || Object.keys(state.open).length !== Object.keys(before).length || now - this.writtenAt > EVERY_MS) this.save(now);
  }

  private isInFront({ key }: Row): boolean {
    return this.collie.chatPane.onShow.key === key;
  }

  /** What the chat does now. Undefined if it neither works nor waits. */
  private doing({ bucket, root, entry: { agent, since } }: Row, now: number): Open | undefined {
    if (bucket === "working") return { what: "work", from: now, root, since };
    if (bucket === "finished") return { what: "look", from: now, root, since };
    if (bucket === "quiet" || isInterrupted(agent)) return undefined;
    const ask = this.collie.asks.of(agent.sessionId)?.ask;
    return { ...(ask ? aboutOf(ask) : { what: "allow" }), from: now, root, since };
  }

  /** Whether the person said yes, and what they answered. */
  private async withAnswer(s: Stretch, row: Row | undefined): Promise<Stretch> {
    if ((s.what !== "allow" && s.what !== "answer") || !s.object || !s.session) return s;
    const { at = 0, decision } = this.collie.answers.last.get(s.session) ?? {};
    const answers = decision?.behavior === "allow" ? decision.updatedInput?.answers : undefined;
    const here: Said | undefined = decision && at >= s.from ? { isYes: decision.behavior === "allow", ...(answers ? { answer: Object.values(answers).join(", ") } : {}) } : undefined;
    const said = here ?? (await this.saidInChat(s, row).catch((e: Error) => void this.collie.log.warn(`What you answered: ${e.message}`)));
    return said ? { ...s, ...said } : s;
  }

  // What would help

  reasons(now = Date.now()): ReasonLine[] {
    const isSettled = ({ what, root, object, from }: Stretch) => what === "answer" && (this.writtenDown.get(`${root} ${object}`)?.at ?? 0) > from;
    return reasonLines(this.over(now).filter((s) => !isSettled(s)), now, isAllowed, this.collie.settings.remindAfter > 0);
  }

  /** Asks first, and says what goes where. */
  async allowAlways(root: string, id: string): Promise<void> {
    const reason = reasonsOf(this.over(Date.now()), Date.now()).find((r) => r.root === root && idOf(r) === id);
    if (!reason?.rules) return;
    const { name } = projectOf(root);
    const detail = `Claude won't ask any more before it does this. ${reason.rules.length > 1 ? "The rules" : "The rule"} ${reason.rules.join(" and ")} ${reason.rules.length > 1 ? "go" : "goes"} into .claude/settings.local.json in ${name}, where you can take ${reason.rules.length > 1 ? "them" : "it"} out again.`;
    if (await ask(`Always allow “${reason.rules.map(plainRule).join("” and “")}” in ${name}?`, detail, "Always Allow")) await allow(root, reason.rules);
    this.collie.draw();
  }

  /** A new chat does that, and its work is in the Inbox like any other. */
  async writeDown(root: string, question: string, task: string): Promise<void> {
    if ((await this.collie.handoffs.start(root, task)) !== undefined) this.writtenDown.set(`${root} ${question}`, { at: Date.now() });
    this.collie.draw();
  }

  private async saidInChat({ session, object, from }: Stretch, row: Row | undefined): Promise<Said | undefined> {
    if (!row || !/^[\w-]+$/.test(session!)) return undefined;
    const lines = (await run(row.entry.agent.container, FIND_SAID, [session!])).toString("utf8").split("\n");
    return readSaid(lines, object!, from, row.entry.agent.cwd);
  }

  private read(): Now | undefined {
    try {
      return JSON.parse(fs.readFileSync(this.file, "utf8")) as Now;
    } catch {
      return undefined; // the first time
    }
  }

  private save(now: number): void {
    this.writtenAt = now;
    fs.writeFileSync(`${this.file}.tmp`, JSON.stringify(this.now));
    fs.renameSync(`${this.file}.tmp`, this.file);
  }

  private write(s: Stretch): void {
    fs.appendFileSync(this.log, `${JSON.stringify(s)}\n`);
  }
}

const KINDS = { permission: "allow", question: "answer", plan: "plan" } as const;

function aboutOf({ kind, verb, object, rules }: Ask): Pick<Stretch, "what" | "verb" | "object" | "rules"> {
  return { what: KINDS[kind], verb, object: object.slice(0, LONGEST), ...(rules ? { rules } : {}) };
}

function ended({ isSeen: _, since: __, ...open }: Open, to: number): Stretch {
  return { ...open, to };
}

/** Before Collie has read what the chat asks, it can be anything. */
function isSame(a: Open, b: Open): boolean {
  if (a.since !== b.since) return false;
  if (a.what !== b.what && !(a.what === "allow" && !a.verb && b.what !== "work" && b.what !== "look")) return false;
  return !a.object || !b.object || a.object === b.object;
}

/** The last line can be half written. */
function readLines(text: string): Stretch[] {
  return text.split("\n").flatMap((line) => {
    try {
      return line ? [JSON.parse(line) as Stretch] : [];
    } catch {
      return [];
    }
  });
}
