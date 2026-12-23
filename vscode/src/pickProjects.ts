// "Choose Projects": which projects Collie's pane lists.

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import * as vscode from "vscode";
import { candidates } from "./candidates.ts";
import { realPath } from "./projects.ts";

/** `known`: other projects with a chat, a note or an open window. Undefined if the person closes the list. */
export async function pickProjects(listed: string[], known: string[]): Promise<string[] | undefined> {
  const items = candidates(listed, known).map((root) => ({
    label: path.basename(root),
    description: path.dirname(root).replace(os.homedir(), "~") + (fs.existsSync(root) ? "" : " · not there right now"),
    picked: listed.includes(root),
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
    // Just the folder they chose, also when it is inside a project.
    for (const uri of more ?? []) if (uri.scheme === "file") folders.push(realPath(uri.fsPath));
  }
  return [...new Set(folders)];
}
