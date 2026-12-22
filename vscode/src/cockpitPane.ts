// The cockpit's tab: an overview of all projects at full width.

import * as vscode from "vscode";
import type { Click, Drawing } from "./cockpit.ts";

const VIEW = "collie.cockpit";

export interface Surroundings {
  extension: vscode.Uri;
  drawing: () => Drawing;
  click: (click: Click) => unknown;
}

export class CockpitPane implements vscode.Disposable {
  private readonly around: Surroundings;
  private readonly disposables: vscode.Disposable[];
  private panel: vscode.WebviewPanel | undefined;

  constructor(around: Surroundings) {
    this.around = around;
    // VS Code brings the tab back after a reload.
    const deserializeWebviewPanel = async (panel: vscode.WebviewPanel) => this.fill(panel);
    this.disposables = [vscode.window.registerWebviewPanelSerializer(VIEW, { deserializeWebviewPanel })];
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
    this.panel?.dispose();
  }

  get visible(): boolean {
    return this.panel?.visible ?? false;
  }

  open(): void {
    if (this.panel) this.panel.reveal();
    else this.fill(vscode.window.createWebviewPanel(VIEW, "Cockpit", vscode.ViewColumn.Active));
  }

  draw(): void {
    if (this.visible) void this.panel!.webview.postMessage(this.around.drawing());
  }

  private fill(panel: vscode.WebviewPanel): void {
    const { extension, click } = this.around;
    const [media, dist] = [vscode.Uri.joinPath(extension, "media"), vscode.Uri.joinPath(extension, "dist")];
    this.panel?.dispose();
    this.panel = panel;
    panel.iconPath = { light: vscode.Uri.joinPath(media, "collie.svg"), dark: vscode.Uri.joinPath(media, "collie-dark.svg") };
    panel.webview.options = { enableScripts: true, localResourceRoots: [media, dist] };
    panel.webview.onDidReceiveMessage((message: Click) => (message.do === "ready" ? this.draw() : click(message)));
    panel.onDidChangeViewState(() => this.draw());
    panel.onDidDispose(() => {
      if (this.panel === panel) this.panel = undefined;
    });
    const { webview } = panel;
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
<link rel="stylesheet" href="${file(media, "cockpit.css")}">
<title>Cockpit</title>
</head>
<body data-theme="${this.around.drawing().theme}"><script src="${file(dist, "cockpit.js")}"></script></body>
</html>`;
  }
}
