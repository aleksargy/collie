// A tab to read a chat in that doesn't run in this window's chat on the right: outside VS Code, or by Collie itself. It has
// what was said, where to write in it, and all of what it asks, with the buttons for that.
// Claude Code could open the chat too, but then two of its processes would write to the same chat.

import * as fs from "node:fs";
import * as vscode from "vscode";
import type { Ask } from "./asks.ts";
import type { Theme } from "./themes.ts";
import { conversationIn } from "./transcripts.ts";
import { foldersOf, logoOf, pageHtml } from "./webPage.ts";
import { wholeOf, type Part, type WholeAsk } from "./wholeAsk.ts";

export interface Chat {
  /** Of its row. */
  key: string;
  title: string;
  session: string | undefined;
  /** Collie runs it. Once Claude is done, it can go on in the chat on the right. */
  isOwn: boolean;
  /** What Claude Code writes down of it. */
  file: string;
  /** Where it runs, in a sentence. */
  where: string;
  url?: string;
}

/** What the tab shows. */
export interface Page {
  theme: Theme;
  title: string;
  where: string;
  url?: string;
  /** For example "Claude is working." */
  state: string;
  said: { who: string; html?: string; text?: string; did: string }[];
  asks?: Asked;
  /** It can go on in the chat on the right now. */
  canOpen?: boolean;
  /** How often someone came here for what the chat asks. */
  visits: number;
}

export interface Asked extends WholeAsk {
  /** Another number for each question. */
  id: number;
  parts: (Part & { html?: string })[];
  /** There is more to say to it than yes or no. */
  isQuestion: boolean;
  /** What became of the question before, if this one came right after it. */
  next?: string;
}

/** What someone clicked. `id` is that of the question in sight. */
export type Do = { do: "ready" | "open" } | { do: "allow" | "deny" | "choose"; id: number };

export interface Surroundings {
  extension: vscode.Uri;
  theme: () => Theme;
  /** Undefined once the chat isn't running any more. */
  stateOf: (key: string) => string | undefined;
  askOf: (session: string | undefined) => Ask | undefined;
  /** What became of the question before that, if it was only a moment ago. */
  saysNext: (session: string | undefined) => string | undefined;
  isAtWork: (session: string | undefined) => boolean;
  answer: (ask: Ask, isYes: boolean) => Promise<void>;
  choose: (session: string, title: string) => Promise<unknown>;
  /** Goes to the chat with this row. */
  open: (key: string) => Promise<void>;
  failed: (e: unknown) => void;
  /** The tab came in sight, or went out of it. */
  onChange: () => void;
}

export class Reading implements vscode.Disposable {
  private readonly around: Surroundings;
  private tab: vscode.WebviewPanel | undefined;
  private chat: Chat | undefined;
  private said: Page["said"] = [];
  private size = -1;
  private visits = 0;
  /** The question in sight, and what the tab shows of it. */
  private asked: { ask: Ask; text: string; page: Omit<Asked, "next"> } | undefined;
  private questions = 0;

  constructor(around: Surroundings) {
    this.around = around;
  }

  /** The row of the chat that is open here. */
  get key(): string | undefined {
    return this.chat?.key;
  }

  /** The same, if its tab is in sight. */
  get inSight(): string | undefined {
    return this.tab?.visible ? this.chat?.key : undefined;
  }

  dispose(): void {
    const { tab } = this;
    this.forget();
    tab?.dispose();
  }

  async show(chat: Chat): Promise<void> {
    const old = chat.key === this.chat?.key ? undefined : this.tab;
    if (old) this.forget();
    this.chat = chat;
    this.tab ??= this.open(chat.title);
    // With the keyboard: what someone types is meant for this chat, so it shouldn't go to the one on the right.
    this.tab.reveal();
    // Last, because without any tab the window takes the room of the files away, and the keyboard with it.
    old?.dispose();
    this.visits++;
    await this.draw();
  }

  /** For when this chat opens in Claude Code's chat. */
  leave(session: string | undefined): void {
    if (session !== undefined && this.chat?.session === session) this.tab?.dispose();
  }

  private forget(): void {
    this.tab = this.chat = this.asked = undefined;
    this.said = [];
    this.size = -1;
  }

  /** Called every few seconds. */
  async draw(): Promise<void> {
    const { chat, tab } = this;
    if (!chat || !tab?.visible) return;
    const size = fs.statSync(chat.file, { throwIfNoEntry: false })?.size ?? 0;
    if (size !== this.size) {
      const said = conversationIn(chat.file).map(async ({ who, text, at, did }) => ({
        who: `${who === "person" ? "You" : "Claude"}${at ? ` · ${new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}` : ""}`,
        ...(who === "person" ? { text } : { html: await vscode.commands.executeCommand<string>("markdown.api.render", text) }),
        did: Object.entries(did).map(([tool, n]) => (n > 1 ? `${tool} ×${n}` : tool)).join(", "),
      }));
      const all = await Promise.all(said);
      if (this.chat !== chat) return; // someone went to another one meanwhile
      this.said = all;
      this.size = size;
    }
    const { key, title, session, isOwn, where, url } = chat;
    const { stateOf, saysNext, isAtWork, theme } = this.around;
    const [asks, next] = [await this.look(chat), saysNext(session)];
    if (this.chat !== chat) return;
    void tab.webview.postMessage({
      theme: theme(),
      title,
      where,
      ...(url ? { url } : {}),
      state: stateOf(key) ?? "This chat has ended.",
      said: this.said,
      ...(asks ? { asks: { ...asks, ...(next ? { next } : {}) } } : {}),
      ...(isOwn && !isAtWork(session) ? { canOpen: true } : {}),
      visits: this.visits,
    } satisfies Page);
  }

  /** What the chat asks now. */
  private async look({ session }: Chat): Promise<Omit<Asked, "next"> | undefined> {
    const ask = this.around.askOf(session);
    if (!ask) return (this.asked = undefined);
    const text = JSON.stringify(ask);
    if (this.asked?.text === text) return this.asked.page;
    const file = ask.input.file_path;
    const whole = wholeOf(ask, typeof file === "string" && fs.existsSync(file));
    const parts = whole.parts.map(async (p) => (p.look === "plan" ? { ...p, html: await vscode.commands.executeCommand<string>("markdown.api.render", p.text) } : p));
    const page = { ...whole, id: ++this.questions, parts: await Promise.all(parts), isQuestion: ask.kind === "question" };
    if (this.chat?.session === session) this.asked = { ask, text, page };
    return page;
  }

  private async click(what: Do): Promise<void> {
    const { asked, chat } = this;
    if (what.do === "open") return chat && this.around.open(chat.key);
    // Not for a question that came up while the click was on its way.
    if ("id" in what && asked && asked.page.id === what.id) {
      if (what.do === "choose") await this.around.choose(asked.ask.session, chat?.title ?? "");
      else await this.around.answer(asked.ask, what.do === "allow");
    }
    await this.draw();
  }

  private open(title: string): vscode.WebviewPanel {
    const tab = vscode.window.createWebviewPanel("collie.reading", title, vscode.ViewColumn.One, { enableScripts: true, enableFindWidget: true, retainContextWhenHidden: true, localResourceRoots: foldersOf(this.around.extension) });
    const { webview } = tab;
    tab.iconPath = logoOf(this.around.extension);
    webview.onDidReceiveMessage((what: Do) => this.click(what).catch(this.around.failed));
    // It isn't drawn while nobody sees it.
    tab.onDidChangeViewState(() => {
      this.around.onChange();
      this.draw().catch(this.around.failed);
    });
    tab.onDidDispose(() => {
      if (this.tab !== tab) return;
      this.forget();
      this.around.onChange();
    });
    // What was said can hold any HTML.
    webview.html = pageHtml(webview, this.around.extension, "reading", this.around.theme(), ["buttons", "reading"]);
    return tab;
  }
}
