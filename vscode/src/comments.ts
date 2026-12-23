// Comments on changes: someone clicks a line in "Show What It Changed" or in Source Control, writes something, and it
// goes to the chat that made the change. Claude Code's extension has no way to send it, so the person presses Enter there.

import * as path from "node:path";
import * as vscode from "vscode";
import { nameOf } from "./agents.ts";
import { diffsIn } from "./changedFiles.ts";
import { HEADING, textOf, withCopied } from "./commentText.ts";
import { inform } from "./messages.ts";
import type { Parts } from "./parts.ts";
import { projectOf } from "./projects.ts";

export class Comments implements vscode.Disposable {
  private readonly collie: Parts;
  private readonly controller = vscode.comments.createCommentController("collie.comments", "Collie");
  private readonly disposables: vscode.Disposable[];
  /** One after the other, or two of them would use the clipboard at once. */
  private last = Promise.resolve();
  /** What Collie last put into the clipboard, for the person to paste. */
  private copied: string | undefined;
  /** How often Collie went to a chat to write in it. That isn't what the person clicks. */
  private went = 0;

  constructor(collie: Parts) {
    this.collie = collie;
    this.controller.options = { prompt: "Write to the chat that made this change", placeHolder: "Why this? Or what should be different?" };
    this.offer();
    this.disposables = [
      this.controller,
      // VS Code asks when a file opens, and then it may not know yet that it is part of a change.
      vscode.window.tabGroups.onDidChangeTabs(({ opened, closed }) => [...opened, ...closed].some((t) => isGitDiff(t) || diffsIn(t)) && this.offer()),
      vscode.commands.registerCommand("collie.addComment", ({ thread, text }: vscode.CommentReply) => {
        const { clicks } = this;
        const isStill = () => this.clicks === clicks;
        this.last = this.last.then(() => this.add(thread, text, isStill)).catch((e: Error) => {
          collie.log.error(e);
          return this.copy(text, `Collie couldn't add it: ${e.message}`); // VS Code has emptied the box by now
        });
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

  /** `isStill`: the person hasn't gone anywhere else since. */
  private async add(thread: vscode.CommentThread, comment: string, isStill: () => boolean): Promise<void> {
    const { changedFiles, chatPane, chats, navigation, windows } = this.collie;
    const { uri, range } = thread;
    const { here } = windows;
    if (!comment.trim() || here === undefined) return;
    const place = changedFiles.placeOf(uri);
    const file = place?.change.file ?? uri.fsPath;
    const before = nameBefore(uri);
    const author = place?.author ?? (await changedFiles.lastAuthorOf(here, file)) ?? (before && before !== file ? await changedFiles.lastAuthorOf(here, before) : undefined);

    const [first, last] = [range?.start.line ?? 0, range?.end.line ?? 0];
    const document = await vscode.workspace.openTextDocument(uri);
    const lines = Array.from({ length: last - first + 1 }, (_, i) => document.lineAt(first + i).text);
    const relative = path.relative((author !== "unknown" && author?.agent.cwd) || here, file);
    const name = relative.startsWith("..") ? (place?.change.inner ?? file) : relative;
    const isBefore = place ? place.side === "before" : uri.scheme === "git" && isLeft(uri);
    const text = textOf({ file: name, first: first + 1, last: last + 1, lines, isBefore, isUnsaved: document.isDirty, comment });

    if (author === "unknown") {
      await this.copy(text, `Collie can only tell which chat changed this file while the dev container of ${projectOf(here).name} is running.`);
    } else if (author) {
      const { sessionId = "" } = author.agent;
      const isOpen = chatPane.hasOpened(sessionId) || chats.known.some(({ entry: { agent } }) => agent.sessionId === sessionId && agent.pid !== undefined);
      if (isStill()) {
        const clicks = navigation.clicks;
        const going = navigation.openNamed(projectOf(author.agent.cwd).root, nameOf(author.agent));
        this.went += navigation.clicks - clicks;
        await going;
      }
      const isThere = () => isStill() && chatPane.session === sessionId;
      if (!isThere() || !(await chatPane.write(isOpen ? text : `${HEADING}\n\n${text}`, !isOpen, isThere))) {
        await this.copy(text, isStill() ? `Collie can't write to “${author.title}”, because it doesn't run in the chat on the right.` : `You went somewhere else before it was in “${author.title}”.`);
      }
    } else if (!(await chatPane.write(text, false, isStill))) {
      // No chat changed the file, so the one that is there has to know.
      await this.copy(text, "You went somewhere else before it was in the chat.");
    }
    thread.dispose();
    this.offer(); // or VS Code shows no plus on that line any more
  }

  /** Everything the person clicked in Collie to get somewhere. */
  private get clicks(): number {
    return this.collie.navigation.clicks - this.went;
  }

  private async copy(text: string, why: string): Promise<void> {
    const { clipboard } = vscode.env;
    this.copied = withCopied(await clipboard.readText(), this.copied, text);
    await clipboard.writeText(this.copied);
    const what = this.copied === text ? "Your comment is copied, so that you can paste it." : "Your comment is copied, below the one before it, so that you can paste them together.";
    void inform(`${what} ${why}`);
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

/** What the file on the right side of a comparison was called before. Someone can have renamed it. */
function nameBefore(uri: vscode.Uri): string | undefined {
  return openTabs().flatMap(pairsIn).find((d) => String(d.modified) === String(uri))?.original?.fsPath;
}
