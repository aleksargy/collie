// A tab to read a chat in that runs outside VS Code: what was said in it, and where to write in it.
// Claude Code could open the chat too, but then two of its processes would write to the same chat.

import * as fs from "node:fs";
import * as vscode from "vscode";
import type { Theme } from "./themes.ts";
import { conversationIn } from "./transcripts.ts";

export interface Chat {
  /** Of its row. */
  key: string;
  title: string;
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
}

export interface Surroundings {
  extension: vscode.Uri;
  theme: () => Theme;
  /** Undefined once the chat isn't running any more. */
  stateOf: (key: string) => string | undefined;
}

export class Reading implements vscode.Disposable {
  private readonly around: Surroundings;
  private tab: vscode.WebviewPanel | undefined;
  private chat: Chat | undefined;
  private said: Page["said"] = [];
  private size = -1;

  constructor(around: Surroundings) {
    this.around = around;
  }

  /** The row of the chat that is open here. */
  get key(): string | undefined {
    return this.chat?.key;
  }

  dispose(): void {
    this.tab?.dispose();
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
    await this.draw();
  }

  private forget(): void {
    this.tab = this.chat = undefined;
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
      this.said = await Promise.all(said);
      this.size = size;
    }
    const { title, where, url } = chat;
    const state = this.around.stateOf(chat.key) ?? "This chat has ended.";
    void tab.webview.postMessage({ theme: this.around.theme(), title, where, ...(url ? { url } : {}), state, said: this.said } satisfies Page);
  }

  private open(title: string): vscode.WebviewPanel {
    const [media, dist] = ["media", "dist"].map((dir) => vscode.Uri.joinPath(this.around.extension, dir)) as [vscode.Uri, vscode.Uri];
    const tab = vscode.window.createWebviewPanel("collie.reading", title, vscode.ViewColumn.One, { enableScripts: true, enableFindWidget: true, retainContextWhenHidden: true, localResourceRoots: [media, dist] });
    const { webview } = tab;
    webview.onDidReceiveMessage(() => this.draw());
    tab.onDidDispose(() => {
      if (this.tab === tab) this.forget();
    });
    const file = (dir: vscode.Uri, name: string) => String(webview.asWebviewUri(vscode.Uri.joinPath(dir, name)));
    // What was said can hold any HTML. It can't run anything, load anything or send anything.
    const allow = `default-src 'none'; base-uri 'none'; form-action 'none'; style-src ${webview.cspSource}; script-src ${webview.cspSource}`;
    webview.html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${allow}">
<meta name="viewport" content="width=device-width">
<link rel="stylesheet" href="${file(media, "themes.css")}">
<link rel="stylesheet" href="${file(media, "reading.css")}">
<title>Collie</title>
</head>
<body data-theme="${this.around.theme()}"><script src="${file(dist, "reading.js")}"></script></body>
</html>`;
    return tab;
  }
}
