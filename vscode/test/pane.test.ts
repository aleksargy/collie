import assert from "node:assert/strict";
import * as path from "node:path";
import { test } from "node:test";
import type { Bucket } from "../src/ledger.ts";
import type { NotebookContent } from "../src/noteList.ts";
import type { Note } from "../src/notes.ts";
import { askOf } from "../src/asks.ts";
import { paneOf, readDays, readNotify, readSeconds, type About, type Facts } from "../src/pane.ts";
import { isBlank, type Row } from "../src/rows.ts";
import { shareId, type Share } from "../src/notebook.ts";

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
const empty: NotebookContent = { notes: [], shares: [], groups: {}, running: [] };
const facts = (rows: Row[], notebook: Partial<NotebookContent> = {}, more: Partial<Facts> = {}): Facts => ({
  rows,
  archived: [],
  notebook: { ...empty, ...notebook },
  chosen: [],
  here: undefined,
  old: [],
  folderOf: () => ({ isGone: false, branch: "main" }),
  notifyOf: (root) => (root === "/p/blog" ? "off" : "all"),
  isDown: () => false,
  aboutOf: () => ({ tokens: 0, isOnShow: false }),
  overlaps: [],
  asksPlan: true,
  usage: { today: 0, week: 0, hours: [], heaviest: [], kinds: [0, 0, 0, 0], isRead: true },
  now: 100 * MIN,
  archiveAfter: 14,
  elsewhere: [],
  systemNotifications: true,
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
  const f = facts(rows, { running: ["/p/api"] }, { chosen: ["/p/shop", "/p/blog", "/p/api"], here: "/p/shop" });
  const projects = projectsOf(f);
  assert.deepEqual(projects.map((p) => [p.name, p.place, p.here, p.notify]), [["api", "dev container", false, "all"], ["blog", "main", false, "off"], ["shop", "main", true, "all"]]);
  assert.deepEqual(projects[2]!.chats.map((c) => [c.title, c.doing, c.ago]), [["new", "asks for permission", "2m"], ["done", "ready for you", "3m"], ["busy", "working", "1m"]]);
  assert.deepEqual(projects[2]!.quiet.map((c) => c.title), ["asleep"]);
});

test("lists only what someone chose, or put into a group", () => {
  const rows = [row("/p/api", "busy", "working", 1), row("/p/shop", "asleep", "quiet", 50)];
  const notes: Note[] = [{ root: "/p/noted", dir: "x", file: "a.md", text: "x", title: "a", description: "" }];
  const f = facts(rows, { notes, groups: { Work: ["/p/grouped"] } }, { chosen: ["/p/shop", "/p/grouped"] });
  assert.deepEqual(projectsOf(f).map((p) => p.name), ["grouped", "shop"]);
});

test("chats of projects that aren't listed say where they are", () => {
  const elsewhere = [row("/p/api", "old", "working", 9), row("/p/blog", "new", "finished", 2)];
  const pane = paneOf(facts([], {}, { chosen: ["/p/shop"], elsewhere }));
  assert.deepEqual(pane.elsewhere.map((c) => [c.project, c.title, c.state, c.ago]), [["blog", "new", "finished", "2m"], ["api", "old", "working", "9m"]]);
  assert.deepEqual(pane.sections.flatMap((s) => s.projects.flatMap((p) => p.chats)), []);
});

test("a project whose folder is gone says so, also when its container runs", () => {
  const folderOf = (root: string) => ({ isGone: root === "/p/disk", branch: "main" });
  const f = facts([], { running: ["/p/disk"] }, { chosen: ["/p/shop", "/p/disk"], folderOf });
  assert.deepEqual(projectsOf(f).map((p) => [p.name, p.place]), [["disk", "not found"], ["shop", "main"]]);
});

test("a chat that failed says so", () => {
  const failed = row("/p/shop", "x", "finished", 0, { sessionId: "s1" });
  failed.entry.failed = true;
  assert.deepEqual(projectsOf(facts([failed], {}, { chosen: ["/p/shop"] }))[0]!.chats[0], { name: "s1", title: "x", root: "/p/shop", project: "shop", state: "failed", ago: "now", doing: "stopped with an error", tokens: 0, past: [], canReview: true });
});

test("a heading for each group, and one for the rest", () => {
  const groups = { Work: ["/p/shop", "/p/api"], Client: ["/p/secret"] };
  const shape = (chosen: string[]) => paneOf(facts([], { groups }, { chosen })).sections.map((s) => [s.group, s.projects.map((p) => p.name)]);
  assert.deepEqual(shape(["/p/blog"]), [["Work", ["api", "shop"]], ["Client", ["secret"]], [undefined, ["blog"]]]);
  assert.deepEqual(shape([]), [["Work", ["api", "shop"]], ["Client", ["secret"]]]);
});

test("a note says who has it, who can get it, and whether it changed", () => {
  const note = (root: string, file: string, text = "x"): Note => ({ root, dir: root, file, text, title: file, description: "" });
  const original = note("/p/shop", "a.md", "new text");
  const share = {
    id: shareId(original), root: "/p/shop", from: "shop", dir: "/p/shop", file: "a.md", text: "old text", title: "a", description: "", day: "",
    to: ["/p/api"], copies: [{ root: "/p/api", dir: "/p/api", file: "from-shop-a.md", version: "" }],
  } satisfies Share; // prettier-ignore
  const notes = [original, note("/p/shop", "b.md"), note("/p/api", "from-shop-a.md")];
  const groups = { Work: ["/p/shop", "/p/api", "/p/docs"], Client: ["/p/secret"] };
  const [api, , shop] = projectsOf(facts([], { notes, shares: [share], groups }, { chosen: ["/p/blog"] }));
  assert.deepEqual(api!.notes.map((n) => [n.title, n.from, n.outOfDate, n.to]), [["a", "shop", false, []]]);
  const to = (n: { to: { name: string; on: boolean }[] }) => n.to.map((t) => `${t.name}${t.on ? " ✓" : ""}`);
  assert.deepEqual(shop!.notes.map((n) => [n.title, n.outOfDate, to(n)]), [["a.md", true, ["api ✓", "docs"]], ["b.md", false, ["api", "docs"]]]);
  assert.equal(shop!.notes[0]!.id, share.id);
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
    {},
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

test("a chat says what it asks, what it changed, how far it is and what it took", () => {
  const rows = [row("/p/shop", "asks", "needs", 1, { sessionId: "a" }), row("/p/shop", "reviewed", "finished", 2, { sessionId: "b" }), row("/p/shop", "in review", "working", 3, { sessionId: "c" })];
  const at = 100 * MIN;
  const abouts: Record<string, Partial<About>> = {
    a: { ask: askOf("a", "Bash", { command: "npm test" }), tokens: 5 },
    b: { done: { added: 3, removed: 1, files: 2 }, isOnShow: true, tokens: 7, handoff: { root: "/p/shop", now: "done", since: 0, wantsReview: true, past: [{ what: "built", at: at - 9 * MIN, done: { added: 2, removed: 0, files: 1 } }, { what: "reviewed", at: at - 5 * MIN, notes: 1 }, { what: "fixed", at: at - 2 * MIN, notes: 1 }] } },
    c: { file: "src/a.ts", handoff: { root: "/p/shop", now: "review", since: 0, wantsReview: true, past: [{ what: "built", at }] } },
  };
  const aboutOf = (session: string | undefined): About => ({ tokens: 0, isOnShow: false, ...abouts[session!] });
  const overlaps = [{ root: "/p/shop", chats: ["a", "c"], files: ["src/a.ts"] }];
  const [shop] = projectsOf(facts(rows, {}, { chosen: ["/p/shop"], aboutOf, overlaps }));
  const [asks, reviewed, inReview] = shop!.chats;
  assert.deepEqual(asks!.ask, { kind: "permission", verb: "Run", object: "npm test", isWhole: true });
  assert.deepEqual([reviewed!.step, reviewed!.done?.added, reviewed!.review, reviewed!.isOnShow], [4, 3, { notes: 1, isHandedOver: true }, true]);
  assert.deepEqual(reviewed!.past.map((p) => [p.text, p.ago, p.isAside, p.done?.added]), [["went through the note", "2m", false, undefined], ["a fresh chat reviewed it: 1 note", "5m", true, undefined], ["built", "9m", false, 2]]);
  assert.deepEqual([inReview!.step, inReview!.doing, inReview!.review], [2, "a fresh chat is reviewing", undefined]);
  assert.deepEqual([shop!.tokens, shop!.clashes], [12, [{ chats: ["a", "c"], files: ["src/a.ts"] }]]);
});

test("a number of seconds that makes no sense counts as the usual one, and never as no pause at all", () => {
  assert.deepEqual([10, 1, 0.1, 0, -5, 1e10, "5s", NaN, null, undefined].map(readSeconds), [10, 1, 1, 1, 1, 60, 3, 3, 3, 3]);
});

test("a number of days that makes no sense counts as the usual one", () => {
  assert.deepEqual([readDays(30), readDays(0), readDays(-1), readDays("7")], [30, 0, 14, 14]);
});
