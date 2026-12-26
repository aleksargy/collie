// The tab with the exam of a skill, in the middle of the window.

import * as vscode from "vscode";
import type { ExamDo, ExamPage } from "./examLines.ts";
import type { Theme } from "./themes.ts";
import { foldersOf, pageHtml } from "./webPage.ts";

/** What the tab shows. */
export interface ExamDrawing {
  theme: Theme;
  /** Missing if there is no exam. */
  page: ExamPage | undefined;
}

export class ExamTab implements vscode.Disposable {
  private readonly extension: vscode.Uri;
  private readonly drawing: () => ExamDrawing;
  private readonly click: (what: ExamDo) => unknown;
  private tab: vscode.WebviewPanel | undefined;

  constructor(extension: vscode.Uri, drawing: () => ExamDrawing, click: (what: ExamDo) => unknown) {
    this.extension = extension;
    this.drawing = drawing;
    this.click = click;
  }

  dispose(): void {
    this.tab?.dispose();
  }

  show(): void {
    this.tab ??= this.open();
    this.tab.reveal();
    this.draw();
  }

  /** Called every few seconds. */
  draw(): void {
    if (!this.tab?.visible) return;
    const drawing = this.drawing();
    if (drawing.page) this.tab.title = drawing.page.title;
    void this.tab.webview.postMessage(drawing);
  }

  private open(): vscode.WebviewPanel {
    const tab = vscode.window.createWebviewPanel("collie.exam", "Exam", vscode.ViewColumn.One, { enableScripts: true, enableFindWidget: true, retainContextWhenHidden: true, localResourceRoots: foldersOf(this.extension) });
    tab.webview.onDidReceiveMessage((what: ExamDo | "ready") => (what === "ready" ? this.draw() : this.click(what)));
    tab.onDidDispose(() => (this.tab = undefined));
    tab.webview.html = pageHtml(tab.webview, this.extension, "exam", this.drawing().theme);
    return tab;
  }
}
