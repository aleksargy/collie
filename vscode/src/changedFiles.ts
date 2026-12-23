// "Show What It Changed": the files that a chat changed, each next to what it was before.

import * as path from "node:path";
import * as vscode from "vscode";
import type { Agent } from "./agents.ts";
import { Changes, type Change } from "./changes.ts";
import type { Parts } from "./parts.ts";
import { projectOf } from "./projects.ts";
import { titleIn } from "./transcripts.ts";

/** Addresses of files as they were before an agent changed them. */
const BEFORE = "collie-before";

/** A file that a chat changed. */
interface FileNode {
  change: Change;
  uri: vscode.Uri;
}

/** The chat that changed some files. */
export interface Author {
  key: string;
  title: string;
  agent: Agent;
}

export class ChangedFiles implements vscode.Disposable {
  private readonly collie: Parts;
  private readonly changes = new Changes();
  /** The chats whose changes are or were on show here. */
  private readonly authors = new Map<string, Author>();
  private readonly disposables: vscode.Disposable[];

  constructor(collie: Parts) {
    this.collie = collie;
    this.disposables = [
      vscode.workspace.registerTextDocumentContentProvider(BEFORE, { provideTextDocumentContent: (uri) => this.textBefore(uri) }),
    ];
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
  }

  /** `name` is as in `nameOf`. One that isn't running any more left enough behind to tell, too. */
  async authorOf(root: string, name: string): Promise<Author | undefined> {
    const { chats, containers, one } = this.collie;
    const row = chats.named(name);
    if (row) return { key: row.key, title: row.title, agent: row.entry.agent };
    if (!chats.has(root, name)) return undefined;
    const title = titleIn(chats.fileOf(root, name));
    const agent: Agent = { cwd: root, kind: "interactive", startedAt: 0, sessionId: name };
    if (!one.isInContainer(root)) return { key: name, title, agent };
    const docker = this.collie.docker();
    const container = docker && (await containers.open(docker, Date.now())).find((c) => c.folder === root);
    if (container) return { key: name, title, agent: { ...agent, container } };
    void vscode.window.showInformationMessage(`Collie can only tell what “${title}” changed while the dev container of ${projectOf(root).name} is running.`);
    return undefined;
  }

  private async filesOf(author: Author): Promise<FileNode[]> {
    try {
      const changes = await this.changes.of(author.key, author.agent);
      return changes.map((change) => ({ change, uri: this.uriOf(author, change) }));
    } catch (e) {
      this.collie.log.warn(`No list of files for “${author.title}”: ${(e as Error).message}`);
      return [];
    }
  }

  /** The file as this window knows it, so that it opens like any other file of the project. */
  private uriOf({ agent: { container } }: Author, change: Change): vscode.Uri {
    const folder = vscode.workspace.workspaceFolders?.find((f) => f.uri.scheme === "vscode-remote");
    if (folder && container && container.folder === this.collie.windows.place) return folder.uri.with({ path: change.inner });
    return vscode.Uri.file(change.file);
  }

  private uriBefore({ key }: Author, change: Change): vscode.Uri {
    return vscode.Uri.from({ scheme: BEFORE, path: vscode.Uri.file(change.file).path, query: key });
  }

  private async textBefore(uri: vscode.Uri): Promise<string> {
    const author = this.authors.get(uri.query);
    const files = author ? await this.filesOf(author) : [];
    return files.find((f) => this.uriBefore(author!, f.change).path === uri.path)?.change.before ?? "";
  }

  async show(author: Author): Promise<void> {
    this.authors.set(author.key, author);
    const all = await this.filesOf(author);
    const files = all.filter((f) => f.change.before !== undefined);
    const unknown = all.filter((f) => f.change.before === undefined).map((f) => path.basename(f.change.file));
    if (unknown.length) {
      void vscode.window.showInformationMessage(
        `Collie can't show what changed in ${unknown.join(", ")}, because there is no earlier version to compare with.`,
      );
    } else if (!files.length) {
      void vscode.window.showInformationMessage(`“${author.title}” left no changed files.`);
    }
    if (!files.length) return;
    const list = files.map(({ change, uri }) => [
      uri,
      change.kind === "new" ? undefined : this.uriBefore(author, change),
      change.kind === "deleted" ? undefined : uri,
    ]);
    await vscode.commands.executeCommand("vscode.changes", `Changes by “${author.title}”`, list);
  }
}
