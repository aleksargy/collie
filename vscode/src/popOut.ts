// Collie from anywhere: VS Code's own picker, with all chats that have something to say, and room for a new task.

import * as vscode from "vscode";
import { nameOf } from "./agents.ts";
import { sentenceOf } from "./asks.ts";
import type { Parts } from "./parts.ts";
import { projectOf } from "./projects.ts";
import { ago, sortRows, type Row } from "./rows.ts";
import { offered, readLine } from "./typed.ts";

interface Item extends vscode.QuickPickItem {
  /** Undefined for a heading. */
  run?: () => unknown;
  /** What its buttons do, in the same order. */
  act?: (() => unknown)[];
  /** What to type instead, when this only finishes the name of a project. */
  fills?: string;
}

const icon = (name: string, colour?: string) => new vscode.ThemeIcon(name, colour === undefined ? undefined : new vscode.ThemeColor(colour));
const heading = (label: string): Item => ({ label, kind: vscode.QuickPickItemKind.Separator });

export class PopOut implements vscode.Disposable {
  private readonly collie: Parts;
  private readonly command: vscode.Disposable;
  private open: vscode.QuickPick<Item> | undefined;

  constructor(collie: Parts) {
    this.collie = collie;
    this.command = vscode.commands.registerCommand("collie.popOut", () => this.show());
  }

  dispose(): void {
    this.open?.dispose();
    this.command.dispose();
  }

  private show(): void {
    this.open?.dispose();
    const pick = vscode.window.createQuickPick<Item>();
    this.open = pick;
    this.collie.meter.look();
    pick.title = this.collie.meter.plan()?.text ?? "Collie";
    pick.placeholder = "Jump to a chat, or type @project and a task to start one";
    pick.matchOnDescription = true;
    const draw = () => (pick.items = this.itemsFor(pick.value));
    const does = (run: (() => unknown) | undefined) => {
      pick.hide();
      Promise.resolve(run?.()).catch((e) => this.collie.failed(e));
    };
    pick.onDidChangeValue(draw);
    pick.onDidAccept(() => {
      const [item] = pick.selectedItems;
      if (item?.fills === undefined) return does(item?.run);
      pick.value = item.fills;
      draw();
    });
    pick.onDidTriggerItemButton(({ item, button }) => does(item.act?.[item.buttons!.indexOf(button)]));
    pick.onDidHide(() => {
      pick.dispose();
      if (this.open === pick) this.open = undefined;
    });
    draw();
    pick.show();
  }

  private itemsFor(text: string): Item[] {
    const projects = this.collie.projectList.roots.map((root) => ({ root, name: projectOf(root).name }));
    const names = offered(text, projects);
    if (names) return names.map(({ name }) => ({ label: `@${name}`, description: "and a task", iconPath: icon("folder"), alwaysShow: true, fills: `@${name} ` }));
    const { here } = this.collie.windows;
    const { root, task, unknown } = readLine(text, projects, here && projects.some((p) => p.root === here) ? here : undefined);
    if (unknown !== undefined) return [{ label: `No project is called “${unknown}”`, iconPath: icon("circle-slash"), alwaysShow: true, fills: text }];
    const isTask = text.trimStart().startsWith("@");
    const starts = root !== undefined && task ? this.starts(root, task) : [];
    return isTask ? starts : [...this.chats(), ...this.projects(), ...(text.trim() ? this.oldChats() : []), ...(starts.length ? [heading("New chat"), ...starts] : [])];
  }

  private starts(root: string, task: string): Item[] {
    const { handoffs } = this.collie;
    const { name } = projectOf(root);
    return [
      { label: `Start in ${name}`, detail: task, iconPath: icon("play"), alwaysShow: true, run: async () => (await handoffs.start(root, task)) || this.collie.write(root, task) },
      { label: "Write more first…", detail: "Opens a box in Collie's panel, with room for a long text.", iconPath: icon("edit"), alwaysShow: true, run: () => this.collie.write(root, task) },
    ];
  }

  private chats(): Item[] {
    // Only the projects on the list, as in the Inbox.
    const { rows } = this.collie.chats;
    const of = (bucket: Row["bucket"]) => sortRows(rows.filter((r) => r.bucket === bucket)).map((r) => this.item(r));
    const [needs, finished, working] = [of("needs"), of("finished"), of("working")];
    return [
      ...(needs.length ? [heading("Needs you"), ...needs] : []),
      ...(finished.length ? [heading("Ready to review"), ...finished] : []),
      ...(working.length ? [heading("Working"), ...working] : []),
    ];
  }

  /** Only for whoever looks for something: there can be hundreds. */
  private oldChats(): Item[] {
    const { chats, navigation, projectList } = this.collie;
    const quiet = chats.rows.filter((r) => r.bucket === "quiet").map(({ root, title, at, entry }) => ({ root, title, at, name: nameOf(entry.agent) }));
    const all = [...quiet, ...chats.old(projectList.roots).map(({ root, title, at, session }) => ({ root, title, at, name: session }))].sort((a, b) => b.at - a.at);
    if (!all.length) return [];
    return [heading("Older chats"), ...all.map(({ root, title, at, name }): Item => ({ label: title, description: `${projectOf(root).name} · ${ago(Date.now() - at)}`, iconPath: icon("circle-outline"), run: () => navigation.openNamed(root, name) }))];
  }

  private item(row: Row): Item {
    const { answers, asks, changedFiles, inspection, navigation, work } = this.collie;
    const { bucket, entry, project, title, key, root } = row;
    const session = entry.agent.sessionId ?? "";
    const ask = bucket === "needs" ? asks.of(session)?.ask : undefined;
    const done = bucket === "finished" ? work.doneBy(key) : undefined;
    const looks = { needs: icon("circle-filled", "terminal.ansiYellow"), finished: icon("pass-filled", "terminal.ansiGreen"), working: icon("loading~spin"), quiet: icon("circle-outline") };
    const buttons: [vscode.ThemeIcon, string, () => unknown][] = [
      ...(ask?.isWhole ? ([[icon("check"), "Allow", () => answers.reply(ask, true)], [icon("close"), "Deny", () => answers.reply(ask, false)]] as [vscode.ThemeIcon, string, () => unknown][]) : []),
      ...(done ? ([[icon("diff-multiple"), "Show What It Changed", async () => {
        const author = await changedFiles.authorOf(root, nameOf(entry.agent));
        if (author && (await navigation.go(root))) await changedFiles.show(author);
      }], [icon("check-all"), "Accept", () => inspection.accept(row)]] as [vscode.ThemeIcon, string, () => unknown][]) : []),
    ]; // prettier-ignore
    const isFailed = bucket === "finished" && entry.failed;
    return {
      label: title,
      description: [project, done && `+${done.added} −${done.removed}`, ago(Date.now() - row.at)].filter(Boolean).join(" · "),
      ...(ask ? { detail: sentenceOf(ask) } : {}),
      iconPath: isFailed ? icon("error", "terminal.ansiRed") : looks[bucket],
      buttons: buttons.map(([iconPath, tooltip]) => ({ iconPath, tooltip })),
      act: buttons.map(([, , run]) => run),
      run: () => navigation.open(row),
    };
  }

  private projects(): Item[] {
    const { navigation, projectList, windows } = this.collie;
    const all = projectList.roots.map((root) => ({ root, name: projectOf(root).name })).sort((a, b) => a.name.localeCompare(b.name));
    if (!all.length) return [];
    const plus = { iconPath: icon("add"), tooltip: "Start a Chat" };
    return [
      heading("Projects"),
      ...all.map(({ root, name }): Item => ({ label: name, description: projectList.folderOf(root).branch, iconPath: icon("folder"), buttons: [plus], act: [() => (root === windows.here ? navigation.newChat() : this.collie.write(root))], run: () => navigation.go(root) })),
    ];
  }
}
