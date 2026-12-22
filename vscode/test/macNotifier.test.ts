import assert from "node:assert/strict";
import * as fs from "node:fs";
import { test } from "node:test";
import { appOf, scriptOf } from "../src/macNotifier.ts";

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
