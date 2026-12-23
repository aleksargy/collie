// Which repositories Source Control lists. When a folder comes into the window, VS Code adds its repository. When it
// goes, VS Code only takes away the one of the folder itself, and keeps those of the folders inside it.

import * as fs from "node:fs";
import * as vscode from "vscode";
import { isInside, repositoriesIn } from "./projects.ts";

/** The part of the Git extension that Collie uses: https://github.com/microsoft/vscode/blob/main/extensions/git/src/api/git.d.ts */
interface Git {
  repositories: { rootUri: vscode.Uri }[];
  openRepository(root: vscode.Uri): Thenable<unknown>;
}

const REPOSITORIES = "repositories:";

/** Leaves only those of the project on show. `before` is the one that was, and gets its own back when it returns. */
export async function showOnlyThoseOf(root: string, before: string | undefined, memory: vscode.Memento): Promise<void> {
  const git = await findGit();
  if (!git) return;
  const gone = git.repositories.map((r) => r.rootUri.fsPath).filter((r) => !isOf(root, r));
  for (const r of gone) await vscode.commands.executeCommand("git.close", vscode.Uri.file(r));
  if (before !== undefined) await memory.update(REPOSITORIES + before, gone.length ? gone : undefined);
  // VS Code doesn't open by itself what was closed once.
  const own = new Set([...repositoriesIn(root), ...memory.get<string[]>(REPOSITORIES + root, [])]);
  for (const r of own) await git.openRepository(vscode.Uri.file(r));
}

/** Git gives a repository's real address, also when the project was opened through a link. */
function isOf(root: string, repository: string): boolean {
  return [root, fs.realpathSync(root)].some((r) => isInside(repository, r) || isInside(r, repository));
}

async function findGit(): Promise<Git | undefined> {
  const extension = vscode.extensions.getExtension("vscode.git");
  const git = await extension?.activate();
  return git?.enabled ? git.getAPI(1) : undefined;
}
