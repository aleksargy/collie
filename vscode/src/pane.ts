// What Collie's pane shows: whoever waits for you, your projects under the headings of their groups, the
// notes of one project at a time, and the settings.

import { waitingShort } from "./agents.ts";
import { groupOf, mayShare, type Groups } from "./groups.ts";
import type { Layout } from "./layout.ts";
import type { Bucket } from "./ledger.ts";
import { idOfNote, isOutOfDate, notesIn, titleOfNote, type NotebookContent } from "./noteList.ts";
import { projectOf } from "./projects.ts";
import { ago, sortRows, type Row } from "./rows.ts";
import type { Theme } from "./themes.ts";

export type Notify = "all" | "needsYou" | "off";

export interface Chat {
  key: string;
  title: string;
  project: string;
  state: Bucket | "failed";
  /** For example "permission · 4m". */
  text: string;
}

/** A chat that isn't running any more. */
export interface OldChat {
  session: string;
  title: string;
  /** When something was last written in it. */
  at: number;
}

export interface ChangedFile {
  file: string;
  name: string;
  /** Its folder within the project, and whether it is new or deleted. */
  text: string;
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
  /** The branch, or that it is in a dev container. */
  place: string;
  /** The one this window is for. */
  here: boolean;
  chats: Chat[];
  quiet: Chat[];
  /** Those that aren't running any more. Only for the project of this window. */
  old: { session: string; title: string; text: string }[];
  /** Only for the project of this window. Missing while nobody has looked yet. */
  files?: ChangedFile[];
  notes: NoteLine[];
  notify: Notify;
}

export interface Section {
  group?: string;
  projects: Project[];
}

export interface Pane {
  waiting: Chat[];
  sections: Section[];
  hidden: number;
  /** How many chats are at work, wait or have finished in projects that aren't listed. */
  elsewhere: number;
  systemNotifications: boolean;
  isMac: boolean;
  /** Where the chat is, or undefined until the panes are in place. */
  layout: Layout | undefined;
  /** Where the person wants the chat. */
  wantedLayout: Layout;
  isCalm: boolean;
  /** This window has no icon bar, so nothing else leads to Source Control. */
  isBare: boolean;
  /** The person hasn't said yet that they trust the files in this window. */
  isRestricted: boolean;
}

export type PageName = "Projects" | "Notes" | "Settings";

/** What the page tells Collie: what was clicked. */
export type Click =
  | { do: "ready" | "setUp" | "pickProjects" | "newGroup" | "showHidden" | "allSettings" | "testNotification" | "startOver" | "trust" }
  | { do: "open"; key: string }
  | { do: "openOld"; session: string }
  | { do: "go" | "newChat" | "changes" | "updateNotes"; root: string }
  | { do: "file"; file: string }
  | { do: "notify"; root: string; value: Notify }
  | { do: "openNote" | "stopCopy"; root: string; id: string }
  | { do: "shareNote"; root: string; id: string; to: string; on: boolean }
  | { do: "editGroup"; group: string }
  | { do: "theme"; value: Theme }
  | { do: "page"; name: PageName }
  | { do: "layout"; value: Layout }
  | { do: "calm"; value: boolean }
  | { do: "sourceControl" }
  | { do: "systemNotifications"; value: boolean };

/** What Collie tells the page. Without a pane, `problem` says why. */
export interface Drawing {
  theme: Theme;
  pane?: Pane;
  problem?: string;
}

export interface Facts extends Omit<Pane, "waiting" | "sections"> {
  rows: Row[];
  notebook: NotebookContent;
  /** The projects someone chose. */
  chosen: string[];
  /** The project this window is for. */
  here: string | undefined;
  files: ChangedFile[] | undefined;
  old: OldChat[];
  branchOf: (root: string) => string;
  notifyOf: (root: string) => Notify;
  now: number;
}

/** Only what someone chose, so that nothing turns up by itself. A project in a group was chosen too. */
export function listedProjects(chosen: string[], groups: Groups): string[] {
  return [...new Set([...chosen, ...Object.values(groups).flat()])];
}

export function paneOf(facts: Facts): Pane {
  const { notebook, chosen, now, hidden, elsewhere, systemNotifications, isMac, layout, wantedLayout, isCalm, isBare, isRestricted } = facts;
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
    hidden, elsewhere, systemNotifications, isMac, layout, wantedLayout, isCalm, isBare, isRestricted,
  }; // prettier-ignore
}

function projectFor(facts: Facts, rows: Row[], roots: string[], root: string): Project {
  const { notebook, here, files, old, branchOf, notifyOf, now } = facts;
  const chats = rows.filter((r) => r.root === root);
  const inBucket = (b: Bucket) => chats.filter((r) => r.bucket === b).map((r) => chatOf(r, now));
  return {
    root,
    name: projectOf(root).name,
    place: notebook.running.includes(root) ? "dev container" : branchOf(root),
    here: root === here,
    chats: [...inBucket("needs"), ...inBucket("finished"), ...inBucket("working")],
    quiet: inBucket("quiet"),
    old: root === here ? old.map(({ session, title, at }) => ({ session, title, text: ago(now - at) })) : [],
    ...(root === here && files ? { files } : {}),
    notes: notesFor(notebook, roots, root),
    notify: notifyOf(root),
  };
}

function notesFor(notebook: NotebookContent, roots: string[], root: string): NoteLine[] {
  return notesIn(notebook, root).map((node): NoteLine => {
    const { share, isCopy, note } = node;
    const line = { id: idOfNote(node), title: titleOfNote(node), outOfDate: isOutOfDate(node) };
    if (isCopy) return { ...line, from: share!.from, to: [] };
    const shared = share?.to ?? [];
    const others = note ? roots.filter((r) => r !== root && mayShare(notebook.groups, root, r)) : [];
    const to = [...new Set([...shared, ...others])].map((r) => ({ root: r, name: projectOf(r).name, on: shared.includes(r) }));
    return { ...line, to: to.sort((a, b) => a.name.localeCompare(b.name)) };
  });
}

function chatOf(r: Row, now: number): Chat {
  const failed = r.bucket === "finished" && r.entry.failed;
  const what = { needs: waitingShort(r.entry.agent) || "waiting", finished: failed ? "failed" : "finished", working: "working", quiet: "" }[r.bucket];
  const when = r.entry.since === undefined ? "" : ago(now - r.entry.since);
  return { key: r.key, title: r.title, project: r.project, state: failed ? "failed" : r.bucket, text: [what, when].filter(Boolean).join(" · ") };
}

/** The settings are typed by hand too, so only take what they can be. */
export function readNotify(value: unknown, fallback: Notify): Notify {
  return value === "all" || value === "needsYou" || value === "off" ? value : fallback;
}
