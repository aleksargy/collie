// What the cockpit shows: whoever waits for you, and a card for every project, in a column for its group.

import { waitingShort } from "./agents.ts";
import { groupOf, type Groups } from "./groups.ts";
import type { Bucket } from "./ledger.ts";
import { isOutOfDate, notesIn, type NotebookContent } from "./noteList.ts";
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

export interface Card {
  root: string;
  name: string;
  /** The branch, or that it is in a dev container. */
  place: string;
  chats: Chat[];
  quiet: Chat[];
  /** Missing while nobody has counted yet. */
  files?: number;
  notes: number;
  outOfDate: number;
  /** The projects that shared notes with this one. */
  from: string[];
  notify: Notify;
}

export interface Column {
  group?: string;
  cards: Card[];
}

export interface Cockpit {
  grouped: boolean;
  waiting: Chat[];
  columns: Column[];
  counts: { projects: number; chats: number; working: number; finished: number };
}

/** What the page tells Collie: what was clicked. */
export type Click =
  | { do: "ready" | "newGroup" | "settings" | "refresh" | "oneWindow" }
  | { do: "open"; key: string }
  | { do: "changes" | "notes" | "updateNotes" | "start"; root: string }
  | { do: "notify"; root: string; value: Notify }
  | { do: "theme"; value: Theme };

/** What Collie tells the page. Without a cockpit, `problem` says why. */
export interface Drawing {
  theme: Theme;
  cockpit?: Cockpit;
  problem?: string;
}

export interface Facts {
  rows: Row[];
  notebook: NotebookContent;
  /** How many files the chats of each project changed. */
  files: Map<string, number>;
  branchOf: (root: string) => string;
  notifyOf: (root: string) => Notify;
  now: number;
}

export function cockpitOf(facts: Facts): Cockpit {
  const { notebook, now } = facts;
  const rows = sortRows([...facts.rows]);
  const groups: Groups = notebook.groups;
  const roots = [...new Set([...rows.map((r) => r.root), ...notebook.projects, ...Object.values(groups).flat()])];
  const cards = roots.map((root) => cardOf(facts, rows, root)).sort((a, b) => a.name.localeCompare(b.name));
  const columns = [...Object.keys(groups), undefined].map((group): Column => {
    const inside = cards.filter((c) => groupOf(groups, c.root) === group);
    return { ...(group === undefined ? {} : { group }), cards: inside };
  });
  const count = (bucket: Bucket) => rows.filter((r) => r.bucket === bucket).length;
  return {
    grouped: Object.keys(groups).length > 0,
    waiting: rows.filter((r) => r.bucket === "needs").map((r) => chatOf(r, now)),
    columns: columns.filter((c) => c.cards.length),
    counts: { projects: cards.length, chats: rows.length, working: count("working"), finished: count("finished") },
  };
}

function cardOf({ notebook, files, branchOf, notifyOf, now }: Facts, rows: Row[], root: string): Card {
  const here = rows.filter((r) => r.root === root);
  const inBucket = (b: Bucket) => here.filter((r) => r.bucket === b).map((r) => chatOf(r, now));
  const notes = notesIn(notebook, root);
  const count = files.get(root);
  return {
    root,
    name: projectOf(root).name,
    place: notebook.running.includes(root) ? "dev container" : branchOf(root),
    chats: [...inBucket("needs"), ...inBucket("finished"), ...inBucket("working")],
    quiet: inBucket("quiet"),
    ...(count === undefined ? {} : { files: count }),
    notes: notes.length,
    outOfDate: notes.filter(isOutOfDate).length,
    from: [...new Set(notes.filter((n) => n.isCopy).map((n) => n.share!.from))],
    notify: notifyOf(root),
  };
}

function chatOf(r: Row, now: number): Chat {
  const failed = r.bucket === "finished" && r.entry.failed;
  const what = { needs: waitingShort(r.entry.agent) || "waiting", finished: failed ? "failed" : "finished", working: "working", quiet: "" }[r.bucket];
  const when = r.entry.since === undefined ? "" : ago(now - r.entry.since);
  return { key: r.key, title: r.title, project: r.project, state: failed ? "failed" : r.bucket, text: [what, when].filter(Boolean).join(" · ") };
}

/** The setting is typed by hand too, so only take what it can be. */
export function readNotify(value: unknown, fallback: Notify): Notify {
  return value === "all" || value === "needsYou" || value === "off" ? value : fallback;
}
