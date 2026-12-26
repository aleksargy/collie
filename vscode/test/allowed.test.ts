import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { test } from "node:test";
import { allow, isAllowed } from "../src/allowed.ts";

test("adds a rule to the project's own settings, and leaves the rest alone", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "collie-allowed-"));
  const git = (...args: string[]) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8" });
  git("init", "-q");
  const file = path.join(root, ".claude", "settings.local.json");
  assert.equal(isAllowed(root, ["Bash(npm test *)"]), false);
  await allow(root, ["Bash(npm test *)"]);
  assert.equal(isAllowed(root, ["Bash(npm test *)"]), true);
  assert.equal(git("status", "--porcelain"), "", "git doesn't see it");

  fs.writeFileSync(file, JSON.stringify({ hooks: { Stop: [] }, permissions: { deny: ["Bash(rm *)"], allow: ["Bash(ls *)"] } }));
  await allow(root, ["Bash(npm test *)", "Bash(ls *)"]);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), { hooks: { Stop: [] }, permissions: { deny: ["Bash(rm *)"], allow: ["Bash(ls *)", "Bash(npm test *)"] } });

  fs.writeFileSync(file, "{ broken");
  await assert.rejects(allow(root, ["Bash(npm test *)"]), /can't read/);
  assert.equal(fs.readFileSync(file, "utf8"), "{ broken");
  fs.rmSync(root, { recursive: true });
});
