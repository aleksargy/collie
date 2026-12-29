import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { test } from "node:test";
import type { Bucket } from "../src/ledger.ts";
import { appOf, clickedOn, isAllowed, MacNotifier, scriptOf } from "../src/macNotifier.ts";
import type { Row } from "../src/rows.ts";

test("finds the app that VS Code runs from", () => {
  assert.equal(appOf("/Applications/Visual Studio Code.app/Contents/Resources/app"), "/Applications/Visual Studio Code.app");
  assert.equal(appOf("/usr/share/code/resources/app"), undefined);
});

test("a path can't end the text it is in", () => {
  const script = scriptOf('/Users/me/a "b" \\c/clicked', "/Applications/Code.app");
  assert.ok(script.includes(String.raw`quoted form of "/Users/me/a \"b\" \\c/clicked" &`), script);
});

test("the app looks for what to take away before it takes its start for a click", () => {
  const script = scriptOf("/clicked", "/Code.app");
  const [remove, list, click, show] = ['item 2 of argv is "--remove"', 'item 2 of argv is "--list"', "is less than 7", "addNotificationRequest"].map((part) => script.indexOf(part));
  assert.ok(remove! > 0 && remove! < list! && list! < click! && click! < show!, script);
  assert.ok(script.includes("removeDeliveredNotificationsWithIdentifiers:theKeys"));
  // Words that are AppleScript's own can't be names. An app that doesn't compile shows nothing at all.
  for (const taken of ["given", "file"]) assert.doesNotMatch(script, new RegExp(String.raw`(set|on \w+\(.*)\b${taken}\b( to|[,)])`), taken);
});

test("there is nothing to take away where Collie never had its app", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "collie-app-"));
  // It would need the icon to build one, and there is none.
  await new MacNotifier(dir, path.join(dir, "icon"), "/clicked", "/Code.app").remove(["k1", "k2"]);
  assert.deepEqual(fs.readdirSync(dir), []);
  fs.rmSync(dir, { recursive: true });
});

test("the icon is in the package", () => {
  assert.equal(fs.readFileSync("media/collie.icns").toString("latin1", 0, 4), "icns");
  assert.ok(fs.readFileSync(".vscodeignore", "utf8").includes("!media/collie.icns"));
});

test("a click leads to the only chat that it can be about", () => {
  const rows = (...buckets: Bucket[]) => buckets.map((bucket, i) => ({ key: `k${i}`, bucket }) as Row);
  assert.equal(clickedOn(["k0", "k1"], rows("quiet", "finished", "needs"))?.key, "k1");
  assert.equal(clickedOn(["k0", "k1"], rows("needs", "finished")), undefined);
  assert.equal(clickedOn(["k0", "k1"], rows("quiet", "quiet")), undefined);
  assert.equal(clickedOn(["k0"], rows("quiet", "needs"))?.key, "k0", "there was no other");
  assert.equal(clickedOn(["gone"], rows("needs")), undefined);
});

test("knows from the app's note whether a notification shows up", () => {
  assert.equal(isAllowed("2 2 1"), true, "as a banner");
  assert.equal(isAllowed("1 1 1"), false, "the person said no");
  assert.equal(isAllowed("0 0 0"), false, "macOS has only just asked");
  assert.equal(isAllowed("2 1 1"), false, "not on the screen");
  assert.equal(isAllowed("2 2 0"), false, "only in the list of all notifications");
  assert.equal(isAllowed("unknown"), true);
  assert.equal(isAllowed("Can’t get item 3 of missing value."), undefined);
});

test("tries again to build the app if that failed", { skip: process.platform === "darwin" }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "collie-app-"));
  const icon = path.join(dir, "icon");
  const mac = new MacNotifier(dir, icon, "/clicked", "/Code.app");
  await assert.rejects(mac.show("k", "a", "b", true), /icon/);
  fs.writeFileSync(icon, "");
  await assert.rejects(mac.show("k", "a", "b", true), /osacompile/); // which only a Mac has
  fs.rmSync(dir, { recursive: true });
});
