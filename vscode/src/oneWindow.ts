// "Put my projects in one window": a VS Code workspace file that lists the folders the person picks.

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import * as vscode from "vscode";
import { commonParent, projectOf } from "./projects.ts";

/** `known`: projects with an agent or an open window. Those start out ticked. */
export async function oneWindow(known: string[]): Promise<void> {
  const roots = [...new Set(known.map((k) => projectOf(k).root))].filter((r) => fs.existsSync(r));
  const others = [...new Set(roots.map((r) => path.dirname(r)))]
    .filter((dir) => dir !== os.homedir())
    .flatMap(gitReposIn)
    .filter((r) => !roots.includes(r));

  const items = [...roots, ...others].map((root) => ({
    label: path.basename(root),
    description: path.dirname(root).replace(os.homedir(), "~"),
    picked: roots.includes(root),
    root,
  }));
  const browse = { label: "$(folder-opened) Add another folder…", root: "" };
  const picked = await vscode.window.showQuickPick([...items, browse], {
    canPickMany: true,
    title: "Which projects do you want in one window?",
    placeHolder: "Tick the projects, then press Enter",
  });
  if (!picked?.length) return;

  const folders = picked.map((p) => p.root).filter(Boolean);
  if (picked.some((p) => p.root === "")) {
    const more = await vscode.window.showOpenDialog({
      canSelectFolders: true,
      canSelectFiles: false,
      canSelectMany: true,
      openLabel: "Add",
      defaultUri: vscode.Uri.file(os.homedir()),
    });
    for (const uri of more ?? []) if (uri.scheme === "file" && !folders.includes(uri.fsPath)) folders.push(uri.fsPath);
  }
  if (!folders.length) return;

  const parent = commonParent(folders);
  const home = parent === path.parse(parent).root || !parent.startsWith(os.homedir()) ? os.homedir() : parent;
  const file = path.join(home, "collie.code-workspace");
  let workspace: Record<string, unknown> = {};
  if (fs.existsSync(file)) {
    try {
      workspace = JSON.parse(fs.readFileSync(file, "utf8"));
    } catch {
      void vscode.window.showErrorMessage(`Collie didn't change ${file}, because it has something in it that Collie can't read.`);
      return;
    }
  }
  workspace.folders = folders.map((f) => ({ path: f }));
  fs.writeFileSync(file, `${JSON.stringify(workspace, null, 2)}\n`);
  // A new window, because replacing this one would stop the chats in it.
  await vscode.commands.executeCommand("vscode.openFolder", vscode.Uri.file(file), { forceNewWindow: true });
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
