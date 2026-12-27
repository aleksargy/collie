// The parts of Collie in one window. Each has a file of its own, and knows the others through this.

import type * as vscode from "vscode";
import type { Answers } from "./answers.ts";
import type { Asks } from "./asks.ts";
import type { ChangedFiles } from "./changedFiles.ts";
import type { ChatPane } from "./chatPane.ts";
import type { Chats } from "./chats.ts";
import type { ClaudeCode } from "./claudeCode.ts";
import type { ContainerAgents } from "./containers.ts";
import type { Exams } from "./exams.ts";
import type { GroupDialogs } from "./groupDialogs.ts";
import type { Handoffs } from "./handoffs.ts";
import type { History } from "./history.ts";
import type { Inspection } from "./inspection.ts";
import type { RoomForFiles } from "./layout.ts";
import type { Lessons } from "./lessons.ts";
import type { Meter } from "./meter.ts";
import type { Months } from "./months.ts";
import type { Navigation } from "./navigation.ts";
import type { Notifications } from "./notifications.ts";
import type { OpenFiles } from "./openFiles.ts";
import type { OneWindow } from "./oneWindow.ts";
import type { Order } from "./pane.ts";
import type { ProjectList } from "./projectList.ts";
import type { ProjectNotes } from "./projectNotes.ts";
import type { Reading } from "./reading.ts";
import type { Runs } from "./runs.ts";
import type { Settings } from "./settings.ts";
import type { SetUp } from "./setUp.ts";
import type { Shared } from "./shared.ts";
import type { Stage } from "./stage.ts";
import type { Terminals } from "./terminals.ts";
import type { Times } from "./times.ts";
import type { Windows } from "./windows.ts";
import type { Work } from "./work.ts";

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
  readonly groups: GroupDialogs;
  readonly notes: ProjectNotes;
  readonly reading: Reading;
  readonly changedFiles: ChangedFiles;
  /** What the chats have changed so far. */
  readonly work: Work;
  /** The chats that Collie runs itself. */
  readonly runs: Runs;
  readonly handoffs: Handoffs;
  /** What the chats did, once they are done. */
  readonly inspection: Inspection;
  /** When each chat worked, and when it waited for the person. */
  readonly times: Times;
  /** What the person keeps saying, and the rules that came of it. */
  readonly lessons: Lessons;
  /** Tries a new skill before it takes the place of an old one. */
  readonly exams: Exams;
  /** What each month's finished pull requests say. */
  readonly months: Months;
  /** What changed in the skills, rules and checks. */
  readonly history: History;
  /** What the chats ask. */
  readonly asks: Asks;
  readonly answers: Answers;
  /** Knows how much of the plan is used. */
  readonly meter: Meter;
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
  /** Tells the page in the pane to do something, once it is in sight. */
  order(order: Order): void;
  /** Opens the box for a new chat in the pane. Without `root` it is for the project on show. */
  write(root?: string, text?: string): Promise<void>;
  /** Reads the list of chats again at once, and often for the next few seconds: something has just begun or ended. */
  lookAgain(): void;
  /** Says what went wrong, to the person and in the log. */
  failed(e: unknown): void;
  /** From now on, Collie reads and writes nothing by itself any more. */
  stop(): void;
  /** Takes that back. */
  start(): void;
}
