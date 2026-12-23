// The terminals of all projects are in one window. Each project gets to see its own.

import * as vscode from "vscode";
import { shellIn } from "./entrance.ts";
import type { Parts } from "./parts.ts";
import { projectOf } from "./projects.ts";
import { backTo, goOn, inContainer, outOfReach } from "./shells.ts";

/** What starts the terminal of a project in a container. */
const IN_CONTAINER = "/bin/sh";
/** One that ends sooner than this can't start. */
const SHORT_MS = 3000;
/** VS Code goes to another terminal this soon after one was opened. */
const NEW_MS = 1500;

interface Home {
  root: string;
  /** The container that it is in. Empty for this computer, undefined if there was no way into the container. */
  place: string | undefined;
  /** When it was opened. */
  since: number;
  /** Its container has stopped, and it waits for it. */
  isStopped?: boolean;
}

export class Terminals implements vscode.Disposable {
  private readonly collie: Pick<Parts, "one" | "projectList" | "shared" | "stage">;
  private readonly disposables: vscode.Disposable[];
  private readonly homes = new Map<vscode.Terminal, Home>();
  /** The last one used in each project. */
  private readonly latest = new Map<string, vscode.Terminal>();
  /** VS Code has asked for a terminal that isn't there yet. */
  private isExpected = false;
  /** VS Code asks for the window's first terminal early. This resolves once Collie knows where terminals belong. */
  private readonly knowsWay: Promise<void>;
  private setOut = () => {};
  private isReady = false;

  constructor(collie: Terminals["collie"]) {
    this.collie = collie;
    const { stage } = collie;
    this.knowsWay = stage.root === undefined ? Promise.resolve() : new Promise((resolve) => (this.setOut = resolve));
    const provideTerminalProfile = async () => {
      this.isExpected = stage.root !== undefined;
      await this.knowsWay;
      return new vscode.TerminalProfile(this.next());
    };
    this.disposables = [vscode.window.registerTerminalProfileProvider("collie.terminal", { provideTerminalProfile })];
    if (!stage.isHere) return;
    this.disposables.push(
      // Those that are there before Collie is ready are looked at then.
      vscode.window.onDidOpenTerminal((t) => {
        if (stage.root === undefined || !this.isReady || !isInBar(t)) return;
        this.homes.set(t, { root: stage.root, place: this.place, since: Date.now() });
        this.latest.set(stage.root, t);
        this.isExpected = false;
      }),
      vscode.window.onDidChangeActiveTerminal((t) => {
        const home = t && this.homes.get(t);
        if (home && home.root !== stage.root && !stage.isBusy) this.stay();
        else if (home) this.latest.set(home.root, t);
      }),
      vscode.window.onDidCloseTerminal((t) => this.closed(t)),
    );
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
  }

  /** From now on it is clear where the terminals of the project on show belong. */
  start(): void {
    if (!this.isReady) for (const t of vscode.window.terminals) this.recognize(t);
    this.isReady = true;
    this.setOut();
  }

  /** Brings the project's own terminal to the front, or opens one. */
  async show(root: string, takesKeyboard = false): Promise<void> {
    if (!this.find(root)) {
      if (!this.collie.shared.isSetUp) return;
      if (this.isExpected) await nextTerminal();
      if (this.collie.stage.root !== root) return;
    }
    const terminal = this.find(root) ?? vscode.window.createTerminal(this.next());
    const home = this.homes.get(terminal) ?? { root, place: this.place, since: Date.now() };
    this.homes.set(terminal, home);
    this.latest.set(root, terminal);
    terminal.show(!takesKeyboard);
    if (home.place === undefined) return;
    // Those that waited for a way into the container, or are left over from one that is gone.
    for (const [t, other] of this.homes) if (other.root === root && (other.place === undefined || (other.isStopped && other.place !== home.place))) t.dispose();
  }

  /** Shows the one with this process. */
  async bringUp(shell: number): Promise<void> {
    for (const t of vscode.window.terminals) {
      if ((await t.processId) !== shell) continue;
      const home = this.homes.get(t);
      if (home) this.latest.set(home.root, t);
      t.show();
    }
  }

  /** The container has stopped, and with it what ran in these. */
  containerStopped(id: string): void {
    for (const home of this.homes.values()) if (home.place === id) home.isStopped = true;
  }

  /** The project's container is running, or about to. */
  goOn(root: string): void {
    goOn(this.collie.one.stoppedOf(root));
    for (const home of this.homes.values()) if (home.root === root && home.place === this.place) home.isStopped = false;
  }

  /** VS Code went to the terminal of another project. After someone splits one, for example, it takes the last one for the new one. */
  private stay(): void {
    const { root } = this.collie.stage;
    if (root === undefined) return;
    const own = [...this.homes.keys()].filter((t) => this.isOf(t, root));
    const last = this.latest.get(root);
    const { since = 0 } = (last && this.homes.get(last)) ?? {};
    backTo(own, last, Date.now() - since < NEW_MS)?.show();
  }

  /** The project's terminal that was used last. One on this computer doesn't count for a project that is in a container now. */
  private find(root: string): vscode.Terminal | undefined {
    const last = this.latest.get(root);
    return last && this.isOf(last, root) ? last : [...this.homes.keys()].find((t) => this.isOf(t, root));
  }

  private isOf(t: vscode.Terminal, root: string): boolean {
    const home = this.homes.get(t);
    return home?.root === root && home.place === this.place && t.exitStatus === undefined;
  }

  /** VS Code goes to the terminal next to one that ends, whatever project that is of. */
  private closed(t: vscode.Terminal): void {
    const { stage } = this.collie;
    const home = this.homes.get(t);
    for (const [root, last] of this.latest) if (last === t) this.latest.delete(root);
    this.homes.delete(t);
    if (!home || home.root !== stage.root || stage.isBusy) return;
    const { code, reason } = t.exitStatus ?? {};
    const hasEnded = reason === vscode.TerminalExitReason.Process;
    if (!hasEnded && reason !== vscode.TerminalExitReason.User) return;
    // One that can't start would only end again. Better no terminal than that of another project.
    const isBroken = hasEnded && code !== 0 && Date.now() - home.since < SHORT_MS;
    if (isBroken && !this.find(home.root)) void vscode.commands.executeCommand("workbench.action.closePanel");
    else void this.show(home.root, true); // it had the keyboard, or someone clicked its bin
  }

  /** When VS Code restarts its extensions, after an update for example, the terminals stay. They say how they were opened. */
  private recognize(t: vscode.Terminal): void {
    const { name, cwd, shellPath } = t.creationOptions as vscode.TerminalOptions;
    if (!isInBar(t)) return;
    const { projectList, stage } = this.collie;
    const folder = typeof cwd === "string" ? cwd : cwd?.fsPath;
    const isInside = shellPath === IN_CONTAINER;
    // Up to 0.9, those in a container only had the name.
    const root = projectList.roots.find((r) => name === projectOf(r).name && (r === folder || (folder === undefined && isInside)));
    if (root === undefined) return;
    const place = !isInside ? "" : root === stage.root ? this.place : stage.ways.containerOf(root)?.id;
    this.homes.set(t, { root, place, since: 0 });
    this.latest.set(root, t);
  }

  /** As in `Home`. */
  private get place(): string | undefined {
    const { way } = this.collie.stage;
    if ("entrance" in way) return way.entrance.container.id;
    return way.is === "here" || !way.isOnlyWay ? "" : undefined;
  }

  /** What the next terminal of the project on show runs. */
  private next(): vscode.TerminalOptions {
    const { one, stage } = this.collie;
    const { root, way } = stage;
    if (root === undefined) return {};
    const { name } = projectOf(root);
    // After a restart, VS Code would bring back the terminals of all projects, and not say which is whose.
    const look = { name, isTransient: true, cwd: root };
    if (this.place === "") return look;
    const shellArgs = "entrance" in way ? inContainer(name, { wait: one.waitFileOf(root), stopped: one.stoppedOf(root) }, way.entrance.container.id, shellIn(way.entrance)) : outOfReach(name);
    return { ...look, shellPath: IN_CONTAINER, shellArgs };
  }
}

/** Not in a tab, where Claude Code can run with its terminal look, and not one that another extension keeps for itself. */
function isInBar({ creationOptions: o }: vscode.Terminal): boolean {
  // The one for Python has some in the window's first folder. To show such a terminal is to bring it into view for good.
  const isHidden = "hideFromUser" in o && o.hideFromUser === true;
  const isTab = o.location === vscode.TerminalLocation.Editor || (typeof o.location === "object" && "viewColumn" in o.location);
  return !isHidden && !isTab;
}

/** The one that VS Code is about to open. Waits for it, but not forever. */
async function nextTerminal(): Promise<void> {
  await new Promise<void>((resolve) => {
    const done = () => {
      listener.dispose();
      clearTimeout(timer);
      resolve();
    };
    const listener = vscode.window.onDidOpenTerminal((t) => isInBar(t) && done());
    const timer = setTimeout(done, 4000);
  });
}
