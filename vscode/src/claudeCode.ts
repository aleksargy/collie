// Claude Code's extension, and the claude command.

import * as vscode from "vscode";
import { findClaude, newestClaudeCode } from "./claude.ts";
import { CLAUDE_CODE, WRAPPER } from "./layout.ts";
import { isCollies } from "./oneWindow.ts";
import type { Parts } from "./parts.ts";
import { readTrust, recordTrust } from "./trust.ts";

/** Longer than this, nobody waits for its extension. */
const ARRIVAL_MS = 15_000;

export class ClaudeCode {
  private readonly collie: Pick<Parts, "settings" | "one" | "windows">;
  /** The folder with all extensions. */
  private readonly extensions: string;

  constructor(collie: ClaudeCode["collie"], extensions: string) {
    this.collie = collie;
    this.extensions = extensions;
  }

  private get folder(): string | undefined {
    return vscode.extensions.getExtension(CLAUDE_CODE)?.extensionPath;
  }

  find(): string | undefined {
    return findClaude(this.collie.settings.claudePath, this.folder ?? newestClaudeCode(this.extensions));
  }

  /** The one that Claude Code's extension runs. */
  bundled(): string | undefined {
    const folder = this.folder ?? newestClaudeCode(this.extensions);
    return folder && findClaude("", folder, "");
  }

  /** Right after someone trusts a window, its extensions are still on their way. Doesn't wait for one that isn't installed. */
  async arrives(): Promise<void> {
    if (this.folder || !newestClaudeCode(this.extensions)) return;
    await new Promise<void>((resolve) => {
      const done = () => {
        listener.dispose();
        clearTimeout(timer);
        resolve();
      };
      const listener = vscode.extensions.onDidChange(() => this.folder && done());
      const timer = setTimeout(done, ARRIVAL_MS);
    });
  }

  private get wrapper(): string | undefined {
    return vscode.workspace.getConfiguration("claudeCode").inspect<string>(WRAPPER)?.globalValue;
  }

  get isConnected(): boolean {
    return this.wrapper === this.collie.one.program;
  }

  /** Has Claude Code start its chats through Collie's program, which starts them in the right project. */
  async connect(): Promise<void> {
    const { one, windows } = this.collie;
    // In a container's window, this would go to the settings in there.
    if (!this.folder || windows.place !== undefined) return;
    await this.trustHome();
    if (this.isConnected) return;
    if (this.wrapper && !isCollies(this.wrapper)) throw new Error("Claude Code already starts through another program, which is named in the setting “Claude Code: Claude Process Wrapper”. Collie needs that setting to change between projects.");
    one.prepare();
    await vscode.workspace.getConfiguration("claudeCode").update(WRAPPER, one.program, vscode.ConfigurationTarget.Global);
  }

  /** The opposite. */
  async disconnect(): Promise<void> {
    if (!this.wrapper || !isCollies(this.wrapper)) return;
    // Without its extension, VS Code doesn't know the setting, and can't change it.
    await vscode.workspace.getConfiguration("claudeCode").update(WRAPPER, undefined, vscode.ConfigurationTarget.Global);
  }

  /** Otherwise Claude Code's extension asks about the empty folder of Collie's window. Collie made it, and asks for each project. */
  private async trustHome(): Promise<void> {
    const { one } = this.collie;
    const claude = this.bundled();
    if (!claude) return;
    one.prepare();
    const trust = await readTrust([claude], one.home);
    if (trust && !trust.trusted) await recordTrust([claude], one.home, trust);
  }
}
