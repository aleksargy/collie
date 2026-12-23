// Claude Code's extension, and the claude command.

import * as vscode from "vscode";
import { findClaude, newestClaudeCode } from "./claude.ts";
import { CLAUDE_CODE, WRAPPER } from "./layout.ts";
import type { Parts } from "./parts.ts";
import { readTrust, recordTrust } from "./trust.ts";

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
    return this.folder && findClaude("", this.folder, "");
  }

  /** Has Claude Code start its chats through Collie's program, which starts them in the right project. */
  async connect(): Promise<void> {
    const { one, windows } = this.collie;
    // In a container's window, this would go to the settings in there.
    if (!this.folder || windows.place !== undefined) return;
    const settings = vscode.workspace.getConfiguration("claudeCode");
    const now = settings.inspect<string>(WRAPPER)?.globalValue;
    await this.trustHome();
    if (now === one.program) return;
    if (now) throw new Error("Claude Code already starts through another program, which is named in the setting “Claude Code: Claude Process Wrapper”. Collie needs that setting to change between projects.");
    one.prepare();
    await settings.update(WRAPPER, one.program, vscode.ConfigurationTarget.Global);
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
