// What Collie's pane shows: your projects with their chats, what needs you, who handed what to whom, how many tokens
// that took, the notes of one project at a time, and the settings.

import { nameOf, waitingShort, waitingText } from "./agents.ts";
import type { Ask } from "./asks.ts";
import { groupOf, mayShare, type Groups } from "./groups.ts";
import type { Panes } from "./shared.ts";
import type { Bucket } from "./ledger.ts";
import { idOfNote, isOutOfDate, notesIn, titleOfNote, type NotebookContent } from "./noteList.ts";
import type { Folder } from "./projectFolders.ts";
import { keeperOfNotes, projectOf } from "./projects.ts";
import { ago, sortRows, type Row } from "./rows.ts";
import { stepOf, type Handoff, type Past } from "./steps.ts";
import type { Theme } from "./themes.ts";
import type { Usage } from "./usage.ts";
import type { Done, Overlap } from "./work.ts";

export type Notify = "all" | "needsYou" | "off";

export interface Chat {
  /** As in `nameOf`. For one that isn't running, that is Claude Code's id for it. */
  name: string;
  title: string;
  root: string;
  project: string;
  state: Bucket | "failed";
  /** When something last happened in it, for example "4m". */
  ago: string;
  tokens: number;
  /** 1 to 3 while it is built, reviewed and fixed, 4 after that. */
  step?: number;
  /** What it does, or waits for, in a few words. */
  doing: string;
  /** What Collie can answer for the person. */
  ask?: Pick<Ask, "kind" | "verb" | "object" | "isWhole">;
  /** What it changed. */
  done?: Done;
  /** What a fresh chat found: how many notes, and whether the chat has them. */
  review?: { notes: number; isHandedOver: boolean };
  past: PastLine[];
  /** Claude is done, and Collie still knows enough about it. */
  canReview?: boolean;
  /** Claude is at work, and Collie runs it. */
  canStop?: boolean;
  /** The one in Claude Code's chat on the right. */
  isOnShow?: boolean;
}

/** Something that was done, for the Lines tab. */
export interface PastLine {
  text: string;
  ago: string;
  done?: Done;
  /** A fresh chat did it. */
  isAside: boolean;
}

/** Two or more chats that change the same files. */
export interface Clash {
  chats: string[];
  files: string[];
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
  tokens: number;
  clashes: Clash[];
}

export interface Section {
  group?: string;
  projects: Project[];
}

export interface Pane {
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
  /** Whether Collie asks Claude Code how much of the plan is used. */
  asksPlan: boolean;
  usage: Usage;
}

export type PageName = "Projects" | "Inbox" | "Lines" | "Usage" | "Notes" | "Settings";

/** What the page tells Collie: what was clicked. */
export type Click =
  | { do: "ready" | "setUp" | "pickProjects" | "newGroup" | "allSettings" | "testNotification" | "startOver" | "trust" }
  | { do: "open" | "seen" | "chatChanges" | "review" | "stop" | "handOver" | "choose" | "sendBack"; root: string; name: string }
  | { do: "start"; root: string; text: string; review: boolean }
  /** `object` is what the person saw, so that a yes is never one to something else. */
  | { do: "reply"; name: string; object: string; yes: boolean }
  | { do: "compare"; root: string; chats: string[]; file: string }
  | { do: "asksPlan"; value: boolean }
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

/** The other things that Collie tells the page. */
export type Order =
  | { show: PageName }
  /** Brings the keyboard into the line at the bottom. `text` goes back into it, because no chat started with it. */
  | { type: true; text?: string };

/** What Collie knows of a chat besides what is in its row. */
export interface About {
  tokens: number;
  ask?: Ask | undefined;
  handoff?: Handoff | undefined;
  done?: Done | undefined;
  /** The file it worked on last. */
  file?: string | undefined;
  isOnShow: boolean;
  /** Collie runs it, and Claude is at work. */
  canStop?: boolean;
}

export interface Facts extends Omit<Pane, "sections" | "elsewhere"> {
  /** `key` is that of a row. An old chat has none. */
  aboutOf: (session: string | undefined, key?: string) => About;
  overlaps: Overlap[];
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
  const { notebook, chosen, archiveAfter, systemNotifications, isMac, panes, isCalm, isRestricted, asksPlan, usage } = facts;
  const rows = sortRows([...facts.rows]);
  const groups: Groups = notebook.groups;
  const roots = listedProjects(chosen, groups);
  const projects = roots.map((root) => projectFor(facts, rows, roots, root)).sort((a, b) => a.name.localeCompare(b.name));
  const sections = [...Object.keys(groups), undefined].map((group): Section => {
    const inside = projects.filter((p) => groupOf(groups, p.root) === group);
    return { ...(group === undefined ? {} : { group }), projects: inside };
  });
  return {
    sections: sections.filter((s) => s.projects.length),
    elsewhere: sortRows([...facts.elsewhere]).map((r) => chatOf(facts, r)),
    archiveAfter, systemNotifications, isMac, panes, isCalm, isRestricted, asksPlan, usage,
  }; // prettier-ignore
}

function projectFor(facts: Facts, rows: Row[], roots: string[], root: string): Project {
  const { notebook, here, archived, folderOf, notifyOf } = facts;
  const { isGone, branch } = folderOf(root);
  const keeper = keeperOfNotes(root);
  const { name } = projectOf(root);
  const chats = rows.filter((r) => r.root === root);
  const old = facts.old.filter((o) => o.root === root);
  const inBucket = (b: Bucket) => chats.filter((r) => r.bucket === b).map((r) => chatOf(facts, r));
  const resting = (running: Row[], old: OldChat[]) => [...running, ...old].sort((a, b) => b.at - a.at).map((c) => ("key" in c ? chatOf(facts, c) : oldChatOf(facts, c, name)));
  const quiet = resting(chats.filter((r) => r.bucket === "quiet"), old.filter((o) => !o.isArchived));
  const archive = resting(archived.filter((r) => r.root === root), old.filter((o) => o.isArchived));
  const active = [...inBucket("needs"), ...inBucket("finished"), ...inBucket("working")];
  return {
    root,
    name,
    place: isGone ? "not found" : notebook.running.includes(root) ? "dev container" : facts.isDown(root) ? "container not running" : branch,
    here: root === here,
    chats: active,
    quiet,
    archive,
    tokens: [...active, ...quiet, ...archive].reduce((n, c) => n + c.tokens, 0),
    clashes: facts.overlaps.filter((o) => o.root === root).map(({ chats, files }) => ({ chats, files })),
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

function chatOf(facts: Facts, r: Row): Chat {
  const { agent, failed } = r.entry;
  const about = facts.aboutOf(agent.sessionId, r.key);
  const { ask, handoff, done, tokens, isOnShow } = about;
  const step = stepOf(handoff);
  const reviewed = handoff?.past.findLast((p) => p.what === "reviewed");
  // When it was already there as Collie first looked, nobody knows since when.
  const isUnknown = r.bucket !== "quiet" && r.entry.since === undefined;
  return {
    name: nameOf(agent), title: r.title, root: r.root, project: r.project, tokens,
    state: r.bucket === "finished" && failed ? "failed" : r.bucket,
    ago: isUnknown ? "" : ago(facts.now - r.at),
    doing: doingOf(r, about),
    past: pastOf(handoff?.past ?? [], facts.now),
    ...(r.bucket === "finished" || r.bucket === "quiet" ? { canReview: true } : {}),
    ...(about.canStop ? { canStop: true } : {}),
    ...(step === undefined ? {} : { step }),
    ...(r.bucket === "needs" && ask ? { ask: { kind: ask.kind, verb: ask.verb, object: ask.object, isWhole: ask.isWhole } } : {}),
    ...(done ? { done } : {}),
    ...(reviewed && handoff!.now !== "review" ? { review: { notes: reviewed.notes ?? 0, isHandedOver: !handoff!.notes } } : {}),
    ...(isOnShow ? { isOnShow } : {}),
  }; // prettier-ignore
}

function doingOf({ bucket, entry: { agent, failed } }: Row, { handoff, file }: About): string {
  if (bucket === "needs") return waitingShort(agent) ? waitingText(agent) : "is waiting for you";
  if (bucket === "finished") return failed ? "stopped with an error" : "ready for you";
  if (bucket !== "working") return "";
  if (handoff?.now === "review") return "a fresh chat is reviewing";
  return [handoff?.now === "fix" ? "fixing after the review" : "working", file].filter(Boolean).join(" · ");
}

/** The newest first. */
function pastOf(past: Past[], now: number): PastLine[] {
  return past.toReversed().map(({ what, at, notes = 0, done }) => {
    const some = notes === 1 ? "1 note" : notes ? `${notes} notes` : "no notes";
    const text = { built: "built", reviewed: `a fresh chat reviewed it: ${some}`, fixed: `went through ${notes === 1 ? "the note" : notes === 2 ? "both notes" : `all ${notes} notes`}` }[what];
    return { text, ago: ago(now - at), isAside: what === "reviewed", ...(done && what === "built" ? { done } : {}) };
  });
}

function oldChatOf(facts: Facts, { root, session, title, at }: OldChat, project: string): Chat {
  const { tokens, isOnShow } = facts.aboutOf(session);
  return { name: session, title, root, project, state: "quiet", ago: ago(facts.now - at), tokens, doing: "", past: [], ...(isOnShow ? { isOnShow } : {}) };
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
