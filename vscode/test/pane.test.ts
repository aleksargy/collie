import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, test } from "node:test";
import type { Bucket } from "../src/ledger.ts";
import type { NotebookContent } from "../src/noteList.ts";
import type { Note } from "../src/notes.ts";
import { paneOf, readDays, readNotify, type Facts } from "../src/pane.ts";
import { branchOf } from "../src/projects.ts";
import { isBlank, type Row } from "../src/rows.ts";
import { shareId, type Share } from "../src/notebook.ts";

const MIN = 60_000;
const row = (root: string, title: string, bucket: Bucket, minutes: number, more = {}): Row => ({
  key: title,
  bucket,
  title,
  project: path.basename(root),
  root,
  entry: { agent: { cwd: root, kind: "interactive", startedAt: 0, ...more }, bucket, since: 100 * MIN - minutes * MIN } as Row["entry"],
});
const empty: NotebookContent = { notes: [], shares: [], groups: {}, projects: [], running: [] };
const facts = (rows: Row[], notebook: Partial<NotebookContent> = {}, more: Partial<Facts> = {}): Facts => ({
  rows,
  archived: [],
  notebook: { ...empty, ...notebook },
  chosen: [],
  here: undefined,
  old: [],
  branchOf: () => "main",
  notifyOf: (root) => (root === "/p/blog" ? "off" : "all"),
  now: 100 * MIN,
  archiveAfter: 14,
  elsewhere: 0,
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
  assert.deepEqual(paneOf(f).waiting.map((c) => [c.title, c.text]), [["old", "waiting · 9m"], ["new", "permission · 2m"]]);
  const projects = projectsOf(f);
  assert.deepEqual(projects.map((p) => [p.name, p.place, p.here, p.notify]), [["api", "dev container", false, "all"], ["blog", "main", false, "off"], ["shop", "main", true, "all"]]);
  assert.deepEqual(projects[2]!.chats.map((c) => c.title), ["new", "done", "busy"]);
  assert.deepEqual(projects[2]!.quiet.map((c) => c.title), ["asleep"]);
});

test("lists only what someone chose, or put into a group", () => {
  const rows = [row("/p/api", "busy", "working", 1), row("/p/shop", "asleep", "quiet", 50)];
  const notes: Note[] = [{ root: "/p/noted", dir: "x", file: "a.md", text: "x", title: "a", description: "" }];
  const f = facts(rows, { notes, groups: { Work: ["/p/grouped"] } }, { chosen: ["/p/shop", "/p/grouped"] });
  assert.deepEqual(projectsOf(f).map((p) => p.name), ["grouped", "shop"]);
});

test("a chat that failed says so", () => {
  const failed = row("/p/shop", "x", "finished", 0, { sessionId: "s1" });
  failed.entry.failed = true;
  assert.deepEqual(projectsOf(facts([failed], {}, { chosen: ["/p/shop"] }))[0]!.chats[0], { key: "x", name: "s1", title: "x", project: "shop", state: "failed", text: "failed · now" });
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

test("reads the branch without running git", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "collie-branch-"));
  after(() => fs.rmSync(tmp, { recursive: true }));
  assert.equal(branchOf(tmp), "");
  fs.mkdirSync(path.join(tmp, "real"));
  fs.writeFileSync(path.join(tmp, "real", "HEAD"), "ref: refs/heads/feature/x\n");
  fs.writeFileSync(path.join(tmp, ".git"), "gitdir: real\n");
  assert.equal(branchOf(tmp), "feature/x");
  fs.writeFileSync(path.join(tmp, "real", "HEAD"), "0123456789abcdef\n");
  assert.equal(branchOf(tmp), "0123456");
});

test("a chat that nobody has written in is left out", () => {
  assert.equal(isBlank(row("/p/shop", "shop-4f", "quiet", 1)), true);
  assert.equal(isBlank(row("/p/shop", "Fix the cart", "quiet", 1)), false);
  assert.equal(isBlank(row("/p/shop", "shop-4f", "working", 1)), false);
});

test("a chat in a container that nobody has written in is blank too", () => {
  const container = { id: "c1", user: "dev", folder: "/p/shop", mount: "/workspace" };
  assert.equal(isBlank(row("/p/shop", "workspace-6b", "quiet", 1, { name: "workspace-6b", container })), true);
  assert.equal(isBlank(row("/p/shop", "shop-6b", "quiet", 1, { name: "shop-6b", container })), false);
});

test("the project on show has its old chats", () => {
  const old = [{ session: "s1", title: "Login fix", at: 40 * MIN, isArchived: false }, { session: "s2", title: "Old idea", at: 0, isArchived: true }];
  const f = facts([], {}, { chosen: ["/p/shop", "/p/api"], here: "/p/shop", old });
  assert.deepEqual(projectsOf(f).map((p) => [p.name, p.old]), [["api", []], ["shop", [{ session: "s1", title: "Login fix", text: "1h" }]]]);
});

test("a project has its archive, with chats that still run and, for the one on show, those that don't", () => {
  const old = [{ session: "s2", title: "Old idea", at: 40 * MIN, isArchived: true }];
  const archived = [row("/p/api", "asleep", "quiet", 50), row("/p/shop", "done", "finished", 3)];
  const f = facts([], {}, { chosen: ["/p/shop", "/p/api"], here: "/p/shop", old, archived });
  const shape = projectsOf(f).map((p) => [p.name, p.chats.length + p.quiet.length + p.old.length, p.archive.chats.map((c) => c.title), p.archive.old.map((o) => o.title)]);
  assert.deepEqual(shape, [["api", 0, ["asleep"], []], ["shop", 0, ["done"], ["Old idea"]]]);
});

test("a number of days that makes no sense counts as the usual one", () => {
  assert.deepEqual([readDays(30), readDays(0), readDays(-1), readDays("7")], [30, 0, 14, 14]);
});
