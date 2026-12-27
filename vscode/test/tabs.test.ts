import assert from "node:assert/strict";
import { test } from "node:test";
import { areFromElsewhere, columnForFiles, ownTabs, withoutGaps, type Column, type Tab } from "../src/tabs.ts";

const tab = (uri: string, column = 1): Tab => ({ uri, label: uri, column, isPinned: false, isActive: false, isPreview: false });
const uris = (tabs: Tab[]) => tabs.map((t) => t.uri);

test("a file that stayed open because it wasn't saved isn't written down for the next project", () => {
  assert.deepEqual(uris(ownTabs([tab("file:///a/x.ts"), tab("file:///b/y.ts")], ["file:///a/x.ts"])), ["file:///b/y.ts"]);
});

test("what can't come back isn't written down at all", () => {
  const passing = [tab("untitled:Untitled-1"), tab("_claude_vscode_fs_right:/a/x.ts?chat%3A1")];
  assert.deepEqual(uris(ownTabs([...passing, tab("file:///a/x.ts")], [])), ["file:///a/x.ts"]);
});

test("columns come back as they were, but not the empty ones", () => {
  const layout = { orientation: 0, groups: [{ size: 200 }, { size: 400, groups: [{ size: 1 }, { size: 2 }] }] };
  const full = [tab("a"), tab("b", 2), tab("c", 3)];
  assert.deepEqual(withoutGaps(layout, full), { layout, tabs: full });

  const { layout: even, tabs } = withoutGaps(layout, [tab("a"), tab("c", 3), tab("d", 3)]);
  assert.deepEqual(even, { groups: [{}, {}] });
  assert.deepEqual(tabs.map((t) => t.column), [1, 2, 2]);
});

test("a file from a window of its own comes back in the big window", () => {
  // The big window has one empty column then, and the layout is that of the window with the keyboard.
  assert.deepEqual(withoutGaps({ groups: [{ size: 500 }] }, [tab("a", 2)]).tabs, [tab("a", 1)]);
});

test("knows open files that are left over from another project", () => {
  const listed = ["/code/shop", "/code/portal", "/code/portal/web"];
  const elsewhere = (root: string, ...files: string[]) => areFromElsewhere(files, root, listed);
  assert.equal(elsewhere("/code/shop", "/code/portal/README.md"), true);
  assert.equal(elsewhere("/code/shop", "/code/portal/README.md", "/notes.txt"), true);
  assert.equal(elsewhere("/code/shop", "/code/shop/a.js"), false);
  // Someone may well look at a file of another project.
  assert.equal(elsewhere("/code/shop", "/code/shop/a.js", "/code/portal/README.md"), false);
  assert.equal(elsewhere("/code/shop", "/notes.txt"), false);
  assert.equal(elsewhere("/code/shop"), false);
  assert.equal(elsewhere("/code/portal", "/code/portal/web/index.html"), true);
  assert.equal(elsewhere("/code/portal/web", "/code/portal/web/index.html"), false);
});

test("what goes with the files opens in the column that has them", () => {
  const place = (...columns: string[]) => columnForFiles(columns.map((c, i) => ({ place: i + 1, isActive: c.endsWith("!"), has: c.replace("!", "") as Column["has"] })));
  assert.equal(place("files", "others!"), 1, "a list of changes, or a chat, has the keyboard");
  assert.equal(place("others", "files", "files!"), 3);
  assert.equal(place("others!", "files", "files"), 2);
  assert.equal(place("nothing!"), 1);
  assert.equal(place("others!", "others"), undefined);
});
