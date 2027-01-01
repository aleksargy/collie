// What Collie's pane shows: your projects with their chats, what needs you, who handed what to whom, the notes of one
// project at a time, and the settings.

import { isInterrupted, isOutOfReach, nameOf, stillRuns, waitingShort, waitingText } from "./agents.ts";
import type { Ask } from "./asks.ts";
import { onwardFrom, stepOfChat, type Work } from "./course.ts";
import { groupOf, type Groups } from "./groups.ts";
import type { Panes } from "./shared.ts";
import type { Bucket } from "./ledger.ts";
import type { Findings } from "./inspection.ts";
import type { ExamLine } from "./examLines.ts";
import type { LessonsPage } from "./lessonLines.ts";
import type { PlanLine } from "./limits.ts";
import type { MonthsLine } from "./months.ts";
import { idOf, type Note } from "./notes.ts";
import { placeOf, sayPoint, sourceOf, type Point, type PointKind } from "./points.ts";
import type { Folder } from "./projectFolders.ts";
import { projectOf } from "./projects.ts";
import type { Proof } from "./proof.ts";
import { ago, midnight, sortRows, type Row } from "./rows.ts";
import type { ShiftLine } from "./shiftLines.ts";
import { stepOf, type Handoff, type Past } from "./steps.ts";
import type { Theme } from "./themes.ts";
import type { Skill } from "./transcripts.ts";
import type { DayLines, ReasonLine } from "./waitLines.ts";
import { barsOf, type Bar, type Day } from "./waits.ts";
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
  /** The same as a time. */
  at: number;
  /** 1 to 3 while it is built, reviewed and fixed, 4 after that. */
  step?: number;
  /** What it does, or waits for, in a few words. */
  doing: string;
  /** Claude has answered, and goes on once these are done: what still runs in the background. */
  waitsFor?: string[];
  /** Claude is at work, and so are these for it: what it calls each of its helpers. */
  helpers?: string[];
  /** What Collie can answer for the person. */
  ask?: Pick<Ask, "kind" | "verb" | "object" | "isWhole"> & {
    /** What became of the question before, if this one came right after it. */
    next?: string;
  };
  /** What it changed. */
  done?: Done;
  /** What a fresh chat found: how many notes, and whether the chat has them. */
  review?: { notes: number; isHandedOver: boolean };
  /** What is known for certain about it, now that it is done. */
  proofs?: Proof[];
  /** How Claude itself puts it. */
  says?: string;
  /** How much of what the person asked for isn't there. */
  missing?: number;
  /** Another program has it, so Collie can't tell it anything. */
  isOutOfReach?: boolean;
  past: PastLine[];
  /** When it worked today, and when it waited for the person. */
  bars?: Bar[];
  /** Claude is done, and Collie still knows enough about it. */
  canReview?: boolean;
  /** Whether a fresh chat reviews it once Claude is done. Missing when nobody can choose that now. */
  isReviewPlanned?: boolean;
  /** Claude is at work, and Collie runs it. */
  canStop?: boolean;
  /** The one in Claude Code's chat on the right. */
  isOnShow?: boolean;
  /** It is quiet, but the person had to do with it today. */
  isFromToday?: boolean;
  /** How it ended. The person has opened it since, so it is quiet, but it stays in the Inbox until they are done with it. */
  opened?: "finished" | "failed";
  /** It was cut off at work, and can't go on by itself. */
  isInterrupted?: boolean;
  /** Where it stands on the course from the spec to the pull request. Missing for a chat that ran no skill for any step. */
  work?: Work;
  /** What the button says that sends it on from there, and the letter for it. Missing where nobody can send it on now. */
  onward?: { label: string; key: string };
  /** The paint of its project, as in paint.ts. Missing for a project that isn't on the list. */
  mark?: number;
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

/** Something that was found, and that nobody has settled. */
export interface PointLine {
  id: string;
  root: string;
  kind: PointKind;
  text: string;
  /** The project, and the chat that it is from. */
  source: string;
  /** Where it is in the project. Empty if it isn't about one place. */
  place: string;
  /** Why the person leaves it. */
  why?: string;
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
  /** Those of the quiet ones that something happened in lately, for the Lines tab. */
  history: Chat[];
  archive: Chat[];
  notes: NoteLine[];
  /** The name of the project that has this one's notes, if that is another one. */
  notesWith?: string;
  notify: Notify;
  clashes: Clash[];
  /** The paint that its chats have, as in paint.ts. */
  mark: number;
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
  /** What was found and never settled, the newest first, and what the person left on purpose. */
  points: PointLine[];
  left: PointLine[];
  /** Who waited for whom today. Missing as long as there is little to say. */
  day?: DayLines | undefined;
  /** What the chats waited for lately. */
  reasons: ReasonLine[];
  /** Whether Collie says once more that a chat has waited for a while. */
  reminds: boolean;
  /** Whether a fresh chat compares finished work with what the person asked for. */
  comparesWork: boolean;
  /** What the person keeps saying to Claude, and whether their rules hold. */
  lessons: LessonsPage;
  exam: ExamLine;
  /** Whether Claude looks for that by itself. */
  findsLessons: boolean;
  /** What changed in the skills, rules and checks, the newest first. */
  shifts: ShiftLine[];
  /** The pages about the months. */
  months: MonthsLine;
  /** Whether Claude has a part in them by itself. */
  writesMonth: boolean;
  systemNotifications: boolean;
  playsSound: boolean;
  /** Whether the Mac stays awake while a chat is at work, and whether Collie is keeping it awake right now. */
  keepsAwake: boolean;
  isKeptAwake: boolean;
  isMac: boolean;
  panes: Panes;
  isCalm: boolean;
  /** The person hasn't said yet that they trust the files in this window. */
  isRestricted: boolean;
  /** Whether Collie asks Claude Code how much of the plan is used. */
  asksPlan: boolean;
  /** Whether the box for a new chat is always there. */
  hasLine: boolean;
  /** Whether the chats are sheep, with the dog and the field above the tabs. Without that, each one has a ring. */
  hasFlock: boolean;
  /** How much of it that is. */
  plan?: PlanLine | undefined;
}

export type PageName = "Projects" | "Inbox" | "Lines" | "Lessons" | "Notes" | "Settings";

/** What the page tells Collie: what was clicked. */
export type Click =
  | { do: "ready" | "setUp" | "pickProjects" | "newGroup" | "allSettings" | "testNotification" | "startOver" | "trust" | "findLessons" | "newExam" | "showExam" }
  | { do: "open" | "finish" | "chatChanges" | "review" | "stop" | "handOver" | "choose" | "check" | "runTests" | "sendMissing" | "stopWaiting" | "sendOn" | "carryOn"; root: string; name: string }
  /** About a point that nobody has settled. */
  | { do: "settle" | "leave" | "takeBack" | "showPoint"; root: string; id: string }
  | { do: "start"; root: string; text: string }
  | { do: "planReview"; root: string; name: string; on: boolean }
  /** `object` is what the person saw, so that a yes is never one to something else. */
  | { do: "reply"; name: string; object: string; yes: boolean }
  | { do: "compare"; root: string; chats: string[]; file: string }
  /** About something that chats wait for. `question` is what one asked. */
  | { do: "allowAlways"; root: string; id: string }
  | { do: "writeDown"; root: string; question: string; task: string }
  /** About something that the person keeps saying. */
  | { do: "makeRule" | "makeCheck" | "fixCheck" | "refuseLesson" | "takeLessonBack"; id: string }
  | { do: "asksPlan" | "hasLine" | "hasFlock" | "comparesWork" | "reminds" | "findsLessons" | "writesMonth"; value: boolean }
  | { do: "openMonth"; month: string }
  /** A change in how the person works. */
  | { do: "showShift"; id: string }
  | { do: "archive"; root: string; name: string; on: boolean }
  | { do: "archiveAfter"; days: number }
  | { do: "add" | "go" | "newChat" | "openAlone" | "moveToGroup" | "takeOff"; root: string }
  | { do: "notify"; root: string; value: Notify }
  | { do: "openNote" | "deleteNote"; root: string; id: string }
  | { do: "chooseProjects" | "renameGroup" | "removeGroup"; group: string }
  | { do: "theme"; value: Theme }
  | { do: "calm"; value: boolean }
  | { do: "size"; window: number; left: number }
  | { do: "systemNotifications" | "playsSound" | "keepsAwake"; value: boolean };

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
  /** Opens the box for a new chat. Without `root` it is for the project on show. */
  | { write: true; root?: string | undefined; text?: string | undefined };

/** What Collie knows of a chat besides what is in its row. */
export interface About {
  ask?: Ask | undefined;
  /** What became of the question before that, if it was only a moment ago. */
  next?: string | undefined;
  handoff?: Handoff | undefined;
  done?: Done | undefined;
  findings?: Findings | undefined;
  /** The file it worked on last. */
  file?: string | undefined;
  isOnShow: boolean;
  /** Collie runs it, and Claude is at work. */
  canStop?: boolean;
}

export interface Facts extends Omit<Pane, "sections" | "elsewhere" | "points" | "left"> {
  points: [string, Point][];
  left: [string, Point][];
  /** When the chats worked today, and when they waited. */
  times: Day | undefined;
  /** `key` is that of a row. An old chat has none. */
  aboutOf: (session: string | undefined, key?: string) => About;
  overlaps: Overlap[];
  /** When the person last opened it. `name` is as in `nameOf`. */
  lookedAt: (name: string) => number | undefined;
  /** The skill that a chat ran last. `key` is that of its row. An old chat has none. */
  skillOf: (root: string, session: string | undefined, key?: string) => Skill | undefined;
  /** The paint of each project on the list. */
  paint: Record<string, number>;
  rows: Row[];
  /** Those to show of projects that aren't listed. */
  elsewhere: Row[];
  /** Those in the archive that are still running. */
  archived: Row[];
  groups: Groups;
  notes: Note[];
  /** See `Project.notesWith`. */
  keeperOf: (root: string) => string | undefined;
  /** The projects that work in a dev container, as long as it is running. */
  running: string[];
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
  const { groups, chosen, archiveAfter, systemNotifications, playsSound, keepsAwake, isKeptAwake, isMac, panes, isCalm, isRestricted, asksPlan, comparesWork, day, exam, findsLessons, hasFlock, hasLine, lessons, months, plan, reasons, reminds, shifts, writesMonth } = facts;
  const rows = sortRows([...facts.rows]);
  const roots = listedProjects(chosen, groups);
  const projects = roots.map((root) => projectFor(facts, rows, root)).sort((a, b) => a.name.localeCompare(b.name));
  const sections = [...Object.keys(groups), undefined].map((group): Section => {
    const inside = projects.filter((p) => groupOf(groups, p.root) === group);
    return { ...(group === undefined ? {} : { group }), projects: inside };
  });
  return {
    sections: sections.filter((s) => s.projects.length),
    elsewhere: sortRows([...facts.elsewhere]).map((r) => chatOf(facts, r)),
    points: pointsOf(facts.points, roots), left: pointsOf(facts.left, roots),
    archiveAfter, systemNotifications, playsSound, keepsAwake, isKeptAwake, isMac, panes, isCalm, isRestricted, asksPlan, comparesWork, hasFlock, hasLine, plan, day, reasons, reminds, lessons, exam, findsLessons, shifts, months, writesMonth,
  }; // prettier-ignore
}

/** Nobody reads further than this. */
const MOST_POINTS = 50;

function pointsOf(points: [string, Point][], roots: string[]): PointLine[] {
  return points.filter(([, p]) => roots.includes(p.root)).slice(0, MOST_POINTS).map(([id, p]) => {
    const { root, kind, settled } = p;
    return { id, root, kind, text: sayPoint(p), source: `${projectOf(root).name} · ${sourceOf(p)}`, place: placeOf(p), ...(settled?.why ? { why: settled.why } : {}) };
  });
}

function projectFor(facts: Facts, rows: Row[], root: string): Project {
  const { running, here, archived, folderOf, notifyOf } = facts;
  const { isGone, branch } = folderOf(root);
  const notesWith = facts.keeperOf(root);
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
    place: isGone ? "not found" : running.includes(root) ? "dev container" : facts.isDown(root) ? "container not running" : branch,
    here: root === here,
    chats: active,
    quiet,
    history: quiet.filter((c) => facts.now - c.at < HISTORY_MS).slice(0, MOST_HISTORY),
    archive,
    clashes: facts.overlaps.filter((o) => o.root === root).map(({ chats, files }) => ({ chats, files })),
    notes: notesOf(facts, root),
    ...(notesWith === undefined ? {} : { notesWith }),
    notify: notifyOf(root),
    mark: facts.paint[root] ?? 0,
  };
}

function notesOf({ notes }: Facts, root: string): NoteLine[] {
  const own = new Map(notes.filter((n) => n.root === root).map((n) => [idOf(n), { id: idOf(n), title: n.title }]));
  return [...own.values()].sort((a, b) => a.title.localeCompare(b.title));
}

function chatOf(facts: Facts, r: Row): Chat {
  const { agent, failed } = r.entry;
  const about = facts.aboutOf(agent.sessionId, r.key);
  const { ask, findings, handoff, done, isOnShow } = about;
  const step = stepOf(handoff);
  const reviewed = handoff?.past.findLast((p) => p.what === "reviewed");
  const waitsFor = r.bucket === "working" && handoff?.now !== "review" ? stillRuns(agent) : [];
  const isAtWork = r.bucket === "needs" || r.bucket === "working";
  // When it was already there as Collie first looked, nobody knows since when.
  const isUnknown = r.bucket !== "quiet" && r.entry.since === undefined;
  const canGoOn = (r.bucket === "finished" && !failed) || r.bucket === "quiet";
  return {
    ...onCourse(facts, r.root, agent.sessionId, handoff, canGoOn && !isOutOfReach(agent), r.key),
    ...(r.bucket === "needs" && isInterrupted(agent) ? { isInterrupted: true } : {}),
    name: nameOf(agent), title: r.title, root: r.root, project: r.project,
    state: r.bucket === "finished" && failed ? "failed" : r.bucket,
    ago: isUnknown ? "" : ago(facts.now - r.at),
    at: r.at,
    doing: doingOf(r, about),
    ...(waitsFor.length ? { waitsFor } : {}),
    ...(r.bucket === "working" && agent.helpers?.length ? { helpers: agent.helpers.map((h) => h.says) } : {}),
    past: pastOf(handoff?.past ?? [], facts.now),
    ...(r.bucket === "finished" || r.bucket === "quiet" ? { canReview: true } : {}),
    ...(isAtWork && handoff?.now !== "review" && handoff?.now !== "fix" ? { isReviewPlanned: handoff?.now === "build" } : {}),
    ...(about.canStop ? { canStop: true } : {}),
    ...(step === undefined ? {} : { step }),
    ...(r.bucket === "needs" && ask ? { ask: { kind: ask.kind, verb: ask.verb, object: ask.object, isWhole: ask.isWhole, ...(about.next ? { next: about.next } : {}) } } : {}),
    ...(done ? { done } : {}),
    ...(r.isOpened ? { opened: failed ? "failed" : "finished" } : {}),
    ...((r.bucket === "finished" || r.isOpened) && findings ? { proofs: findings.proofs, says: findings.says, missing: findings.missing.length } : {}),
    ...(reviewed && handoff!.now !== "review" ? { review: { notes: reviewed.notes ?? 0, isHandedOver: !handoff!.notes } } : {}),
    ...(isOutOfReach(agent) ? { isOutOfReach: true } : {}),
    ...(isOnShow ? { isOnShow } : {}),
    ...(r.bucket === "quiet" && isFromToday(facts, nameOf(agent), r.at) ? { isFromToday: true } : {}),
    ...barsFor(facts, agent.sessionId),
  }; // prettier-ignore
}

/** Where a chat stands on the course, its project's paint, and what sends it on if something can. */
function onCourse(facts: Facts, root: string, session: string | undefined, handoff: About["handoff"], canGoOn: boolean, key?: string): Pick<Chat, "work" | "onward" | "mark"> {
  const skill = facts.skillOf(root, session, key);
  const work = stepOfChat(skill, handoff);
  const onward = work && canGoOn ? onwardFrom(work) : undefined;
  return { ...(work ? { work } : {}), ...(onward ? { onward } : {}), ...markOf(facts, root) };
}

const markOf = ({ paint }: Facts, root: string): Pick<Chat, "mark"> => (paint[root] === undefined ? {} : { mark: paint[root] });

function barsFor({ times }: Facts, session: string | undefined): { bars?: Bar[] } {
  const bars = times ? barsOf(times, session) : [];
  return bars.length ? { bars } : {};
}

function doingOf({ bucket, entry: { agent, failed } }: Row, { handoff, file }: About): string {
  if (bucket === "needs") return waitingShort(agent) ? waitingText(agent) : "is waiting for you";
  if (bucket === "finished") return failed ? "stopped with an error" : "ready for you";
  if (bucket !== "working") return "";
  if (handoff?.now === "review") return "a fresh chat is reviewing";
  const runs = stillRuns(agent);
  if (runs.length) return runs.length === 1 ? `waits for “${runs[0]!}”` : `waits for ${runs.length} tasks`;
  const { length } = agent.helpers ?? [];
  const help = length === 1 ? `“${agent.helpers![0]!.says}” works for it` : length ? `${length} helpers work for it` : "";
  return [handoff?.now === "fix" ? "fixing after the review" : "working", help, file].filter(Boolean).join(" · ");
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
  const { isOnShow, handoff } = facts.aboutOf(session);
  // Further back than the Lines tab shows, its hat is off anyway. Collie only sends on a chat that is still there.
  const course = facts.now - at < HISTORY_MS ? onCourse(facts, root, session, handoff, false) : markOf(facts, root);
  return { ...course, name: session, title, root, project, state: "quiet", ago: ago(facts.now - at), at, doing: "", past: pastOf(handoff?.past ?? [], facts.now), ...(isOnShow ? { isOnShow } : {}), ...(isFromToday(facts, session, at) ? { isFromToday: true } : {}), ...barsFor(facts, session) };
}

/** Whether the person has opened it since midnight, or something was said in it. */
const isFromToday = ({ lookedAt, now }: Facts, name: string, at: number) => Math.max(at, lookedAt(name) ?? 0) >= midnight(now);

/** The settings are typed by hand too, so only take what they can be. */
export function readNotify(value: unknown, fallback: Notify): Notify {
  return value === "all" || value === "needsYou" || value === "off" ? value : fallback;
}

/** How often to look for what is new. With longer breaks than a minute, Collie would take what it finds for old news. */
export function readSeconds(value: unknown): number {
  return typeof value === "number" && !isNaN(value) ? Math.min(Math.max(1, value), 60) : 3;
}

export const ARCHIVE_AFTER = 14;
/** For so long, the Lines tab still shows a chat that is done, and how it went. */
export const HISTORY_MS = 3 * 24 * 60 * 60_000;
const MOST_HISTORY = 12;

export function readDays(value: unknown): number {
  return typeof value === "number" && value >= 0 ? value : ARCHIVE_AFTER;
}
