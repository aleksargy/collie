import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, test } from "node:test";
import { cockpitOf, readNotify, type Facts } from "../src/cockpit.ts";
import type { Bucket } from "../src/ledger.ts";
import type { NotebookContent } from "../src/noteList.ts";
import type { Note } from "../src/notes.ts";
import { branchOf } from "../src/projects.ts";
import type { Row } from "../src/rows.ts";
import { shareId, type Share } from "../src/notebook.ts";

const MIN = 60_000;
const row = (root: string, title: string, bucket: Bucket, minutes: number, more = {}): Row => ({
  key: title,
  bucket,
  title,
  project: path.basename(root),
  root,
  entry: { agent: { cwd: root, kind: "interactive", startedAt: 0, ...more }, since: 100 * MIN - minutes * MIN } as Row["entry"],
});
const empty: NotebookContent = { notes: [], shares: [], groups: {}, projects: [], running: [] };
const facts = (rows: Row[], notebook: Partial<NotebookContent> = {}): Facts => ({
  rows,
  notebook: { ...empty, ...notebook },
  files: new Map([["/p/shop", 7]]),
  branchOf: () => "main",
  notifyOf: (root) => (root === "/p/blog" ? "off" : "all"),
  now: 100 * MIN,
});

test("whoever waits longest comes first, and every project gets a card", () => {
  const { grouped, waiting, columns, counts } = cockpitOf(
    facts(
      [
        row("/p/shop", "new", "needs", 2, { waitingFor: "permission prompt" }),
        row("/p/api", "old", "needs", 9),
        row("/p/shop", "busy", "working", 1),
        row("/p/shop", "asleep", "quiet", 50),
        row("/p/shop", "done", "finished", 3),
      ],
      { projects: ["/p/shop", "/p/blog"], running: ["/p/api"] },
    ),
  );
  assert.equal(grouped, false);
  assert.deepEqual(waiting.map((c) => [c.title, c.text]), [["old", "waiting · 9m"], ["new", "permission · 2m"]]);
  assert.deepEqual(counts, { projects: 3, chats: 5, working: 1, finished: 1 });
  const cards = columns[0]!.cards;
  assert.deepEqual(cards.map((c) => [c.name, c.place, c.files, c.notify]), [["api", "dev container", undefined, "all"], ["blog", "main", undefined, "off"], ["shop", "main", 7, "all"]]);
  assert.deepEqual(cards[2]!.chats.map((c) => c.title), ["new", "done", "busy"]);
  assert.deepEqual(cards[2]!.quiet.map((c) => c.title), ["asleep"]);
});

test("a chat that failed says so", () => {
  const failed = row("/p/shop", "x", "finished", 0);
  failed.entry.failed = true;
  assert.deepEqual(cockpitOf(facts([failed])).columns[0]!.cards[0]!.chats[0], { key: "x", title: "x", project: "shop", state: "failed", text: "failed · now" });
});

test("a column for each group, and one for the rest", () => {
  const groups = { Work: ["/p/shop", "/p/api"], Client: ["/p/secret"] };
  const shape = (n: Partial<NotebookContent>) => cockpitOf(facts([], n)).columns.map((c) => [c.group, c.cards.map((card) => card.name)]);
  assert.deepEqual(shape({ groups, projects: ["/p/blog"] }), [["Work", ["api", "shop"]], ["Client", ["secret"]], [undefined, ["blog"]]]);
  assert.deepEqual(shape({ groups }), [["Work", ["api", "shop"]], ["Client", ["secret"]]]);
});

test("counts notes, the ones that came from elsewhere, and the ones to update", () => {
  const note = (root: string, file: string, text = "x"): Note => ({ root, dir: root, file, text, title: file, description: "" });
  const original = note("/p/shop", "a.md", "new text");
  const share = {
    id: shareId(original), root: "/p/shop", from: "shop", dir: "/p/shop", file: "a.md", text: "old text", title: "a", description: "", day: "",
    to: ["/p/api"], copies: [{ root: "/p/api", dir: "/p/api", file: "from-shop-a.md", version: "" }],
  } satisfies Share; // prettier-ignore
  const notes = [original, note("/p/shop", "b.md"), note("/p/api", "from-shop-a.md")];
  const cards = cockpitOf(facts([], { notes, shares: [share], projects: ["/p/shop", "/p/api"] })).columns[0]!.cards;
  assert.deepEqual(cards.map((c) => [c.name, c.notes, c.outOfDate, c.from]), [["api", 1, 0, ["shop"]], ["shop", 2, 1, []]]);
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
