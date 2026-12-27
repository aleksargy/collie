// A tab of Collie's own in the middle of the window, with a page in it.

import * as vscode from "vscode";
import type { Theme } from "./themes.ts";
import { foldersOf, logoOf, pageHtml } from "./webPage.ts";

/** What the tab shows. */
export interface TabDrawing<Page> {
  theme: Theme;
  /** Missing if there is nothing to show. */
  page: Page | undefined;
}

export interface TabAbout<Page, Do> {
  extension: vscode.Uri;
  /** That of its script and its styles. */
  name: string;
  /** Until it has drawn something. */
  title: string;
  drawing: () => TabDrawing<Page>;
  click: (what: Do) => unknown;
}

export class EditorTab<Page extends { title: string }, Do> implements vscode.Disposable {
  private readonly about: TabAbout<Page, Do>;
  private tab: vscode.WebviewPanel | undefined;

  constructor(about: TabAbout<Page, Do>) {
    this.about = about;
  }

  dispose(): void {
    this.tab?.dispose();
  }

  get isVisible(): boolean {
    return this.tab?.visible ?? false;
  }

  show(): void {
    this.tab ??= this.open();
    this.tab.reveal();
    this.draw();
  }

  /** Called every few seconds. */
  draw(): void {
    if (!this.tab?.visible) return;
    const drawing = this.about.drawing();
    if (drawing.page) this.tab.title = drawing.page.title;
    void this.tab.webview.postMessage(drawing);
  }

  private open(): vscode.WebviewPanel {
    const { extension, name, title, drawing, click } = this.about;
    const tab = vscode.window.createWebviewPanel(`collie.${name}`, title, vscode.ViewColumn.One, { enableScripts: true, enableFindWidget: true, retainContextWhenHidden: true, localResourceRoots: foldersOf(extension) });
    tab.iconPath = logoOf(extension);
    tab.webview.onDidReceiveMessage((what: Do | "ready") => (what === "ready" ? this.draw() : click(what as Do)));
    tab.onDidDispose(() => (this.tab = undefined));
    tab.webview.html = pageHtml(tab.webview, extension, name, drawing().theme, ["buttons", "tab", name]);
    return tab;
  }
}
