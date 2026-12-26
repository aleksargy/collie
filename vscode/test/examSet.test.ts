import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { test } from "node:test";
import { casesIn, isExamSet, layOut } from "../src/examSet.ts";
import { committedSkills, copySkill, isSame, skillsIn, textOfCopy } from "../src/skillCopies.ts";

const fresh = () => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "collie-exam-")));
function write(dir: string, files: Record<string, string>): void {
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
}
const PATCH = "diff --git a/src/pay.js b/src/pay.js\n--- a/src/pay.js\n+++ b/src/pay.js\n@@ -1 +1 @@\n-old\n+new\ndiff --git a/src/more.js b/src/more.js\nnew file mode 100644\n--- /dev/null\n+++ b/src/more.js\n@@ -0,0 +1 @@\n+more\n";

test("a case is laid out as it was before and after the change, without the answers", async (t) => {
  const dir = fresh();
  t.after(() => fs.rmSync(dir, { recursive: true }));
  write(dir, { "code/src/pay.js": "new\n", "code/src/more.js": "more\n", "set/cases/shop-118/change.patch": PATCH, "set/cases/shop-118/pr-body.md": "Pay", "set/answers/shop-118.md": "| # | Weight | What is wrong |\n|---|---|---|\n| 1 | big | It is new |\n", "set/cases/shop-9/change.patch": "", "set/answers/shop-9.md": "" });
  const set = path.join(dir, "set");
  const tar = path.join(set, "cases/shop-118/head.tar.gz");
  execFileSync("tar", ["-czf", tar, "-C", path.join(dir, "code"), "."]);
  assert.deepEqual(casesIn(set).map((c) => [c.name, c.known.length]), [["shop-118", 1]]);
  assert.equal(isExamSet(dir), false);

  // Git mustn't take the repository around it for the one that the change is about.
  execFileSync("git", ["init", "-q", dir]);
  const sum = createHash("sha256").update(fs.readFileSync(tar)).digest("hex");
  write(set, { "cases/SHA256SUMS": `${sum}  shop-118/head.tar.gz\n` });
  const to = path.join(dir, "review");
  await layOut(set, "shop-118", to);
  const read = (f: string) => (fs.existsSync(path.join(to, f)) ? fs.readFileSync(path.join(to, f), "utf8") : undefined);
  assert.deepEqual(["head/src/pay.js", "base/src/pay.js", "head/src/more.js", "base/src/more.js", "pr-body.md"].map(read), ["new\n", "old\n", "more\n", undefined, "Pay"]);

  write(set, { "cases/SHA256SUMS": `${sum.replace(/^./, (c) => (c === "0" ? "1" : "0"))}  shop-118/head.tar.gz\n` });
  await assert.rejects(layOut(set, "shop-118", path.join(dir, "again")), /isn't what it was/);
});

test("a copy of a skill has what the skill needs of its project, and nothing else", async (t) => {
  const dir = fresh();
  t.after(() => fs.rmSync(dir, { recursive: true }));
  const [root, to] = [path.join(dir, "shop"), path.join(dir, "copies")];
  fs.mkdirSync(to);
  write(root, {
    ".claude/skills/review-pr/SKILL.md": "Load `review-code` first.",
    ".claude/skills/review-pr/lenses/one.md": "Can an old card pay?",
    ".claude/skills/review-code/SKILL.md": "How we review.",
    ".claude/skills/review/SKILL.md": "Another one.",
    ".claude/review-rules.md": "Prices are in cents.",
    ".claude/settings.json": "{}",
  });
  const skill = skillsIn(path.join(root, ".claude/skills")).find((s) => s.name === "review-pr")!;
  const copy = copySkill(skill, root, to);
  const files = fs.readdirSync(path.join(to, copy), { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".md") || f.endsWith(".json")).sort();
  assert.deepEqual(files, [".claude/review-rules.md", ".claude/skills/review-code/SKILL.md", ".claude/skills/review-pr/SKILL.md", ".claude/skills/review-pr/lenses/one.md"]);
  assert.match(textOfCopy(path.join(to, copy)), /Prices are in cents\.[\s\S]*Can an old card pay\?/);
  assert.equal(copySkill(skill, root, to), copy);

  const git = (...args: string[]) => execFileSync("git", ["-C", root, "-c", "user.name=T", "-c", "user.email=t@example.invalid", ...args]);
  assert.deepEqual(await committedSkills(root, path.join(dir, "before")), []);
  git("init", "-q");
  git("add", ".");
  git("commit", "-qm", "Skills");
  write(root, { ".claude/skills/review-pr/lenses/one.md": "Shorter" });
  const before = await committedSkills(root, path.join(dir, "before"));
  assert.deepEqual(before.map((s) => [s.name, isSame(s.dir, path.join(root, ".claude/skills", s.name))]), [["review", true], ["review-code", true], ["review-pr", false]]);
  assert.notEqual(copySkill(skill, root, to), copy);
});
