import assert from "node:assert/strict";
import * as path from "node:path";
import { test } from "node:test";
import type { Bucket } from "../src/ledger.ts";
import type { Note } from "../src/notes.ts";
import { askOf } from "../src/asks.ts";
import { stateIn, turnsOf } from "../src/inbox.ts";
import { paneOf, readDays, readNotify, readSeconds, type About, type Facts } from "../src/pane.ts";
import { isBlank, type Row } from "../src/rows.ts";

const MIN = 60_000;
const row = (root: string, title: string, bucket: Bucket, minutes: number, more = {}): Row => ({
  key: title,
  bucket,
  title,
  project: path.basename(root),
  root,
  at: 100 * MIN - minutes * MIN,
  entry: { agent: { cwd: root, kind: "interactive", startedAt: 0, ...more }, bucket, since: 100 * MIN - minutes * MIN } as Row["entry"],
});
const facts = (rows: Row[], more: Partial<Facts> = {}): Facts => ({
  rows,
  archived: [],
  groups: {},
  notes: [],
  keeperOf: () => undefined,
  running: [],
  chosen: [],
  here: undefined,
  old: [],
  folderOf: () => ({ isGone: false, branch: "main" }),
  notifyOf: (root) => (root === "/p/blog" ? "off" : "all"),
  isDown: () => false,
  aboutOf: () => ({ isOnShow: false }),
  lookedAt: () => undefined,
  skillOf: () => undefined,
  paint: {},
  hasFlock: true,
  overlaps: [],
  asksPlan: true,
  points: [],
  left: [],
  comparesWork: true,
  times: undefined,
  reasons: [],
  reminds: false,
  months: { choices: [], last: "2026-11" }, writesMonth: false,
  lessons: { lead: "", about: "", isReading: false, said: [], held: [], refused: [] },
  exam: { text: "", isThere: false },
  findsLessons: true,
  shifts: [],
  hasLine: false,
  now: 100 * MIN,
  archiveAfter: 14,
  elsewhere: [],
  systemNotifications: true,
  playsSound: true,
  keepsAwake: true,
  isKeptAwake: false,
  isMac: true,
  panes: "inPlace",
  isCalm: true,
  isRestricted: false,
  ...more,
});
const projectsOf = (f: Facts) => paneOf(f).sections.flatMap((s) => s.projects);

test("whoever waits longest comes first, and chats are under their project", () => {
  const rows = [
    row("/p/shop", "new", "needs", 2, { waitingFor: "permission prompt" }),
    row("/p/api", "old", "needs", 9),
    row("/p/shop", "busy", "working", 1),
    row("/p/shop", "asleep", "quiet", 50),
    row("/p/shop", "done", "finished", 3),
  ];
  const f = facts(rows, { running: ["/p/api"], chosen: ["/p/shop", "/p/blog", "/p/api"], here: "/p/shop" });
  const projects = projectsOf(f);
  assert.deepEqual(projects.map((p) => [p.name, p.place, p.here, p.notify]), [["api", "dev container", false, "all"], ["blog", "main", false, "off"], ["shop", "main", true, "all"]]);
  assert.deepEqual(projects[2]!.chats.map((c) => [c.title, c.doing, c.ago]), [["new", "asks for permission", "2m"], ["done", "ready for you", "3m"], ["busy", "working", "1m"]]);
  assert.deepEqual(projects[2]!.quiet.map((c) => c.title), ["asleep"]);
});

test("tells the quiet chats of today from older ones", () => {
  const now = new Date(2026, 11, 27, 0, 30).getTime();
  const at = (min: number) => ({ at: now - min * MIN });
  const resting = (id: string, min: number): Row => ({ ...row("/p/shop", id, "quiet", 0, { sessionId: id }), ...at(min) });
  const rows = [resting("said-today", 10), resting("yesterday", 40), resting("opened-today", 3000), { ...row("/p/shop", "busy", "working", 0), ...at(1) }];
  const old = ["old", "old-opened-today"].map((session) => ({ root: "/p/shop", session, title: session, isArchived: false, ...at(5000) }));
  const lookedAt = (name: string) => (name.includes("opened-today") ? now - 5 * MIN : now - 45 * MIN);
  const { chats, quiet } = projectsOf(facts(rows, { chosen: ["/p/shop"], old, now, lookedAt }))[0]!;
  assert.deepEqual(quiet.filter((c) => c.isFromToday).map((c) => c.title), ["said-today", "opened-today", "old-opened-today"]);
  assert.equal(chats[0]!.isFromToday, undefined, "it is white anyway");
});

test("in the Inbox, whoever waits longest comes first, whatever project it is in", () => {
  const rows = [row("/p/api", "short", "needs", 2), row("/p/shop", "long", "needs", 30), row("/p/api", "before", "finished", 8), row("/p/shop", "just now", "finished", 1), row("/p/api", "asleep", "quiet", 50)];
  const { waiting, ready, working } = turnsOf(paneOf(facts(rows, { chosen: ["/p/api", "/p/shop"] })));
  assert.deepEqual([waiting, ready, working].map((all) => all.map((c) => c.title)), [["long", "short"], ["just now", "before"], []], "a quiet one is nobody's turn");
});

test("a finished chat that someone has opened stays in its place in the Inbox, with all that is known about it", () => {
  const opened = { ...row("/p/shop", "opened", "quiet", 5, { sessionId: "s1" }), isOpened: true };
  const failed = { ...row("/p/api", "failed", "quiet", 9), isOpened: true };
  failed.entry.failed = true;
  const rows = [row("/p/api", "before", "finished", 8), opened, failed, row("/p/shop", "just now", "finished", 1)];
  const findings = { proofs: [], says: "Done.", missing: ["a test"] };
  const pane = paneOf(facts(rows, { chosen: ["/p/api", "/p/shop"], aboutOf: (session) => ({ isOnShow: false, ...(session ? { findings } : {}) }) }));
  const { ready } = turnsOf(pane);
  assert.deepEqual(ready.map((c) => [c.title, stateIn(c), c.state, c.missing]), [["just now", "finished", "finished", undefined], ["opened", "finished", "quiet", 1], ["before", "finished", "finished", undefined], ["failed", "failed", "quiet", undefined]]);
  assert.deepEqual(pane.sections[0]!.projects.map((p) => p.quiet.map((c) => c.title)), [["failed"], ["opened"]]);
});

test("lists only what someone chose, or put into a group", () => {
  const rows = [row("/p/api", "busy", "working", 1), row("/p/shop", "asleep", "quiet", 50)];
  const notes: Note[] = [{ root: "/p/noted", folder: "x", file: "a.md", text: "x", title: "a" }];
  const f = facts(rows, { notes, groups: { Work: ["/p/grouped"] }, chosen: ["/p/shop", "/p/grouped"] });
  assert.deepEqual(projectsOf(f).map((p) => p.name), ["grouped", "shop"]);
});

test("chats of projects that aren't listed say where they are", () => {
  const elsewhere = [row("/p/api", "old", "working", 9), row("/p/blog", "new", "finished", 2)];
  const pane = paneOf(facts([], { chosen: ["/p/shop"], elsewhere }));
  assert.deepEqual(pane.elsewhere.map((c) => [c.project, c.title, c.state, c.ago]), [["blog", "new", "finished", "2m"], ["api", "old", "working", "9m"]]);
  assert.deepEqual(pane.sections.flatMap((s) => s.projects.flatMap((p) => p.chats)), []);
});

test("a project whose folder is gone says so, also when its container runs", () => {
  const folderOf = (root: string) => ({ isGone: root === "/p/disk", branch: "main" });
  const f = facts([], { running: ["/p/disk"], chosen: ["/p/shop", "/p/disk"], folderOf });
  assert.deepEqual(projectsOf(f).map((p) => [p.name, p.place]), [["disk", "not found"], ["shop", "main"]]);
});

test("a chat that failed says so", () => {
  const failed = row("/p/shop", "x", "finished", 0, { sessionId: "s1" });
  failed.entry.failed = true;
  assert.deepEqual(projectsOf(facts([failed], { chosen: ["/p/shop"] }))[0]!.chats[0], { name: "s1", title: "x", root: "/p/shop", project: "shop", state: "failed", ago: "now", at: failed.at, doing: "stopped with an error", past: [], canReview: true });
});

test("says which chats another program has, so that nothing offers to write to them", () => {
  const has = (more: object) => projectsOf(facts([row("/p/shop", "x", "finished", 0, more)], { chosen: ["/p/shop"] }))[0]!.chats[0]!.isOutOfReach ?? false;
  for (const entrypoint of ["claude-desktop", "cli", "sdk-ts"]) assert.equal(has({ pid: 1, entrypoint }), true, entrypoint);
  assert.equal(has({ pid: 1, kind: "background" }), true);
  assert.equal(has({ pid: 1, entrypoint: "claude-vscode" }), false);
  assert.equal(has({ pid: 1, entrypoint: "collie" }), false);
  assert.equal(has({ pid: 1 }), false, "it may be in the chat on the right");
  assert.equal(has({ entrypoint: "claude-desktop" }), false, "it isn't running any more, so Collie can go on with it");
});

test("a heading for each group, and one for the rest", () => {
  const groups = { Work: ["/p/shop", "/p/api"], Client: ["/p/secret"] };
  const shape = (chosen: string[]) => paneOf(facts([], { groups, chosen })).sections.map((s) => [s.group, s.projects.map((p) => p.name)]);
  assert.deepEqual(shape(["/p/blog"]), [["Work", ["api", "shop"]], ["Client", ["secret"]], [undefined, ["blog"]]]);
  assert.deepEqual(shape([]), [["Work", ["api", "shop"]], ["Client", ["secret"]]]);
});

test("the notes of a project, by their titles", () => {
  const note = (root: string, title: string, more: Partial<Note> = {}): Note => ({ root, folder: `${root}/memory`, file: `${title}.md`, text: "x", title, ...more });
  const container = (id: string) => ({ container: { id, user: "dev", folder: "/p/shop", mount: "/workspace" } });
  const notes = [note("/p/shop", "b"), note("/p/shop", "a"), note("/p/shop", "b", container("one")), note("/p/shop", "b", container("two")), note("/p/api", "c")];
  const keeperOf = (root: string) => (root === "/p/kid" ? "shop" : undefined);
  const [api, kid, shop] = projectsOf(facts([], { notes, keeperOf, chosen: ["/p/shop", "/p/api", "/p/kid"] }));
  assert.deepEqual(shop!.notes.map((n) => n.title), ["a", "b", "b"], "two containers with the same note count as one");
  assert.equal(new Set(shop!.notes.map((n) => n.id)).size, 3);
  assert.deepEqual([api, kid, shop].map((p) => [p!.notes.length, p!.notesWith]), [[1, undefined], [0, "shop"], [3, undefined]]);
});

test("only takes notification settings it knows", () => {
  assert.equal(readNotify("off", "all"), "off");
  assert.equal(readNotify("sometimes", "needsYou"), "needsYou");
  assert.equal(readNotify(undefined, "all"), "all");
});

test("a chat that nobody has written in is left out", () => {
  assert.equal(isBlank(row("/p/shop", "shop-4f", "quiet", 1)), true);
  assert.equal(isBlank(row("/p/shop", "Fix the cart", "quiet", 1)), false);
  assert.equal(isBlank(row("/p/shop", "shop-4f", "working", 1)), false);
  assert.equal(isBlank({ ...row("/p/shop", "Fix the cart", "quiet", 1), isEmpty: true }), true, "after /clear");
});

test("a chat in a container that nobody has written in is blank too", () => {
  const container = { id: "c1", user: "dev", folder: "/p/shop", mount: "/workspace" };
  assert.equal(isBlank(row("/p/shop", "workspace-6b", "quiet", 1, { name: "workspace-6b", container })), true);
  assert.equal(isBlank(row("/p/shop", "shop-6b", "quiet", 1, { name: "shop-6b", container })), false);
});

test("a project lists its quiet chats by when something was last said, running or not, and then its archive", () => {
  const old = (root: string, title: string, minutes: number, isArchived = false) => ({ root, session: `id of ${title}`, title, at: 100 * MIN - minutes * MIN, isArchived });
  const f = facts(
    [row("/p/shop", "opened", "quiet", 50), row("/p/shop", "busy", "working", 1)],
    {
      chosen: ["/p/shop", "/p/api"],
      here: "/p/api",
      old: [old("/p/shop", "newer", 20), old("/p/shop", "older", 90), old("/p/shop", "put away", 95, true), old("/p/api", "other", 70)],
      archived: [row("/p/shop", "put away but open", "quiet", 97)],
    },
  );
  const shape = projectsOf(f).map((p) => [p.name, ...[p.chats, p.quiet, p.archive].map((chats) => chats.map((c) => `${c.title} · ${c.ago}`))]);
  assert.deepEqual(shape, [
    ["api", [], ["other · 1h"], []],
    ["shop", ["busy · 1m"], ["newer · 20m", "opened · 50m", "older · 1h"], ["put away · 1h", "put away but open · 1h"]],
  ]);
  const { name, root } = projectsOf(f)[1]!.quiet[0]!;
  assert.deepEqual([name, root], ["id of newer", "/p/shop"]);
});

test("a chat says what it asks, what it changed and how far it is", () => {
  const rows = [row("/p/shop", "asks", "needs", 1, { sessionId: "a" }), row("/p/shop", "reviewed", "finished", 2, { sessionId: "b" }), row("/p/shop", "in review", "working", 3, { sessionId: "c" })];
  const at = 100 * MIN;
  const abouts: Record<string, Partial<About>> = {
    a: { ask: askOf("a", "Bash", { command: "npm test" }) },
    b: { done: { added: 3, removed: 1, files: 2 }, isOnShow: true, handoff: { root: "/p/shop", now: "done", since: 0, wantsReview: true, past: [{ what: "built", at: at - 9 * MIN, done: { added: 2, removed: 0, files: 1 } }, { what: "reviewed", at: at - 5 * MIN, notes: 1 }, { what: "fixed", at: at - 2 * MIN, notes: 1 }] } },
    c: { file: "src/a.ts", handoff: { root: "/p/shop", now: "review", since: 0, wantsReview: true, past: [{ what: "built", at }] } },
  };
  const aboutOf = (session: string | undefined): About => ({ isOnShow: false, ...abouts[session!] });
  const overlaps = [{ root: "/p/shop", chats: ["a", "c"], files: ["src/a.ts"] }];
  const [shop] = projectsOf(facts(rows, { chosen: ["/p/shop"], aboutOf, overlaps }));
  const [asks, reviewed, inReview] = shop!.chats;
  assert.deepEqual(asks!.ask, { kind: "permission", verb: "Run", object: "npm test", isWhole: true });
  assert.deepEqual([reviewed!.step, reviewed!.done?.added, reviewed!.review, reviewed!.isOnShow], [4, 3, { notes: 1, isHandedOver: true }, true]);
  assert.deepEqual(reviewed!.past.map((p) => [p.text, p.ago, p.isAside, p.done?.added]), [["went through the note", "2m", false, undefined], ["a fresh chat reviewed it: 1 note", "5m", true, undefined], ["built", "9m", false, 2]]);
  assert.deepEqual([inReview!.step, inReview!.doing, inReview!.review], [2, "a fresh chat is reviewing", undefined]);
  assert.deepEqual([asks, reviewed, inReview].map((c) => [c!.canReview, c!.isReviewPlanned]), [[undefined, false], [true, undefined], [undefined, undefined]]);
  assert.deepEqual(shop!.clashes, [{ chats: ["a", "c"], files: ["src/a.ts"] }]);
});

test("a number of seconds that makes no sense counts as the usual one, and never as no pause at all", () => {
  assert.deepEqual([10, 1, 0.1, 0, -5, 1e10, "5s", NaN, null, undefined].map(readSeconds), [10, 1, 1, 1, 1, 60, 3, 3, 3, 3]);
});

test("a number of days that makes no sense counts as the usual one", () => {
  assert.deepEqual([readDays(30), readDays(0), readDays(-1), readDays("7")], [30, 0, 14, 14]);
});

test("the Lines tab keeps the quiet chats of the last days, the newest first", () => {
  const day = 24 * 60 * 60_000;
  const f = facts([], { chosen: ["/p/shop"] });
  const old = (title: string, ago: number) => ({ root: "/p/shop", session: title, title, at: f.now - ago, isArchived: false });
  const project = projectsOf({ ...f, old: [old("yesterday", day), old("last week", 7 * day), old("an hour ago", 60 * 60_000)] })[0]!;
  assert.deepEqual(project.history.map((c) => c.title), ["an hour ago", "yesterday"]);
  assert.deepEqual(project.quiet.map((c) => c.title), ["an hour ago", "yesterday", "last week"], "the Projects tab still has them all");
});

test("a chat that waits for something in the background says what it is", () => {
  const waits = (...says: string[]) => row("/p/shop", "x", "working", 1, { status: "idle", tasks: says.map((s, i) => ({ id: `b${i}`, says: s, at: 0 })) });
  const chatOf = (r: Row, about: Partial<About> = {}) => projectsOf(facts([r], { chosen: ["/p/shop"], aboutOf: () => ({ isOnShow: false, ...about }) }))[0]!.chats[0]!;
  const one = chatOf(waits("Run the evals"), { file: "a.ts" });
  assert.deepEqual([one.state, one.doing, one.waitsFor], ["working", "waits for “Run the evals”", ["Run the evals"]]);
  assert.equal(chatOf(waits("Run the evals", "Build it")).doing, "waits for 2 tasks");
  const over = (...says: string[]) => row("/p/shop", "x", "working", 1, { status: "idle", tasks: [{ id: "a", says: "Look into it", at: 0, isOver: true }, ...says.map((s) => ({ id: s, says: s, at: 0 }))] });
  assert.deepEqual(chatOf(over("Run the evals")).waitsFor, ["Run the evals"]);
  assert.deepEqual([chatOf(over()).waitsFor, chatOf(over()).doing], [undefined, "working"], "Claude is about to hear that it has ended");
  const asks = { ...waits("Run the evals"), bucket: "needs" as const };
  assert.equal(chatOf(asks).waitsFor, undefined);
});

test("a chat at work says who helps it", () => {
  const helped = (...says: string[]) => row("/p/shop", "x", "working", 1, { status: "busy", helpers: says.map((s, i) => ({ id: `a${i}`, says: s, at: 0 })) });
  const chatOf = (r: Row, about: Partial<About> = {}) => projectsOf(facts([r], { chosen: ["/p/shop"], aboutOf: () => ({ isOnShow: false, ...about }) }))[0]!.chats[0]!;
  const one = chatOf(helped("Look at the tests"), { file: "a.ts" });
  assert.deepEqual([one.state, one.doing, one.helpers, one.waitsFor], ["working", "working · “Look at the tests” works for it · a.ts", ["Look at the tests"], undefined]);
  assert.equal(chatOf(helped("Look at the tests", "Look at the docs")).doing, "working · 2 helpers work for it");
  assert.equal(chatOf({ ...helped("Look at the tests"), bucket: "needs" as const }).helpers, undefined, "its question comes first");
});

test("a chat stands on the course by its last skill, has its project's paint, and can go on once it is done", () => {
  const rows = [
    row("/p/shop", "plan", "finished", 2, { sessionId: "s1" }),
    row("/p/shop", "builds", "working", 1, { sessionId: "s2" }),
    row("/p/shop", "plain", "finished", 3, { sessionId: "s3" }),
    row("/p/shop", "shipped", "finished", 4, { sessionId: "s4" }),
    row("/p/shop", "elsewhere", "finished", 5, { sessionId: "s5", pid: 1, entrypoint: "cli" }),
    row("/p/shop", "asleep", "quiet", 50, { sessionId: "s6" }),
  ];
  const skills: Record<string, string> = { s1: "spec", s2: "anthropic-skills:build", s4: "pr", s5: "build", s6: "review-change" };
  const skillOf: Facts["skillOf"] = (_root, session) => (session && skills[session] ? { name: skills[session], at: 1 } : undefined);
  const [shop] = projectsOf(facts(rows, { chosen: ["/p/shop"], skillOf, paint: { "/p/shop": 5 } }));
  assert.equal(shop!.mark, 5);
  const told = (c: { title: string; work?: string; onward?: { label: string }; mark?: number }) => [c.title, c.work, c.onward?.label, c.mark];
  assert.deepEqual(shop!.chats.map(told), [
    ["plan", "spec", "Build it", 5],
    ["plain", undefined, undefined, 5],
    ["shipped", "pr", undefined, 5],
    ["elsewhere", "build", undefined, 5],
    ["builds", "build", undefined, 5],
  ]);
  assert.deepEqual(shop!.quiet.map(told), [["asleep", "review", "Draft the PR", 5]], "a quiet one can go on too");
  const [api] = projectsOf(facts([row("/p/api", "x", "working", 1)], { chosen: ["/p/api"] }));
  assert.equal(api!.mark, 0, "a project that has no paint yet");
  assert.equal(api!.chats[0]!.mark, undefined);
});

test("a chat that was cut off says so, and whether the flock is shown comes with the pane", () => {
  const chatOf = (more: object) => projectsOf(facts([row("/p/shop", "x", "needs", 1, more)], { chosen: ["/p/shop"] }))[0]!.chats[0]!;
  assert.equal(chatOf({ waitingFor: "interrupted" }).isInterrupted, true);
  assert.equal(chatOf({ waitingFor: "permission prompt" }).isInterrupted, undefined);
  assert.equal(paneOf(facts([])).hasFlock, true);
  assert.equal(paneOf(facts([], { hasFlock: false })).hasFlock, false);
});
