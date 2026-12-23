import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { test } from "node:test";
import type { Bucket } from "../src/ledger.ts";
import { appOf, clickedOn, MacNotifier, scriptOf } from "../src/macNotifier.ts";
import type { Row } from "../src/rows.ts";

test("finds the app that VS Code runs from", () => {
  assert.equal(appOf("/Applications/Visual Studio Code.app/Contents/Resources/app"), "/Applications/Visual Studio Code.app");
  assert.equal(appOf("/usr/share/code/resources/app"), undefined);
});

test("a path can't end the text it is in", () => {
  const script = scriptOf('/Users/me/a "b" \\c/clicked', "/Applications/Code.app");
  assert.ok(script.includes(String.raw`quoted form of "/Users/me/a \"b\" \\c/clicked" &`), script);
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

test("tries again to build the app if that failed", { skip: process.platform === "darwin" }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "collie-app-"));
  const icon = path.join(dir, "icon");
  const mac = new MacNotifier(dir, icon, "/clicked", "/Code.app");
  await assert.rejects(mac.show("a", "b"), /icon/);
  fs.writeFileSync(icon, "");
  await assert.rejects(mac.show("a", "b"), /osacompile/); // which only a Mac has
  fs.rmSync(dir, { recursive: true });
});
