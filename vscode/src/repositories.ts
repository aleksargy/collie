// Which repositories Source Control lists. When a folder comes into the window, VS Code adds its repository. When it
// goes, VS Code only takes away the one of the folder itself, and keeps those of the folders inside it.

import * as fs from "node:fs";
import * as vscode from "vscode";
import { isInside, realPath, repositoriesIn } from "./projects.ts";

/** The part of the Git extension that Collie uses: https://github.com/microsoft/vscode/blob/main/extensions/git/src/api/git.d.ts */
interface Git {
  repositories: { rootUri: vscode.Uri; inputBox: { value: string } }[];
  openRepository(root: vscode.Uri): Thenable<{ inputBox: { value: string } } | null>;
}

/** The repositories that a project had in Source Control, each with the commit message that someone had begun. */
type Remembered = Record<string, string>;

const REPOSITORIES = "repositories:";

function remembered(root: string, memory: vscode.Memento): Remembered {
  const last = memory.get<Remembered | string[]>(REPOSITORIES + root, {});
  return Array.isArray(last) ? Object.fromEntries(last.map((r) => [r, ""])) : last; // up to 0.9, only their folders
}

/** For when the project comes back. Has to happen while its folder is still in the window. */
export async function rememberThoseOf(root: string, memory: vscode.Memento): Promise<void> {
  const isIts = belongsTo(root);
  const open = ((await findGit())?.repositories ?? []).filter((r) => isIts(r.rootUri.fsPath));
  // Someone who goes on quickly leaves before they are all there.
  const all = { ...remembered(root, memory), ...Object.fromEntries(open.map((r) => [r.rootUri.fsPath, r.inputBox.value])) };
  await memory.update(REPOSITORIES + root, all);
}

/** Leaves only those of the project on show. */
export async function showOnlyThoseOf(root: string, memory: vscode.Memento): Promise<void> {
  const git = await findGit();
  if (!git) return;
  const isIts = belongsTo(root);
  for (const r of git.repositories.map((r) => r.rootUri)) if (!isIts(r.fsPath)) await vscode.commands.executeCommand("git.close", r);
  // VS Code doesn't open by itself what was closed once.
  const messages = Object.fromEntries(Object.entries(remembered(root, memory)).filter(([folder]) => fs.existsSync(folder) && isIts(folder)));
  for (const folder of new Set([...repositoriesIn(root), ...Object.keys(messages)])) {
    const repository = await git.openRepository(vscode.Uri.file(folder));
    if (repository && !repository.inputBox.value && messages[folder]) repository.inputBox.value = messages[folder];
  }
}

/** Tells the project's repositories from others. A project without any has the one around it. */
function belongsTo(root: string): (repository: string) => boolean {
  // Git gives a repository's real address, also when the project was opened through a link.
  const isIn = (child: string, parent: string) => isInside(child, parent) || isInside(realPath(child), realPath(parent));
  const hasOwn = repositoriesIn(root).length > 0;
  return (repository) => isIn(repository, root) || (!hasOwn && isIn(root, repository));
}

async function findGit(): Promise<Git | undefined> {
  const extension = vscode.extensions.getExtension("vscode.git");
  const git = await extension?.activate();
  return git?.enabled ? git.getAPI(1) : undefined;
}
