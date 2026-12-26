// Puts projects into groups, which only sort Collie's list.

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import * as vscode from "vscode";
import { groupOf, renamed, withGroup, without, withProject, withThoseLeaving, type Groups } from "./groups.ts";
import type { Parts } from "./parts.ts";
import { projectOf } from "./projects.ts";

export class GroupDialogs {
  private readonly collie: Pick<Parts, "settings" | "projectList" | "notes">;

  constructor(collie: GroupDialogs["collie"]) {
    this.collie = collie;
  }

  private get groups(): Groups {
    return this.collie.settings.groups;
  }

  /** What there is to do with a group. The projects of a removed group stay. */
  async change(group: string, how: "chooseProjects" | "renameGroup" | "removeGroup"): Promise<void> {
    if (how === "removeGroup") return this.set(without(this.groups, group));
    return how === "renameGroup" ? this.rename(group) : this.chooseProjects(group, this.groups[group] ?? []);
  }

  async create(roots: string[] = []): Promise<void> {
    const name = await this.askName("Name of the new group");
    if (name !== undefined) await this.chooseProjects(name, roots);
  }

  async move(root: string): Promise<void> {
    const { groups } = this;
    const { name } = projectOf(root);
    const now = groupOf(groups, root);
    const others = Object.keys(groups).filter((g) => g !== now);
    const items: (vscode.QuickPickItem & { run: () => Promise<unknown> })[] = [
      ...others.map((g) => ({
        label: g,
        description: groups[g]!.map((r) => projectOf(r).name).join(", "),
        run: () => this.set(withProject(groups, root, g)),
      })),
      { label: "$(add) New group…", run: () => this.create([root]) },
    ];
    if (now !== undefined) items.push({ label: "$(circle-slash) No group", description: `Take it out of “${now}”`, run: () => this.set(withProject(groups, root, undefined)) });
    const title = now === undefined ? `Move ${name} to a group` : `Move ${name} from “${now}” to…`;
    const picked = await vscode.window.showQuickPick(items, { title });
    await picked?.run();
  }

  private async rename(group: string): Promise<void> {
    const name = await this.askName(`New name for “${group}”`, group);
    if (name !== undefined && name !== group) await this.set(renamed(this.groups, group, name));
  }

  private async chooseProjects(group: string, ticked: string[]): Promise<void> {
    const items = [...new Set([...ticked, ...this.allProjects()])].map((root) => {
      const now = groupOf(this.groups, root);
      const place = path.dirname(root).replace(os.homedir(), "~");
      return {
        label: projectOf(root).name,
        description: now === undefined || now === group ? place : `${place} · now in “${now}”`,
        picked: ticked.includes(root),
        root,
      };
    });
    const picked = await vscode.window.showQuickPick(items, { canPickMany: true, matchOnDescription: true, title: `Which projects belong in “${group}”?` });
    if (picked) await this.set(withGroup(this.groups, group, picked.map((p) => p.root)));
  }

  /** Those on the list, and all others that Claude has worked in. The ones you have open come first. */
  private allProjects(): string[] {
    const { notes, projectList } = this.collie;
    const byName = (a: string, b: string) => projectOf(a).name.localeCompare(projectOf(b).name);
    const all = [...projectList.known(), ...notes.running, ...projectList.roots, ...notes.worked.sort(byName)];
    return [...new Set(all)].filter((r) => r !== os.homedir() && fs.existsSync(r));
  }

  private async askName(title: string, value = ""): Promise<string | undefined> {
    const taken = Object.keys(this.groups).filter((g) => g !== value);
    const problem = (name: string) =>
      !name.trim() ? "Type a name." : taken.includes(name.trim()) ? "There is already a group with this name." : undefined;
    const name = await vscode.window.showInputBox({ title, value, placeHolder: "For example Work", validateInput: problem });
    return name?.trim();
  }

  private async set(next: Groups): Promise<void> {
    const { settings } = this.collie;
    const projects = withThoseLeaving(settings.projects, this.groups, next);
    if (projects.length > settings.projects.length) await settings.setProjects(projects);
    await settings.setGroups(next);
  }
}
