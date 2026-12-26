// Which open tabs go with their project, and how they come back. The work itself is in openFiles.ts.

import { isInside } from "./projects.ts";

export interface Tab {
  uri: string;
  /** For a comparison: the left side, and the tab's title. */
  original?: string;
  label: string;
  /** For files that have an editor of their own, like pictures and notebooks. */
  viewType?: string;
  /** Counted from 1. */
  column: number;
  isPinned: boolean;
  isActive: boolean;
  /** Its title is in italics, and the next file takes its place. Collie 0.9 didn't write it down. */
  isPreview?: boolean;
}

/** How the space for files is split. VS Code's own format. */
export interface Layout {
  orientation?: number;
  size?: number;
  groups?: Layout[];
}

export interface Tabs {
  layout: Layout | undefined;
  tabs: Tab[];
}

/** New files without a name, and changes that Claude Code asks about. They can't come back once they are closed. */
const PASSING = /^(untitled|_claude\w*):/;

/** What to write down of a project that someone leaves. `guests` are files of other projects that are still open because they weren't saved. */
export function ownTabs(tabs: Tab[], guests: string[]): Tab[] {
  return tabs.filter((t) => !guests.includes(t.uri) && !PASSING.test(t.uri));
}

/**
 * Leaves out the columns that would come back empty. They can also belong to a window that someone made for a file, and
 * the files in it come back in the big one. VS Code doesn't say which columns those are, but the layout doesn't have them.
 */
export function withoutGaps(layout: Layout | undefined, tabs: Tab[]): Tabs {
  const columns = [...new Set(tabs.map((t) => t.column))].sort((a, b) => a - b);
  const isWhole = layout !== undefined && columns.length === columnsIn(layout);
  return {
    layout: isWhole ? layout : { groups: columns.map(() => ({})) },
    tabs: tabs.map((t) => ({ ...t, column: columns.indexOf(t.column) + 1 })),
  };
}

const columnsIn = ({ groups }: Layout): number => (groups ? groups.reduce((sum, g) => sum + columnsIn(g), 0) : 1);

/** Whether the open files are those of another project, and none is of this one. */
export function areFromElsewhere(files: string[], root: string, listed: string[]): boolean {
  // A project can be inside another one.
  const roots = [root, ...listed].sort((a, b) => b.length - a.length);
  const owners = files.map((f) => roots.find((r) => isInside(f, r)));
  return !owners.includes(root) && owners.some((o) => o !== undefined);
}
