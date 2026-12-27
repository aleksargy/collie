import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { test } from "node:test";
import { filesIn, guidesForAll, guidesOf, guidesOfAccount, readGuide, saidIn, type Read } from "../src/guides.ts";
import { lookedAt, textsIn, type Kept } from "../src/versions.ts";

const MIN = 60_000;
const NOW = new Date(2026, 11, 27, 12).getTime();

function folderWith(files: Record<string, string>): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "collie-"));
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
  return dir;
}

// Which files count

test("rules, skills, checks and settings of a project and of the repositories in it count, and nothing else", async () => {
  const root = folderWith({
    "CLAUDE.md": "a", "README.md": "a", ".git/HEAD": "ref: refs/heads/main",
    ".claude/skill-rules.md": "a", ".claude/settings.json": "{}", ".claude/settings.local.json": "{}", ".claude/rules/tests.md": "a",
    ".claude/skills/deploy/SKILL.md": "a", ".claude/skills/deploy/run.sh": "a", ".claude/skills/deploy/SKILL.md.bak-1": "a", ".claude/hooks/__pycache__/guard.pyc": "a", ".claude/hooks/guard.py": "a",
    ".claude/audit/record.jsonl": "a", ".claude/audit/before/x/SKILL.md": "a", ".claude/worktrees/x/CLAUDE.md": "a",
    "api/.git/HEAD": "ref: refs/heads/main", "api/CLAUDE.md": "a", "worktree/.git": "gitdir: ../.git/worktrees/x", "worktree/CLAUDE.md": "a", "docs/CLAUDE.md": "a",
  }); // prettier-ignore
  const guides = (await guidesOf(root))!;
  assert.deepEqual(guides.map((g) => g.id).sort(), [".claude/hooks/guard.py", ".claude/rules/tests.md", ".claude/settings.json", ".claude/skill-rules.md", ".claude/skills/deploy/SKILL.md", ".claude/skills/deploy/run.sh", "CLAUDE.md", "api/CLAUDE.md"]);
  assert.deepEqual(guides.filter((g) => g.skill === "deploy").length, 2);
  assert.equal(await guidesOf(path.join(root, "gone")), undefined);
});

test("of the skills on claude.ai, only the person's own count, wherever Claude Code puts them", async () => {
  const synced = (folder: string, updatedAt: string, text: string) => ({
    [`skills/synced/${folder}/manifest.json`]: JSON.stringify({ skills: [{ name: "build", source: "plugin", isOwn: true, updatedAt }, { name: "pdf", source: "anthropic" }, { name: "../../x", source: "plugin" }] }),
    [`skills/synced/${folder}/build/SKILL.md`]: text,
    [`skills/synced/${folder}/pdf/SKILL.md`]: "a",
  });
  const home = folderWith({ "CLAUDE.md": "a", "settings.json": "{}", "projects/x/memory/a.md": "a", "skills/own/SKILL.md": "a", ...synced("b_1", "2026-12-27T08:00:00Z", "new"), ...synced("a_1", "2026-12-20T08:00:00Z", "old") });
  assert.deepEqual((await guidesForAll(home)).map((g) => g.id).sort(), ["CLAUDE.md", "settings.json", "skills/own/SKILL.md"]);
  const guides = await guidesOfAccount(home);
  assert.deepEqual(guides.map((g) => g.id), ["claude.ai/build/SKILL.md"]);
  const read = await readGuide(guides[0]!);
  assert.deepEqual([read.text, read.at], ["new", Date.parse("2026-12-27T08:00:00Z")]);
});

test("of the settings, only what tells Claude how to work counts, and never a secret", () => {
  const settings = (more: object) => JSON.stringify({ permissions: { deny: ["Bash(git push:*)"] }, ...more });
  assert.equal(saidIn(".claude/settings.json", settings({ model: "opus", env: { TOKEN: "secret" } })), saidIn(".claude/settings.json", settings({ model: "sonnet" })));
  assert.doesNotMatch(saidIn("settings.json", settings({ env: { TOKEN: "secret" } }))!, /secret/);
  assert.equal(saidIn("settings.json", '{"permissions'), undefined);
  assert.equal(saidIn(".claude/skills/x/settings.json", '{"env":1}'), '{"env":1}');
});

test("a skill is the same with the head that claude.ai gives it", () => {
  const own = "---\nname: build\ndescription: Build it \"well\": first the test\nargument-hint: \"[what]\"\n---\n\n# Build\n";
  const theirs = '---\nname: "build"\ndescription: "Build it \\"well\\": first the test"\n---\n\n# Build';
  assert.equal(saidIn("claude.ai/build/SKILL.md", own), saidIn("claude.ai/build/SKILL.md", theirs));
  assert.equal(saidIn(".claude/skills/build/SKILL.md", own), own);
});

test("the files from before a change are found under the path that they had", async () => {
  assert.deepEqual(await filesIn(folderWith({ ".claude/skills/a/SKILL.md": "a", "CLAUDE.md": "a", ".DS_Store": "a", ".git/HEAD": "a" })), [".claude/skills/a/SKILL.md", "CLAUDE.md"]);
});

// What is different

const read = (id: string, text: string | undefined, at = 0): Read => ({ id, file: `/p/${id}`, text, at });
const first = lookedAt(undefined, [read("CLAUDE.md", "a1"), read("tests.md", "t1")], "main", NOW);
const seenIn = ({ seen }: Kept) => seen.map((s) => s.steps.map((x) => [x.id, x.before, x.after]));

test("the first look only says what there is", () => {
  assert.deepEqual([first.seen, Object.keys(first.known)], [[], ["CLAUDE.md", "tests.md"]]);
});

test("a changed file, a new one and one that is gone are one change, if they come soon after each other", () => {
  const second = lookedAt(first, [read("CLAUDE.md", "a2"), read("tests.md", "t1")], "main", NOW + MIN);
  const third = lookedAt(second, [read("CLAUDE.md", "a3"), read("new.md", "n1")], "main", NOW + 20 * MIN);
  assert.deepEqual(seenIn(third), [[["CLAUDE.md", "a1", "a3"], ["new.md", undefined, "n1"], ["tests.md", "t1", undefined]]]);
  assert.deepEqual([third.seen[0]!.at, third.seen[0]!.last], [NOW + MIN, NOW + 20 * MIN]);
  const later = lookedAt(third, [read("CLAUDE.md", "a4"), read("new.md", "n1")], "main", NOW + 90 * MIN);
  assert.deepEqual(seenIn(later).at(-1), [["CLAUDE.md", "a3", "a4"]]);
  assert.deepEqual(textsIn(later).sort(), ["a1", "a3", "a3", "a4", "a4", "n1", "n1", "t1"]);
});

test("whatever is taken back right away was no change", () => {
  const second = lookedAt(first, [read("CLAUDE.md", "a2"), read("tests.md", "t1")], "main", NOW + MIN);
  assert.deepEqual(lookedAt(second, [read("CLAUDE.md", "a1"), read("tests.md", "t1")], "main", NOW + 5 * MIN).seen, []);
});

test("a file that nobody can read right now is neither changed nor gone", () => {
  const second = lookedAt(first, [read("CLAUDE.md", undefined), read("tests.md", "t1")], "main", NOW + MIN);
  assert.deepEqual([second.seen, second.known["CLAUDE.md"]!.text], [[], "a1"]);
});

test("a change has the time at which the file was saved, also if VS Code was closed then", () => {
  const later = NOW + 3 * 24 * 60 * MIN;
  const timeOf = (saved: number) => lookedAt(first, [read("CLAUDE.md", "a2", saved), read("tests.md", "t1")], "main", later).seen[0]!.at;
  assert.equal(timeOf(NOW + 60 * MIN), NOW + 60 * MIN);
  assert.equal(timeOf(NOW - 60 * MIN), later); // someone put an old file there
});

test("another branch is no change in how the person works", () => {
  const other = lookedAt(first, [read("CLAUDE.md", "b1"), read("tests.md", "t2")], "feature", NOW + MIN, (id) => id === "CLAUDE.md");
  assert.deepEqual([seenIn(other), other.known["CLAUDE.md"]!.text, other.branch], [[[["tests.md", "t1", "t2"]]], "b1", "feature"]);
});

test("nobody needs to see a change after a year", () => {
  const second = lookedAt(first, [read("CLAUDE.md", "a2"), read("tests.md", "t1")], "main", NOW + MIN);
  assert.deepEqual(seenIn(lookedAt(second, [read("CLAUDE.md", "a2"), read("tests.md", "t9")], "main", NOW + 366 * 24 * 60 * MIN)), [[["tests.md", "t1", "t9"]]]);
});
