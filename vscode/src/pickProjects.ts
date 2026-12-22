// "Choose Projects": which projects Collie's pane lists.

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import * as vscode from "vscode";
import { projectOf } from "./projects.ts";

/** `known`: other projects with a chat, a note or an open window. Undefined if the person closes the list. */
export async function pickProjects(ticked: string[], known: string[]): Promise<string[] | undefined> {
  const there = (roots: string[]) => [...new Set(roots.map((k) => projectOf(k).root))].filter((r) => r !== os.homedir() && fs.existsSync(r));
  const roots = there([...ticked, ...known]);
  const nextToThem = [...new Set(roots.map((r) => path.dirname(r)))].filter((dir) => dir !== os.homedir()).flatMap(gitReposIn);
  const all = [...there(ticked), ...there([...known, ...nextToThem]).sort((a, b) => path.basename(a).localeCompare(path.basename(b)))];

  const items = [...new Set(all)].map((root) => ({
    label: path.basename(root),
    description: path.dirname(root).replace(os.homedir(), "~"),
    picked: ticked.includes(root),
    root,
  }));
  const browse = { label: "$(folder-opened) Add another folder…", root: "" };
  const picked = await vscode.window.showQuickPick([...items, browse], {
    canPickMany: true,
    title: "Which projects should Collie list?",
    placeHolder: "Tick the projects, then press Enter",
  });
  if (!picked) return undefined;

  const folders = picked.map((p) => p.root).filter(Boolean);
  if (picked.some((p) => p.root === "")) {
    const more = await vscode.window.showOpenDialog({
      canSelectFolders: true,
      canSelectFiles: false,
      canSelectMany: true,
      openLabel: "Add",
      defaultUri: vscode.Uri.file(os.homedir()),
    });
    for (const uri of more ?? []) if (uri.scheme === "file") folders.push(projectOf(uri.fsPath).root);
  }
  return [...new Set(folders)];
}

function gitReposIn(dir: string): string[] {
  try {
    return fs
      .readdirSync(dir)
      .map((f) => path.join(dir, f))
      .filter((d) => fs.existsSync(path.join(d, ".git")));
  } catch {
    return [];
  }
}
