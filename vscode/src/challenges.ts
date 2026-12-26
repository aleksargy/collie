// Has a fresh Claude challenge a spec or a plan before anything is built, and shows what it found in a tab of its own.
// The person picks which findings count, and only those go back to the chat that wrote it. Nothing goes by itself.
// What the fresh Claude is told, and what goes back, is in challenge.ts.

import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import * as vscode from "vscode";
import { challengeText, countOf, FINDINGS_SCHEMA, picked, readFindings, sendText, type Choice, type Finding, type Round, type Spec } from "./challenge.ts";
import { readOnly } from "./handoffs.ts";
import { complain, inform } from "./messages.ts";
import type { Parts } from "./parts.ts";
import { projectOf } from "./projects.ts";
import type { Row } from "./rows.ts";
import { SharedMap } from "./sharedMap.ts";
import type { Theme } from "./themes.ts";

const KEEP_MS = 30 * 24 * 60 * 60_000;
/** Of a project's chats, so many of the latest are asked whether they wrote a spec. */
const MOST_ASKED = 12;
const BUCKETS: Record<Row["bucket"], string> = { needs: "needs you", working: "working", finished: "done", quiet: "" };

/** What the tab shows. */
export interface ChallengePage {
  theme: Theme;
  title: string;
  /** In the project, or missing for a plan. */
  file?: string;
  project: string;
  /** Who wrote it, if anybody knows. */
  author?: string;
  /** For a plan: whether the chat that wrote it waits with this one now, with a new one, or not at all. */
  waits?: "this" | "new" | "none";
  /** 1 for the first. */
  number: number;
  /** When the fresh Claude began, while it is at it. */
  runningSince?: number;
  round?: Round;
  /** Of the round before: the findings that are dealt with now. */
  fixed: string[];
  /** Whether the spec changed since this round began. */
  hasChanged: boolean;
  count: string;
}

/** What the person did in the tab. `n` is the number of a finding, from 1. */
export type ChallengeClick =
  | { do: "ready" | "send" | "again" | "stop" | "author" | "openSpec" | "copy" }
  | { do: "pick"; n: number; choice: Choice | "" }
  | { do: "note"; n: number; text: string }
  | { do: "openFile"; file: string; line?: number };

export class Challenges implements vscode.Disposable {
  private readonly collie: Parts;
  private readonly extension: vscode.Uri;
  private readonly saved: SharedMap<Spec>;
  private readonly tabs = new Map<string, vscode.WebviewPanel>();

  constructor(collie: Parts, extension: vscode.Uri) {
    this.collie = collie;
    this.extension = extension;
    this.saved = new SharedMap(path.join(collie.shared.dir, "challenges.json"), (spec, now) => now - (spec.rounds.at(-1)?.at ?? 0) > KEEP_MS);
  }

  dispose(): void {
    for (const tab of this.tabs.values()) tab.dispose();
  }

  // Where it begins

  /** A spec in a file: the one given, or the one on show. `author` is the chat that wrote it, if the person said so. */
  async challengeFile(uri?: vscode.Uri, author?: Row): Promise<void> {
    const file = (uri ?? vscode.window.activeTextEditor?.document.uri)?.fsPath;
    if (!file) return void inform("Open the spec first, or right-click it in the files.");
    const root = this.rootOf(file);
    if (!root) return void inform("Collie can only challenge a spec in one of the projects on your list.");
    const id = `file:${file}`;
    const known = this.saved.get(id);
    const writer = author ? { session: author.entry.agent.sessionId ?? "", title: author.title } : (known?.author ?? (await this.authorOf(root, file)));
    const spec: Spec = { root, file: path.relative(root, file), title: path.basename(file), rounds: [], ...known, ...(writer?.session ? { author: writer } : {}) };
    await this.begin(id, spec, hashOf(readText(file)));
  }

  /** The plan that this chat waits with, for the person to say yes to. */
  async challengePlan(row: Row, isAgain = false): Promise<void> {
    const session = row.entry.agent.sessionId;
    const { ask } = this.collie.asks.of(session)?.ask.kind === "plan" ? this.collie.asks.of(session)! : {};
    const { plan: words, planFilePath } = ask?.input ?? {};
    // Newer versions of Claude Code keep the plan in a file, too.
    const plan = (typeof words === "string" ? words : typeof planFilePath === "string" && !row.entry.agent.container ? readText(planFilePath) : "").trim();
    if (!session || !plan) return void inform(`“${row.title}” doesn't wait with a plan any more.`);
    const id = `plan:${session}`;
    const known = this.saved.get(id);
    const spec: Spec = { root: row.root, rounds: [], ...known, title: `the plan of “${row.title}”`, plan, author: { session, title: row.title } };
    await this.begin(id, spec, hashOf(plan), isAgain);
  }

  /** Shows the last round, unless it is over and the spec has changed since. Then a fresh Claude goes at it again. */
  private async begin(id: string, spec: Spec, hash: string, isAgain = false): Promise<void> {
    const last = spec.rounds.at(-1);
    this.saved.set(id, spec);
    const isOver = isAgain || !last || last.sentAt !== undefined || last.problem !== undefined || last.hash !== hash;
    this.show(id);
    if (!this.isRunning(spec) && isOver) await this.run(id, hash);
  }

  private rootOf(file: string): string | undefined {
    const roots = this.collie.projectList.roots.filter((r) => file.startsWith(r.endsWith(path.sep) ? r : r + path.sep));
    return roots.sort((a, b) => b.length - a.length)[0];
  }

  /** The chat of the project that last changed the file. */
  private async authorOf(root: string, file: string): Promise<Spec["author"]> {
    const { chats, work } = this.collie;
    const rows = chats.shown.filter((r) => r.root === root && r.entry.agent.sessionId).sort((a, b) => b.at - a.at).slice(0, MOST_ASKED);
    let best: { row: Row; last: string } | undefined;
    for (const row of rows) {
      await work.lookAt(row).catch(() => undefined);
      const change = work.changesOf(row.key).find((c) => c.file === file);
      if (change && (!best || change.last > best.last)) best = { row, last: change.last };
    }
    return best && { session: best.row.entry.agent.sessionId!, title: best.row.title };
  }

  /** The specs that this chat wrote or changed, in its project. */
  specsOf(row: Row): string[] {
    return this.collie.work
      .changesOf(row.key)
      .filter((c) => c.kind !== "deleted" && /\.(md|markdown|mdx)$/i.test(c.file) && c.file.startsWith(row.root + path.sep))
      .map((c) => path.relative(row.root, c.file));
  }

  // The fresh Claude

  /** In this window, it is still starting until it has a session. */
  private isRunning(spec: Spec | undefined): boolean {
    const { running } = spec ?? {};
    return running !== undefined && (running.window !== process.pid || running.session === undefined || this.collie.runs.isAtWork(running.session));
  }

  /** Called after each reading: a window that ran one is gone, for example. */
  follow(): void {
    const windows = this.collie.windows.all().map((w) => w.pid);
    for (const [id, spec] of this.saved.all) {
      const { running } = spec;
      if (!running) continue;
      const isGone = running.window === process.pid ? !this.collie.runs.isAtWork(running.session) && running.session !== undefined : !windows.includes(running.window);
      if (isGone) this.change(id, (s) => ({ ...s, rounds: endLast(s.rounds, { problem: "It stopped before it was done." }), running: undefined }));
    }
    for (const id of this.tabs.keys()) this.draw(id);
  }

  private async run(id: string, hash: string): Promise<void> {
    const { runs, stage } = this.collie;
    const spec = this.saved.get(id)!;
    const last = spec.rounds.at(-1);
    const round: Round = { at: Date.now(), findings: [], fixed: [], picks: {}, notes: {}, hash };
    this.change(id, (s) => ({ ...s, rounds: [...s.rounds, round], running: { window: process.pid } }));
    const where = await stage.commandFor(spec.root).catch((e: Error) => void complain(e.message));
    if (!where) return this.change(id, (s) => ({ ...s, rounds: endLast(s.rounds, { problem: "Claude Code couldn't start in this project." }), running: undefined }));
    // The last round only counts when the person saw it.
    const before = last && !last.problem ? last : undefined;
    const run = runs.start(where.command, { root: spec.root, text: challengeText(spec, before), reviews: id, title: `Challenge: ${spec.title}`, container: where.container, args: readOnly(FINDINGS_SCHEMA) });
    this.change(id, (s) => ({ ...s, running: { window: process.pid, session: run.session } }));
    const { answer, problem, isStopped } = await run.ended;
    const found = readFindings(answer);
    const end = isStopped ? { problem: "You stopped it." } : found ? { ...found, fixed: found.fixed.filter((n) => before && n <= before.findings.length) } : { problem: `It didn't work. ${problem ?? ""}`.trim() };
    this.change(id, (s) => ({ ...s, rounds: endLast(s.rounds, end), running: undefined }));
    this.collie.lookAgain();
    if (!found || isStopped) return;
    const tab = this.tabs.get(id);
    if (tab?.visible) return;
    const choice = await inform(`The challenge of ${spec.title} is done: ${countOf(found.findings)}.`, "Show");
    if (choice) this.show(id);
  }

  private change(id: string, how: (spec: Spec) => Spec): void {
    const spec = this.saved.get(id);
    if (!spec) return;
    const { running, ...rest } = how(spec);
    this.saved.set(id, running ? { ...rest, running } : rest);
    this.draw(id);
  }

  // Back to the chat that wrote it

  private async send(id: string): Promise<void> {
    const spec = this.saved.get(id);
    const round = spec?.rounds.at(-1);
    if (!spec || !round || round.endedAt === undefined) return;
    if (!picked(round).length) return void inform("Pick the findings that count first.");
    const text = sendText(spec, round);
    const author = spec.author ?? (await this.chooseAuthor(id));
    if (!author) return;
    const { asks, chats, handoffs } = this.collie;
    // A plan that still waits gets a no, with what to change, and Claude goes on with it.
    const open = spec.plan ? asks.of(author.session) : undefined;
    let isSent = false;
    if (open?.ask.kind === "plan" && open.ask.input.plan === spec.plan) {
      await open.answer({ behavior: "deny", message: text, interrupt: false });
      this.collie.lookAgain();
      isSent = true;
    } else {
      const row = chats.known.find((r) => r.entry.agent.sessionId === author.session);
      if (row) isSent = await handoffs.tell(row, text);
      else {
        await vscode.env.clipboard.writeText(text);
        void inform(`Collie can't find “${author.title}” any more. The findings are copied, so that you can paste them.`);
      }
    }
    if (isSent) this.change(id, (s) => ({ ...s, rounds: [...s.rounds.slice(0, -1), { ...s.rounds.at(-1)!, sentAt: Date.now() }] }));
  }

  /** Undefined if they would rather not. */
  private async chooseAuthor(id: string): Promise<Spec["author"]> {
    const spec = this.saved.get(id);
    if (!spec) return undefined;
    const rows = this.collie.chats.shown.filter((r) => r.root === spec.root && r.entry.agent.sessionId).sort((a, b) => b.at - a.at);
    if (!rows.length) return void inform(`${projectOf(spec.root).name} has no chat to send it to. Use Copy, and paste it where you like.`);
    const items = rows.map((row) => ({ label: row.title, description: BUCKETS[row.bucket], row }));
    const picked = await vscode.window.showQuickPick(items, { title: `Which chat wrote ${spec.title}?`, placeHolder: "The findings that count go to this chat.", ignoreFocusOut: true });
    if (!picked) return undefined;
    const author = { session: picked.row.entry.agent.sessionId!, title: picked.row.title };
    this.change(id, (s) => ({ ...s, author }));
    return author;
  }

  private async copy(id: string): Promise<void> {
    const spec = this.saved.get(id);
    const round = spec?.rounds.at(-1);
    if (!spec || !round) return;
    const all = picked(round).length ? round : { ...round, picks: Object.fromEntries(round.findings.map((_, i) => [i + 1, "send" as const])) };
    await vscode.env.clipboard.writeText(sendText(spec, all));
    void inform(picked(round).length ? "The findings that you picked are copied." : "All findings are copied.");
  }

  // The tab

  show(id: string): void {
    const known = this.tabs.get(id);
    if (known) known.reveal(undefined, true);
    else this.tabs.set(id, this.open(id));
    this.draw(id);
  }

  private draw(id: string): void {
    const tab = this.tabs.get(id);
    const spec = this.saved.get(id);
    if (!tab || !spec) return;
    void tab.webview.postMessage(this.pageOf(spec));
  }

  private pageOf(spec: Spec): ChallengePage {
    const { rounds, author, file, plan, root, title } = spec;
    const isRunning = this.isRunning(spec);
    const last = rounds.at(-1);
    // While a fresh Claude is at it, the round before is still worth reading.
    const round = isRunning ? rounds.at(-2) : last;
    const before = rounds[rounds.indexOf(round!) - 1];
    const fixed = round && before ? round.fixed.map((n) => before.findings[n - 1]?.title ?? "").filter(Boolean) : [];
    const now = file ? hashOf(readText(path.join(root, file))) : hashOf(plan ?? "");
    const hasChanged = round !== undefined && round.hash !== now;
    const open = author && plan ? this.collie.asks.of(author.session) : undefined;
    return {
      theme: this.collie.settings.theme,
      title,
      ...(file ? { file } : {}),
      project: projectOf(root).name,
      ...(author ? { author: author.title } : {}),
      ...(plan ? { waits: open?.ask.kind !== "plan" ? "none" : open.ask.input.plan === plan ? "this" : "new" } : {}),
      number: Math.max(1, rounds.indexOf(round!) + 1),
      ...(isRunning && last ? { runningSince: last.at } : {}),
      ...(round ? { round } : {}),
      fixed,
      hasChanged,
      count: round?.endedAt ? countOf(round.findings) : "",
    };
  }

  private open(id: string): vscode.WebviewPanel {
    const spec = this.saved.get(id)!;
    const [media, dist] = ["media", "dist"].map((dir) => vscode.Uri.joinPath(this.extension, dir)) as [vscode.Uri, vscode.Uri];
    const tab = vscode.window.createWebviewPanel("collie.challenge", `Challenge: ${spec.title}`, { viewColumn: vscode.ViewColumn.One, preserveFocus: true }, { enableScripts: true, enableFindWidget: true, retainContextWhenHidden: true, localResourceRoots: [media, dist] });
    const { webview } = tab;
    webview.onDidReceiveMessage((click: ChallengeClick) => this.clicked(id, click).catch((e) => this.collie.failed(e)));
    tab.onDidDispose(() => {
      if (this.tabs.get(id) === tab) this.tabs.delete(id);
    });
    tab.onDidChangeViewState(() => this.draw(id));
    const file = (dir: vscode.Uri, name: string) => String(webview.asWebviewUri(vscode.Uri.joinPath(dir, name)));
    // The findings are text from a model: they only ever go into the page as text.
    const allow = `default-src 'none'; base-uri 'none'; form-action 'none'; style-src ${webview.cspSource}; script-src ${webview.cspSource}`;
    webview.html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${allow}">
<meta name="viewport" content="width=device-width">
<link rel="stylesheet" href="${file(media, "themes.css")}">
<link rel="stylesheet" href="${file(media, "challenge.css")}">
<title>Collie</title>
</head>
<body data-theme="${this.collie.settings.theme}"><script src="${file(dist, "challenge.js")}"></script></body>
</html>`;
    return tab;
  }

  private async clicked(id: string, click: ChallengeClick): Promise<void> {
    const spec = this.saved.get(id);
    if (!spec) return;
    const round = spec.rounds.at(-1);
    const setRound = (how: (r: Round) => Round) => this.change(id, (s) => ({ ...s, rounds: [...s.rounds.slice(0, -1), how(s.rounds.at(-1)!)] }));
    switch (click.do) {
      case "ready":
        return this.draw(id);
      case "pick":
        if (!round || this.isRunning(spec)) return;
        return setRound((r) => {
          const picks = { ...r.picks };
          if (click.choice) picks[click.n] = click.choice;
          else delete picks[click.n];
          return { ...r, picks };
        });
      case "note":
        if (!round || this.isRunning(spec)) return;
        return setRound((r) => ({ ...r, notes: { ...r.notes, [click.n]: click.text.slice(0, 4000) } }));
      case "send":
        return this.send(id);
      case "copy":
        return this.copy(id);
      case "again": {
        if (this.isRunning(spec)) return;
        if (spec.plan) {
          const row = this.collie.chats.known.find((r) => r.entry.agent.sessionId === spec.author?.session);
          return row ? this.challengePlan(row, true) : void inform("That chat is gone.");
        }
        return this.run(id, hashOf(readText(path.join(spec.root, spec.file!))));
      }
      case "stop":
        return this.collie.runs.stop(spec.running?.session);
      case "author":
        return void (await this.chooseAuthor(id));
      case "openSpec":
        if (spec.file) await vscode.window.showTextDocument(vscode.Uri.file(path.join(spec.root, spec.file)), { preview: true });
        else {
          const row = this.collie.chats.known.find((r) => r.entry.agent.sessionId === spec.author?.session);
          if (row) await this.collie.navigation.open(row);
        }
        return;
      case "openFile": {
        const file = path.resolve(spec.root, click.file);
        if (!file.startsWith(spec.root + path.sep) || !fs.existsSync(file)) return void inform(`${click.file} isn't in ${projectOf(spec.root).name}.`);
        const at = new vscode.Position(Math.max(0, (click.line ?? 1) - 1), 0);
        await vscode.window.showTextDocument(vscode.Uri.file(file), { preview: true, selection: new vscode.Range(at, at) });
        return;
      }
    }
  }
}

/** Ends the round that is at work. */
function endLast(rounds: Round[], end: { findings?: Finding[]; fixed?: number[]; problem?: string }): Round[] {
  const last = rounds.at(-1);
  if (!last || last.endedAt !== undefined) return rounds;
  return [...rounds.slice(0, -1), { ...last, ...end, endedAt: Date.now() }];
}

function readText(file: string): string {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return "";
  }
}

function hashOf(what: string): string {
  return createHash("sha1").update(what).digest("hex").slice(0, 16);
}
