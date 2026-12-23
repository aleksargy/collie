// What Collie's pane shows: whoever waits for you, your projects under the headings of their groups, the
// notes of one project at a time, and the settings.

import { nameOf, waitingShort } from "./agents.ts";
import { groupOf, mayShare, type Groups } from "./groups.ts";
import type { Panes } from "./shared.ts";
import type { Bucket } from "./ledger.ts";
import { idOfNote, isOutOfDate, notesIn, titleOfNote, type NotebookContent } from "./noteList.ts";
import type { Folder } from "./projectFolders.ts";
import { keeperOfNotes, projectOf } from "./projects.ts";
import { ago, sortRows, type Row } from "./rows.ts";
import type { Theme } from "./themes.ts";

export type Notify = "all" | "needsYou" | "off";

export interface Chat {
  /** As in `nameOf`. For one that isn't running, that is Claude Code's id for it. */
  name: string;
  title: string;
  root: string;
  project: string;
  state: Bucket | "failed";
  /** For example "permission · 4m". */
  text: string;
}

/** A chat that isn't running any more. */
export interface OldChat {
  root: string;
  session: string;
  title: string;
  /** When something was last said in it. */
  at: number;
  isArchived: boolean;
}

export interface NoteLine {
  id: string;
  title: string;
  /** For a copy: the project it is from. */
  from?: string;
  /** Changed since it was shared. */
  outOfDate: boolean;
  /** The projects it is or can be shared with. */
  to: { root: string; name: string; on: boolean }[];
}

export interface Project {
  root: string;
  name: string;
  /** The branch, that it is in a dev container, or that its folder is gone. */
  place: string;
  /** The one this window is for. */
  here: boolean;
  /** Those that wait, have finished or are at work. */
  chats: Chat[];
  /** All others, the newest first. Whether one is running makes no difference to anyone. */
  quiet: Chat[];
  archive: Chat[];
  notes: NoteLine[];
  /** The name of the project that has this one's notes, if that is another one. */
  notesWith?: string;
  notify: Notify;
}

export interface Section {
  group?: string;
  projects: Project[];
}

export interface Pane {
  waiting: Chat[];
  sections: Section[];
  /** After how many days without a word a chat goes to the archive by itself. 0 for never. */
  archiveAfter: number;
  /** The chats that are at work, wait or have finished in projects that aren't listed. */
  elsewhere: Chat[];
  systemNotifications: boolean;
  isMac: boolean;
  panes: Panes;
  isCalm: boolean;
  /** The person hasn't said yet that they trust the files in this window. */
  isRestricted: boolean;
}

export type PageName = "Projects" | "Notes" | "Settings";

/** What the page tells Collie: what was clicked. */
export type Click =
  | { do: "ready" | "setUp" | "pickProjects" | "newGroup" | "allSettings" | "testNotification" | "startOver" | "trust" }
  | { do: "open" | "seen" | "chatChanges"; root: string; name: string }
  | { do: "archive"; root: string; name: string; on: boolean }
  | { do: "archiveAfter"; days: number }
  | { do: "add" | "go" | "newChat" | "openAlone" | "moveToGroup" | "takeOff" | "updateNotes"; root: string }
  | { do: "notify"; root: string; value: Notify }
  | { do: "openNote" | "stopCopy" | "deleteNote"; root: string; id: string }
  | { do: "shareNote"; root: string; id: string; to: string; on: boolean }
  | { do: "chooseProjects" | "renameGroup" | "removeGroup"; group: string }
  | { do: "theme"; value: Theme }
  | { do: "calm"; value: boolean }
  | { do: "size"; window: number; left: number }
  | { do: "systemNotifications"; value: boolean };

/** What Collie tells the page. */
export interface Drawing {
  theme: Theme;
  pane: Pane;
  /** Why no chats are there. */
  problem?: string;
}

export interface Facts extends Omit<Pane, "waiting" | "sections" | "elsewhere"> {
  rows: Row[];
  /** Those to show of projects that aren't listed. */
  elsewhere: Row[];
  /** Those in the archive that are still running. */
  archived: Row[];
  notebook: NotebookContent;
  /** The projects someone chose. */
  chosen: string[];
  /** The project this window is for. */
  here: string | undefined;
  old: OldChat[];
  folderOf: (root: string) => Folder;
  notifyOf: (root: string) => Notify;
  /** Whether the project works in a dev container that isn't running. */
  isDown: (root: string) => boolean;
  now: number;
}

/** Only what someone chose, so that nothing turns up by itself. A project in a group was chosen too. */
export function listedProjects(chosen: string[], groups: Groups): string[] {
  return [...new Set([...chosen, ...Object.values(groups).flat()])];
}

export function paneOf(facts: Facts): Pane {
  const { notebook, chosen, now, archiveAfter, systemNotifications, isMac, panes, isCalm, isRestricted } = facts;
  const rows = sortRows([...facts.rows]);
  const groups: Groups = notebook.groups;
  const roots = listedProjects(chosen, groups);
  const projects = roots.map((root) => projectFor(facts, rows, roots, root)).sort((a, b) => a.name.localeCompare(b.name));
  const sections = [...Object.keys(groups), undefined].map((group): Section => {
    const inside = projects.filter((p) => groupOf(groups, p.root) === group);
    return { ...(group === undefined ? {} : { group }), projects: inside };
  });
  return {
    waiting: rows.filter((r) => r.bucket === "needs").map((r) => chatOf(r, now)),
    sections: sections.filter((s) => s.projects.length),
    elsewhere: sortRows([...facts.elsewhere]).map((r) => chatOf(r, now)),
    archiveAfter, systemNotifications, isMac, panes, isCalm, isRestricted,
  }; // prettier-ignore
}

function projectFor(facts: Facts, rows: Row[], roots: string[], root: string): Project {
  const { notebook, here, archived, folderOf, notifyOf, now } = facts;
  const { isGone, branch } = folderOf(root);
  const keeper = keeperOfNotes(root);
  const { name } = projectOf(root);
  const chats = rows.filter((r) => r.root === root);
  const old = facts.old.filter((o) => o.root === root);
  const inBucket = (b: Bucket) => chats.filter((r) => r.bucket === b).map((r) => chatOf(r, now));
  const resting = (running: Row[], old: OldChat[]) => [...running, ...old].sort((a, b) => b.at - a.at).map((c) => ("key" in c ? chatOf(c, now) : oldChatOf(c, name, now)));
  return {
    root,
    name,
    place: isGone ? "not found" : notebook.running.includes(root) ? "dev container" : facts.isDown(root) ? "container not running" : branch,
    here: root === here,
    chats: [...inBucket("needs"), ...inBucket("finished"), ...inBucket("working")],
    quiet: resting(chats.filter((r) => r.bucket === "quiet"), old.filter((o) => !o.isArchived)),
    archive: resting(archived.filter((r) => r.root === root), old.filter((o) => o.isArchived)),
    notes: notesFor(notebook, roots, root),
    ...(keeper.root === root ? {} : { notesWith: keeper.name }),
    notify: notifyOf(root),
  };
}

function notesFor(notebook: NotebookContent, roots: string[], root: string): NoteLine[] {
  return notesIn(notebook, root).map((node): NoteLine => {
    const { share, isCopy, note } = node;
    const line = { id: idOfNote(node), title: titleOfNote(node), outOfDate: isOutOfDate(node) };
    if (isCopy) return { ...line, from: share!.from, to: [] };
    const shared = share?.to ?? [];
    const others = note ? roots.filter((r) => r !== root && keeperOfNotes(r).root === r && mayShare(notebook.groups, root, r)) : [];
    const to = [...new Set([...shared, ...others])].map((r) => ({ root: r, name: projectOf(r).name, on: shared.includes(r) }));
    return { ...line, to: to.sort((a, b) => a.name.localeCompare(b.name)) };
  });
}

function chatOf(r: Row, now: number): Chat {
  const failed = r.bucket === "finished" && r.entry.failed;
  const what = { needs: waitingShort(r.entry.agent) || "waiting", finished: failed ? "failed" : "finished", working: "working", quiet: "" }[r.bucket];
  const when = r.bucket !== "quiet" && r.entry.since === undefined ? "" : ago(now - r.at);
  return { name: nameOf(r.entry.agent), title: r.title, root: r.root, project: r.project, state: failed ? "failed" : r.bucket, text: [what, when].filter(Boolean).join(" · ") };
}

function oldChatOf({ root, session, title, at }: OldChat, project: string, now: number): Chat {
  return { name: session, title, root, project, state: "quiet", text: ago(now - at) };
}

/** The settings are typed by hand too, so only take what they can be. */
export function readNotify(value: unknown, fallback: Notify): Notify {
  return value === "all" || value === "needsYou" || value === "off" ? value : fallback;
}

/** How often to look for what is new. With longer breaks than a minute, Collie would take what it finds for old news. */
export function readSeconds(value: unknown): number {
  return typeof value === "number" && !isNaN(value) ? Math.min(Math.max(1, value), 60) : 3;
}

export const ARCHIVE_AFTER = 14;

export function readDays(value: unknown): number {
  return typeof value === "number" && value >= 0 ? value : ARCHIVE_AFTER;
}
