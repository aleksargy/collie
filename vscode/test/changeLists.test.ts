import assert from "node:assert/strict";
import { test } from "node:test";
import { ChangeLists, isCollies, type ListTab } from "../src/changeLists.ts";
import type { Change } from "../src/changes.ts";

const author = (key: string, title: string) => ({ key, title, agent: { cwd: "/p", kind: "interactive" as const, startedAt: 0 } });
const listed = (key: string, name: string, kind: Change["kind"], before = "") => ({
  change: { file: `/p/${name}`, inner: `/p/${name}`, kind, before, at: "", last: "" },
  before: `collie-before:/p/${name}?${key}`,
  now: `file:///p/${name}`,
});

const lists = new ChangeLists();
const menu = lists.add(author("s1", "Fix the menu"), [listed("s1", "a.txt", "edited", "was a"), listed("s1", "new.txt", "new"), listed("s1", "gone.txt", "deleted", "was gone")]);
const cart = lists.add(author("s2", "Fix the cart"), [listed("s2", "a.txt", "edited", "later a")]);
const page = lists.add(author("s3", "Make a page"), [listed("s3", "page.txt", "new")]);
// What VS Code said about such tabs: only files with two sides are there, and the label goes on.
const menuTab = { label: `${menu} (3 files)`, left: ["collie-before:/p/a.txt?s1"] };
const cartTab = { label: `${cart} (1 file)`, left: ["collie-before:/p/a.txt?s2"] };
const pageTab = { label: `${page} (1 file)`, left: [] };
const place = (address: string, ...tabs: ListTab[]) => {
  const found = lists.find(address, tabs);
  return found && [found.author.key, found.change.file, found.side];
};

test("knows which chat and which file an address in a list belongs to", () => {
  assert.deepEqual(place("collie-before:/p/a.txt?s1", cartTab, menuTab), ["s1", "/p/a.txt", "before"]);
  assert.deepEqual(place("collie-before:/p/gone.txt?s1", menuTab), ["s1", "/p/gone.txt", "before"]);
  assert.deepEqual(place("file:///p/new.txt", cartTab, menuTab), ["s1", "/p/new.txt", "now"]);
  assert.deepEqual(place("file:///p/page.txt", menuTab, pageTab), ["s3", "/p/page.txt", "now"]);
});

test("a file that two chats changed belongs to the list in front", () => {
  assert.deepEqual(place("file:///p/a.txt", menuTab, cartTab), ["s1", "/p/a.txt", "now"]);
  assert.deepEqual(place("file:///p/a.txt", cartTab, menuTab), ["s2", "/p/a.txt", "now"]);
});

test("an address in no open list belongs to nobody", () => {
  assert.equal(place("file:///p/a.txt"), undefined);
  assert.equal(place("file:///p/a.txt", pageTab), undefined);
  assert.equal(place("file:///p/other.txt", menuTab), undefined);
  assert.equal(place("file:///p/page.txt", { label: "Git: Changes (1 file)", left: [] }), undefined);
});

test("finds the tab of a chat's list, and tells it from VS Code's own", () => {
  assert.deepEqual([menuTab, cartTab, pageTab].map((t) => lists.authorIn(t)), ["s1", "s2", "s3"]);
  const git = { label: "Git: Changes (2 files)", left: ["git:/p/a.txt"] };
  assert.equal(lists.authorIn(git), undefined);
  assert.deepEqual([menuTab, git].map(isCollies), [true, false]);
});

test("has what was in a file before", () => {
  assert.equal(lists.textBefore("collie-before:/p/a.txt?s2"), "later a");
  assert.equal(lists.textBefore("collie-before:/p/a.txt?s9"), "");
});

test("two chats with the same title have two lists, also with only new files", () => {
  const both = new ChangeLists();
  const names = ["s1", "s2"].map((key) => both.add(author(key, "Make a page"), [listed(key, `${key}.txt`, "new")]));
  const tabs = names.map((name) => ({ label: `${name} (1 file)`, left: [] }));
  assert.deepEqual(tabs.map((t) => both.authorIn(t)), ["s1", "s2"]);
  assert.equal(both.find("file:///p/s2.txt", tabs)?.author.key, "s2");
  // Asked for again, the first one keeps its name.
  assert.equal(both.add(author("s1", "Make a page"), [listed("s1", "s1.txt", "new")]), names[0]);
});
