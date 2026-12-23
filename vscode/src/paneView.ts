// Collie's pane, behind its icon in the bar on the far left.

import * as vscode from "vscode";
import type { Click, Drawing } from "./pane.ts";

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
    if (this.visible) void this.view!.webview.postMessage(this.around.drawing());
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
      if (message.do === "ready") this.draw();
      else click(message);
    });
    view.onDidChangeVisibility(() => {
      if (!view.visible) return;
      this.draw();
      onShow();
    });
    view.onDidDispose(() => {
      if (this.view === view) this.view = undefined;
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
