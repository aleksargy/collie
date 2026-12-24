// Collie's pane, behind its icon in the bar on the far left.

import * as vscode from "vscode";
import { warn } from "./messages.ts";
import type { Click, Drawing, Order } from "./pane.ts";

const VIEW = "collie.pane";
/** Up to 0.4, the overview was a tab. VS Code brings that back after an update. */
const OLD_TAB = "collie.cockpit";

export interface Surroundings {
  extension: vscode.Uri;
  drawing: () => Drawing;
  click: (click: Click) => unknown;
  onShow: () => void;
}

export class PaneView implements vscode.Disposable, vscode.WebviewViewProvider {
  private readonly around: Surroundings;
  private readonly disposables: vscode.Disposable[];
  private view: vscode.WebviewView | undefined;
  /** What the page has. */
  private drawn = "";
  /** What the page should do once it is there. */
  private waiting: Order[] = [];
  private isReady = false;
  private needs = 0;
  private heading = "";

  constructor(around: Surroundings) {
    this.around = around;
    this.disposables = [
      vscode.window.registerWebviewViewProvider(VIEW, this),
      vscode.window.registerWebviewPanelSerializer(OLD_TAB, { deserializeWebviewPanel: async (tab) => tab.dispose() }),
    ];
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
  }

  get visible(): boolean {
    return this.view?.visible ?? false;
  }

  draw(): void {
    if (!this.visible) return;
    const drawing = this.around.drawing();
    const text = JSON.stringify(drawing);
    if (text === this.drawn) return;
    this.drawn = text;
    void this.view!.webview.postMessage(drawing);
  }

  order(order: Order): void {
    if (this.isReady) void this.view!.webview.postMessage(order);
    else this.waiting.push(order);
  }

  /** The number on Collie's icon, and the words above the pane. */
  sayHowMany(needs: number, heading: string): void {
    Object.assign(this, { needs, heading });
    if (!this.view) return;
    this.view.title = heading;
    this.view.badge = needs ? { value: needs, tooltip: needs === 1 ? "1 chat needs you" : `${needs} chats need you` } : undefined;
  }

  resolveWebviewView(view: vscode.WebviewView): void {
    const { extension, click, onShow } = this.around;
    const [media, dist] = [vscode.Uri.joinPath(extension, "media"), vscode.Uri.joinPath(extension, "dist")];
    const { webview } = view;
    this.view = view;
    webview.options = { enableScripts: true, localResourceRoots: [media, dist] };
    webview.onDidReceiveMessage((message: Click) => {
      if (message.do !== "ready") return click(message);
      this.drawn = "";
      this.draw();
      this.isReady = true;
      for (const order of this.waiting.splice(0)) this.order(order);
    });
    view.onDidChangeVisibility(() => {
      if (!view.visible) return;
      this.draw();
      onShow();
    });
    view.onDidDispose(() => {
      if (this.view !== view) return;
      this.view = undefined;
      this.isReady = false;
    });
    this.sayHowMany(this.needs, this.heading);
    const file = (dir: vscode.Uri, name: string) => String(webview.asWebviewUri(vscode.Uri.joinPath(dir, name)));
    // Only Collie's own files can load, and nothing can go out.
    const allow = `default-src 'none'; style-src ${webview.cspSource}; script-src ${webview.cspSource}`;
    webview.html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${allow}">
<meta name="viewport" content="width=device-width">
<link rel="stylesheet" href="${file(media, "themes.css")}">
<link rel="stylesheet" href="${file(media, "pane.css")}">
<title>Collie</title>
</head>
<body data-theme="${this.around.drawing().theme}"><script src="${file(dist, "pane.js")}"></script></body>
</html>`;
    onShow();
  }
}

/** For a window that still has half of the old version after an update. The pane says so for as long as that is the case. */
export function askToReload(): vscode.Disposable {
  const text = "Collie was updated, but this window still has half of the old version. Reload it as soon as no chat in it is working.";
  const go = "Reload Window";
  const reload = "workbench.action.reloadWindow";
  void warn(text, go).then((choice) => choice && vscode.commands.executeCommand(reload));
  return vscode.Disposable.from(
    vscode.commands.registerCommand("collie.show", () => vscode.commands.executeCommand(`${VIEW}.focus`)),
    vscode.window.registerWebviewViewProvider(VIEW, {
      resolveWebviewView: ({ webview }) => {
        webview.options = { enableCommandUris: [reload] };
        webview.html = `<!doctype html><html lang="en"><body><p>${text}</p><p><a href="command:${reload}">${go}</a></p></body></html>`;
      },
    }),
  );
}
