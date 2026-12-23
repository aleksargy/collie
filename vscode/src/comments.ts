// Comments on changes: someone clicks a line in "Show What It Changed" or in Source Control, writes something, and it
// goes to the chat that made the change. Claude Code's extension has no way to send it, so the person presses Enter there.

import * as path from "node:path";
import * as vscode from "vscode";
import { nameOf } from "./agents.ts";
import { diffsIn } from "./changedFiles.ts";
import { HEADING, textOf } from "./commentText.ts";
import type { Parts } from "./parts.ts";
import { projectOf } from "./projects.ts";

export class Comments implements vscode.Disposable {
  private readonly collie: Parts;
  private readonly controller = vscode.comments.createCommentController("collie.comments", "Collie");
  private readonly disposables: vscode.Disposable[];
  /** One after the other, or two of them would use the clipboard at once. */
  private last = Promise.resolve();

  constructor(collie: Parts) {
    this.collie = collie;
    this.controller.options = { prompt: "Write to the chat that made this change", placeHolder: "Why this? Or what should be different?" };
    this.offer();
    this.disposables = [
      this.controller,
      // VS Code asks when a file opens, and then it may not know yet that it is part of a change.
      vscode.window.tabGroups.onDidChangeTabs(({ opened }) => opened.some((t) => isGitDiff(t) || diffsIn(t)) && this.offer()),
      vscode.commands.registerCommand("collie.addComment", ({ thread, text }: vscode.CommentReply) => {
        this.last = this.last.then(() => this.add(thread, text)).catch((e) => collie.failed(e));
      }),
    ];
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
  }

  /** Has VS Code ask again which lines someone can comment on. */
  private offer(): void {
    this.controller.commentingRangeProvider = {
      provideCommentingRanges: ({ uri, lineCount }) => (this.isInChange(uri) ? [new vscode.Range(0, 0, lineCount - 1, 0)] : []),
    };
  }

  private isInChange(uri: vscode.Uri): boolean {
    const { changedFiles, stage } = this.collie;
    if (!stage.isHere) return false;
    const isIt = (other: vscode.Uri) => String(other) === String(uri);
    const isInGit = (t: vscode.Tab) => isGitDiff(t) && pairsIn(t).some((d) => isIt(d.original) || isIt(d.modified));
    return changedFiles.placeOf(uri) !== undefined || openTabs().some(isInGit);
  }

  private async add(thread: vscode.CommentThread, comment: string): Promise<void> {
    const { changedFiles, chatPane, chats, navigation, windows } = this.collie;
    const { uri, range } = thread;
    const { here } = windows;
    if (!comment.trim() || here === undefined) return;
    const place = changedFiles.placeOf(uri);
    const file = place?.change.file ?? uri.fsPath;
    const author = place?.author ?? (await changedFiles.lastAuthorOf(here, file));

    const [first, last] = [range?.start.line ?? 0, range?.end.line ?? 0];
    const document = await vscode.workspace.openTextDocument(uri);
    const lines = Array.from({ length: last - first + 1 }, (_, i) => document.lineAt(first + i).text);
    const relative = path.relative(author?.agent.cwd ?? here, file);
    const name = relative.startsWith("..") ? (place?.change.inner ?? file) : relative;
    const text = textOf({ file: name, first: first + 1, last: last + 1, lines, isBefore: place ? place.side === "before" : uri.scheme === "git" && isLeft(uri), comment });

    if (author) {
      const { sessionId = "" } = author.agent;
      const isOpen = chatPane.hasOpened(sessionId) || chats.known.some(({ entry: { agent } }) => agent.sessionId === sessionId && agent.pid !== undefined);
      await navigation.openNamed(projectOf(author.agent.cwd).root, nameOf(author.agent));
      if (chatPane.session === sessionId) await chatPane.write(isOpen ? text : `${HEADING}\n\n${text}`, !isOpen);
      else {
        await vscode.env.clipboard.writeText(text);
        void vscode.window.showInformationMessage(`Collie can't write to “${author.title}”, because it doesn't run in the chat on the right. Your comment is copied, so you can paste it where the chat runs.`);
      }
    } else await chatPane.write(text, false); // no chat changed the file, so the one that is there has to know
    thread.dispose();
  }
}

const openTabs = () => vscode.window.tabGroups.all.flatMap((g) => g.tabs);

/** The two sides of each file in the tab. */
function pairsIn(tab: vscode.Tab): { original: vscode.Uri; modified: vscode.Uri }[] {
  return tab.input instanceof vscode.TabInputTextDiff ? [tab.input] : (diffsIn(tab) ?? []);
}

/** From Source Control, and not a change that Claude Code asks about: there, someone writes in the chat. */
const isGitDiff = (tab: vscode.Tab) => pairsIn(tab).some((d) => d.original?.scheme === "git" || d.modified?.scheme === "git");
const isLeft = (uri: vscode.Uri) => openTabs().some((t) => pairsIn(t).some((d) => String(d.original) === String(uri)));
