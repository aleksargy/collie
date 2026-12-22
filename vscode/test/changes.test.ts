import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, test } from "node:test";
import type { Agent } from "../src/agents.ts";
import { Changes, mergeChanges, readTranscript, splitContents, type Change } from "../src/changes.ts";

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "collie-changes-")));
after(() => fs.rmSync(tmp, { recursive: true }));

// The shapes that Claude Code 2.1.355 wrote.
const use = (id: string, name: string, input: object, second = 0) =>
  JSON.stringify({ type: "assistant", timestamp: `2026-12-22T10:46:0${second}.000Z`, message: { content: [{ type: "tool_use", id, name, input }] } });
const refused = (id: string) =>
  JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: id, is_error: true }] } });
const copy = (trackingPath: string, backupFileName: string | null, realParentDir?: string) =>
  JSON.stringify({ type: "file-history-delta", trackingPath, backup: { backupFileName, version: 1, realParentDir } });

test("finds the files a chat edited, and the first copy of each", () => {
  const { edits, copies } = readTranscript(
    [
      use("t2", "Edit", { file_path: "/p/a.txt" }, 5),
      use("t1", "Edit", { file_path: "/p/a.txt" }, 2),
      use("t3", "NotebookEdit", { notebook_path: "/p/n.ipynb" }, 3),
      use("t4", "Write", { file_path: "/p/secret.txt" }, 4),
      use("t5", "Read", { file_path: "/p/read.txt" }, 4),
      refused("t4"),
      copy("a.txt", "aa@v1"),
      JSON.stringify({ type: "file-history-snapshot", snapshot: { trackedFileBackups: { "a.txt": { backupFileName: "bb@v2" }, "n.ipynb": { backupFileName: null } } } }),
      '{"type":"file-history-snapshot"}',
      '{"cut off',
    ],
    "/p",
  );
  assert.deepEqual([...edits], [["/p/a.txt", "2026-12-22T10:46:02.000Z"], ["/p/n.ipynb", "2026-12-22T10:46:03.000Z"]]);
  assert.deepEqual([...copies], [["/p/a.txt", "aa@v1"], ["/p/n.ipynb", null]]);
});

test("a copy is found again when the folder is reached another way", () => {
  assert.equal(readTranscript([copy("sub/a.txt", "aa@v1", "/private/p/sub")], "/p").copies.get("/private/p/sub/a.txt"), "aa@v1");
});

test("splits file contents by their size", () => {
  assert.deepEqual(splitContents(Buffer.from("4\nné\nnone\n0\nunknown\n5\nnone\n")), ["né\n", null, "", undefined, "none\n"]);
  assert.deepEqual(splitContents(Buffer.from("")), []);
});

test("shows what is different from before the chat", { skip: process.platform === "win32" }, async () => {
  const project = path.join(tmp, "shop");
  const config = path.join(tmp, "config");
  const file = (name: string) => path.join(project, name);
  const put = (at: string, text: string) => {
    fs.mkdirSync(path.dirname(at), { recursive: true });
    fs.writeFileSync(at, text);
  };
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", project, "-c", "user.name=t", "-c", "user.email=t@t", ...args], {
      env: { ...process.env, GIT_COMMITTER_DATE: "2026-12-22T09:00:00Z" },
    });
  put(file("by helper.txt"), "old\n");
  git("init", "-q");
  git("add", "-A");
  git("commit", "-qm", "x");

  const transcript = path.join(config, "projects", "-shop", "s1.jsonl");
  put(path.join(config, "file-history", "s1", "aa@v1"), "one\r\n");
  put(transcript, [use("t1", "Edit", { file_path: file("a.txt") }), use("t2", "Write", { file_path: file("new.txt") }), use("t3", "Edit", { file_path: file("gone.txt") }), copy("a.txt", "aa@v1"), copy("new.txt", null), copy("gone.txt", "aa@v1"), ""].join("\n"));
  put(path.join(config, "projects", "-shop", "s1", "subagents", "agent-1.jsonl"), [use("t4", "Edit", { file_path: file("by helper.txt") }), use("t5", "Write", { file_path: file("helper new.txt") })].join("\n"));
  put(file("a.txt"), "two\n");
  put(file("new.txt"), "n\n");
  put(file("by helper.txt"), "changed\n");
  put(file("helper new.txt"), "h\n");

  process.env.CLAUDE_CONFIG_DIR = config;
  const agent: Agent = { cwd: project, kind: "interactive", startedAt: 1, sessionId: "s1" };
  const changes = new Changes();
  const short = async (a = agent) => (await changes.of("k", a)).map((c) => [path.basename(c.file), c.kind, c.before]);
  assert.deepEqual(await short(), [
    ["a.txt", "edited", "one\r\n"],
    ["by helper.txt", "edited", "old\n"],
    ["gone.txt", "deleted", "one\r\n"],
    ["helper new.txt", "new", ""],
    ["new.txt", "new", ""],
  ]);

  put(file("a.txt"), "one\n");
  fs.rmSync(file("new.txt"));
  fs.appendFileSync(transcript, `${use("t6", "Write", { file_path: file("later.txt") })}\n${copy("later.txt", null)}\n`);
  put(file("later.txt"), "l\n");
  assert.deepEqual((await short()).map(([name]) => name), ["by helper.txt", "gone.txt", "helper new.txt", "later.txt"]);

  // While an edit waits for the person's OK, there is no copy yet.
  put(file("asked.txt"), "one\r\n");
  fs.appendFileSync(transcript, `${use("t7", "Edit", { file_path: file("asked.txt") })}\n`);
  await short();
  fs.appendFileSync(transcript, `${copy("asked.txt", "aa@v1")}\n`);
  put(file("asked.txt"), "two\n");
  assert.deepEqual((await short()).find(([name]) => name === "asked.txt"), ["asked.txt", "edited", "one\r\n"]);

  changes.forgetAllBut(new Set());
  assert.deepEqual(await short({ ...agent, sessionId: "other" }), []);
  assert.deepEqual(await short({ ...agent, sessionId: "../s1" }), []);
});

test("when two agents changed a file, the first one knows what it was like before both", () => {
  const change = (file: string, before: string, at: string) => ({ change: { file, inner: file, kind: "edited", before, at } satisfies Change });
  const merged = mergeChanges([change("b", "second", "2026-12-22T11"), change("a", "only", "2026-12-22T12"), change("b", "first", "2026-12-22T10")]);
  assert.deepEqual(merged.map((m) => [m.change.file, m.change.before]), [["a", "only"], ["b", "first"]]);
});
