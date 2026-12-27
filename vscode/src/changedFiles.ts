// "Show What It Changed": the files that a chat changed, each next to what it was before.

import * as path from "node:path";
import * as vscode from "vscode";
import { nameOf, type Agent } from "./agents.ts";
import { BEFORE, ChangeLists, isCollies, type ListTab, type Place } from "./changeLists.ts";
import { Changes, type Change } from "./changes.ts";
import type { Container } from "./containers.ts";
import { goToFiles } from "./filesColumn.ts";
import { inform } from "./messages.ts";
import type { Parts } from "./parts.ts";
import { projectOf, realPath } from "./projects.ts";
import { titleIn } from "./transcripts.ts";

/** Among how many of a project's chats Collie looks for the one that changed a file, and how many it asks at once. */
const MOST_CHATS = 20;
const AT_ONCE = 5;

/** The chat that changed some files. */
export interface Author {
  key: string;
  title: string;
  agent: Agent;
}

export class ChangedFiles implements vscode.Disposable {
  private readonly collie: Parts;
  private readonly changes = new Changes();
  private readonly lists = new ChangeLists();
  /** Says that a left side is out of date. */
  private readonly outOfDate = new vscode.EventEmitter<vscode.Uri>();
  private readonly disposables: vscode.Disposable[];

  constructor(collie: Parts) {
    this.collie = collie;
    const provider = { onDidChange: this.outOfDate.event, provideTextDocumentContent: (uri: vscode.Uri) => this.lists.textBefore(String(uri)) };
    this.disposables = [this.outOfDate, vscode.workspace.registerTextDocumentContentProvider(BEFORE, provider)];
    // VS Code brought these back, but not what was in the files before.
    void close(listTabs().filter((t) => isCollies(about(t))));
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
  }

  /** `name` is as in `nameOf`. One that isn't running any more left enough behind to tell, too. */
  async authorOf(root: string, name: string): Promise<Author | undefined> {
    const { chats } = this.collie;
    const author = this.author(root, name, chats.named(name) ? undefined : await this.containerOf(root));
    if (!author && chats.has(root, name)) {
      const title = titleIn(chats.fileOf(root, name));
      void inform(`Collie can only tell what “${title}” changed while the dev container of ${projectOf(root).name} is running.`);
    }
    return author;
  }

  /**
   * The chat of the project that changed the file last, if it is one of the newest and did so after `from`. "unknown" if Collie
   * can't tell, because the project's container isn't running.
   */
  async lastAuthorOf(root: string, file: string, from = 0): Promise<Author | "unknown" | undefined> {
    const { chats, one } = this.collie;
    const running = chats.shown.filter((r) => r.root === root).map((r) => ({ name: nameOf(r.entry.agent), at: r.at }));
    const old = chats.old([root]).map((c) => ({ name: c.session, at: c.at }));
    const newest = [...running, ...old].sort((a, b) => b.at - a.at).slice(0, MOST_CHATS);
    const container = await this.containerOf(root);
    if (one.isInContainer(root) && !container) return "unknown";
    const place = realPlace(file);
    let best: { author: Author; at: number } | undefined;
    for (let i = 0; i < newest.length; i += AT_ONCE) {
      if (newest[i]!.at < (best?.at ?? from)) break; // nothing has happened in the others since
      const authors = newest.slice(i, i + AT_ONCE).flatMap(({ name }) => this.author(root, name, container) ?? []);
      const found = await Promise.all(authors.map((a) => this.changes.of(a.key, a.agent).then((all) => all.find((c) => realPlace(c.file) === place), () => undefined)));
      found.forEach((change, n) => {
        const at = change ? Date.parse(change.last) : 0;
        if (at > (best?.at ?? from)) best = { author: authors[n]!, at };
      });
    }
    return best?.author;
  }

  /** `container` is where an old chat of the project left what Claude Code knows about it. Undefined when that isn't running. */
  private author(root: string, name: string, container: Container | undefined): Author | undefined {
    const { chats, one } = this.collie;
    const row = chats.named(name);
    if (row) return { key: row.key, title: row.title, agent: row.entry.agent };
    if (!chats.has(root, name) || (one.isInContainer(root) && !container)) return undefined;
    const agent: Agent = { cwd: root, kind: "interactive", startedAt: 0, sessionId: name, ...(container ? { container } : {}) };
    return { key: name, title: titleIn(chats.fileOf(root, name)), agent };
  }

  private async containerOf(root: string): Promise<Container | undefined> {
    const docker = this.collie.one.isInContainer(root) && this.collie.docker();
    return docker ? (await this.collie.containers.open(docker, Date.now())).find((c) => projectOf(c.folder).root === root) : undefined;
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

  /** Which chat and which file an address in an open list belongs to. The right side of a list has the file's own address. */
  placeOf(uri: vscode.Uri): Place | undefined {
    const rank = (t: vscode.Tab) => (t.isActive ? (t.group.isActive ? 2 : 1) : 0);
    return this.lists.find(String(uri), listTabs().sort((a, b) => rank(b) - rank(a)).map(about));
  }

  /** A file that several chats changed, as it was before the first of them did. `file` is as the project knows it. */
  async compare(root: string, names: string[], file: string): Promise<void> {
    const authors = (await Promise.all(names.map((n) => this.authorOf(root, n)))).filter((a) => a !== undefined);
    const place = path.join(root, file);
    const all = await Promise.all(authors.map(async (author) => ({ author, change: (await this.changes.of(author.key, author.agent)).find((c) => c.file === place) })));
    const [first] = all.filter(({ change }) => change?.before !== undefined).sort((a, b) => a.change!.at.localeCompare(b.change!.at));
    if (first) await this.show(first.author, place);
    else void inform(`Collie can't show what changed in ${file}, because there is no earlier version to compare with.`);
  }

  /** `only` is for a single file. */
  async show(author: Author, only?: string): Promise<void> {
    const changes = (await this.changes.of(author.key, author.agent)).filter((c) => only === undefined || c.file === only);
    const files = changes.filter((c) => c.before !== undefined).map((change) => ({ change, now: this.uriOf(author, change), before: this.uriBefore(author, change) }));
    const unknown = changes.filter((c) => c.before === undefined).map((c) => path.basename(c.file));
    if (unknown.length) {
      void inform(
        `Collie can't show what changed in ${unknown.join(", ")}, because there is no earlier version to compare with.`,
      );
    } else if (!files.length) {
      void inform(`“${author.title}” left no changed files.`);
    }
    if (!files.length) return;
    const old = listTabs().filter((t) => this.lists.authorIn(about(t)) === author.key);
    const name = this.lists.add(author, files.map(({ change, now, before }) => ({ change, now: String(now), before: String(before) })));
    for (const { before } of files) this.outOfDate.fire(before);
    await Promise.all(files.map((f) => readAgain(f.now).catch(() => {}))); // some are gone
    const list = files.map(({ change: { kind }, now, before }) => [now, kind === "new" ? undefined : before, kind === "deleted" ? undefined : now]);
    await goToFiles();
    await vscode.commands.executeCommand("vscode.changes", name, list);
    await close(old);
  }
}

/** Also of a file that is gone. There can be a link on the way to it. */
const realPlace = (file: string) => path.join(realPath(path.dirname(file)), path.basename(file));

/** The open tabs with changes in many files. */
const listTabs = () => vscode.window.tabGroups.all.flatMap((g) => g.tabs).filter((t) => diffsIn(t));
const about = (tab: vscode.Tab): ListTab => ({ label: tab.label, left: diffsIn(tab)!.map((d) => String(d.original)) });

/** VS Code has a class for a list of changes, but doesn't say so in its types yet. */
export function diffsIn({ input }: vscode.Tab): vscode.TabInputTextDiff[] | undefined {
  return (input as { textDiffs?: vscode.TabInputTextDiff[] } | undefined)?.textDiffs;
}

/** Closes the tabs with changes in many files that have such left sides. */
export const closeLists = (isIt: (left: string[]) => boolean) => close(listTabs().filter((t) => isIt(about(t).left)));

/** Those that are still open. */
async function close(tabs: vscode.Tab[]): Promise<void> {
  const open = vscode.window.tabGroups.all.flatMap((g) => g.tabs);
  await vscode.window.tabGroups.close(tabs.filter((t) => open.includes(t)), true);
}

/**
 * VS Code only watches the files of the project on show. Of a file that Claude Code's extension had opened before a chat in
 * another project changed it, VS Code still has the old text, and would show that in the list. It reads a file again
 * when someone asks for it in another encoding, so ask for one that reads the same, and then for the right one.
 */
async function readAgain(uri: vscode.Uri): Promise<void> {
  const known = vscode.workspace.textDocuments.find((d) => String(d.uri) === String(uri)) as (vscode.TextDocument & { encoding?: string }) | undefined;
  if (!known?.encoding || known.isDirty) return; // before 1.100, VS Code couldn't do it
  const { encoding } = known;
  const read = vscode.workspace.openTextDocument as (uri: vscode.Uri, how: { encoding: string }) => Thenable<unknown>;
  for (const e of [encoding === "utf8bom" ? "utf8" : "utf8bom", encoding]) await read(uri, { encoding: e });
}
