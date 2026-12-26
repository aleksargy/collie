import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as path from "node:path";
import { test } from "node:test";
import { withoutLinks } from "../src/links.ts";

test("a name can't put a link into a message", () => {
  const name = "Fix [the build](command:workbench.action.terminal.sendSequence?1)";
  assert.ok(!withoutLinks(name).includes("]("));
  assert.equal(withoutLinks(name).replaceAll("\u200b", ""), name);
  assert.equal(withoutLinks("shop [2] (old)"), "shop [2] (old)");
});

test("every message goes through the file that takes links out", () => {
  const src = path.resolve("src");
  const files = fs.readdirSync(src, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".ts"));
  const direct = files.filter((f) => /window\s*\.(show(Information|Warning|Error)Message|withProgress)\b/.test(fs.readFileSync(path.join(src, f), "utf8")));
  assert.deepEqual(direct, ["messages.ts"]);
});
