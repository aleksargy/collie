// The parts of Collie in one window. Each has a file of its own, and knows the others through this.

import type * as vscode from "vscode";
import type { ChangedFiles } from "./changedFiles.ts";
import type { ChatPane } from "./chatPane.ts";
import type { Chats } from "./chats.ts";
import type { ClaudeCode } from "./claudeCode.ts";
import type { ContainerAgents } from "./containers.ts";
import type { RoomForFiles } from "./layout.ts";
import type { Navigation } from "./navigation.ts";
import type { NotebookPane } from "./notebookPane.ts";
import type { Notifications } from "./notifications.ts";
import type { OpenFiles } from "./openFiles.ts";
import type { OneWindow } from "./oneWindow.ts";
import type { ProjectList } from "./projectList.ts";
import type { Reading } from "./reading.ts";
import type { Settings } from "./settings.ts";
import type { SetUp } from "./setUp.ts";
import type { Shared } from "./shared.ts";
import type { Stage } from "./stage.ts";
import type { Terminals } from "./terminals.ts";
import type { Windows } from "./windows.ts";

export interface Parts {
  readonly log: vscode.LogOutputChannel;
  readonly settings: Settings;
  readonly shared: Shared;
  readonly containers: ContainerAgents;
  readonly claudeCode: ClaudeCode;
  /** What this window remembers, also when it is closed. */
  readonly memory: vscode.Memento;
  /** The folder where Collie keeps its files. */
  readonly storage: string;
  /** Collie's window, or what it will be. */
  one: OneWindow;
  readonly stage: Stage;
  readonly terminals: Terminals;
  readonly openFiles: OpenFiles;
  readonly room: RoomForFiles;
  readonly chats: Chats;
  readonly chatPane: ChatPane;
  readonly projectList: ProjectList;
  readonly notebook: NotebookPane;
  readonly reading: Reading;
  readonly changedFiles: ChangedFiles;
  readonly notifications: Notifications;
  readonly navigation: Navigation;
  readonly setUp: SetUp;
  readonly windows: Windows;

  /** Where to find docker, unless the person doesn't want Collie to look into containers. */
  docker(): string | undefined;
  /** Draws the pane again. */
  draw(): void;
  /** Sorts the chats again, and then draws. */
  redraw(): void;
  /** Says what went wrong, to the person and in the log. */
  failed(e: unknown): void;
  /** From now on, Collie reads and writes nothing by itself any more. */
  stop(): void;
  /** Takes that back. */
  start(): void;
}
