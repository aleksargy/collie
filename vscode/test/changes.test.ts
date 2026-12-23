import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, test } from "node:test";
import type { Agent } from "../src/agents.ts";
import { Changes, readTranscript, splitContents } from "../src/changes.ts";

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "collie-changes-")));
after(() => fs.rmSync(tmp, { recursive: true }));

// The shapes that Claude Code 2.1.355 wrote.
const use = (id: string, name: string, input: object, second = 0) =>
  JSON.stringify({ type: "assistant", timestamp: `2026-12-22T10:46:0${second}.000Z`, message: { content: [{ type: "tool_use", id, name, input }] } });
/** What FIND prints for tools that are done. */
const done = (...ids: string[]) => ids.map((id) => JSON.stringify({ tool_use_id: id }));
const wrote = (id: string, kind: "create" | "update") => [...done(id), JSON.stringify({ toolResultWriteKind: kind })];
/** The whole line that these come from. */
const result = (id: string, more: object = {}) =>
  JSON.stringify({ type: "user", message: { content: [{ tool_use_id: id, type: "tool_result", content: 'It says "tool_use_id":"t9".' }] }, ...more });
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
      ...done("t1", "t2", "t3", "t4", "t5"),
      refused("t4"),
      copy("a.txt", "aa@v1"),
      JSON.stringify({ type: "file-history-snapshot", snapshot: { trackedFileBackups: { "a.txt": { backupFileName: "bb@v2" }, "n.ipynb": { backupFileName: null } } } }),
      '{"type":"file-history-snapshot"}',
      '{"cut off',
    ],
    "/p",
  );
  assert.deepEqual([...edits], [
    ["/p/a.txt", { at: "2026-12-22T10:46:02.000Z", last: "2026-12-22T10:46:05.000Z", isNew: false }],
    ["/p/n.ipynb", { at: "2026-12-22T10:46:03.000Z", last: "2026-12-22T10:46:03.000Z", isNew: false }],
  ]);
  assert.deepEqual([...copies], [["/p/a.txt", "aa@v1"], ["/p/n.ipynb", null]]);
});

test("an edit that still waits for the person's OK doesn't count", () => {
  const files = (lines: string[]) => [...readTranscript(lines, "/p").edits.keys()];
  const asked = use("t1", "Edit", { file_path: "/p/a.txt" });
  assert.deepEqual(files([asked]), []);
  assert.deepEqual(files([asked, ...done("t1")]), ["/p/a.txt"]);
  assert.deepEqual(files([asked, ...done("t1"), refused("t1")]), []);
});

test("knows whether an edit made the file", () => {
  const isNew = (name: string, input: object, end: string[]) => readTranscript([use("t1", name, { file_path: "/p/a", ...input }), ...end], "/p").edits.get("/p/a")!.isNew;
  assert.equal(isNew("Write", {}, wrote("t1", "create")), true);
  assert.equal(isNew("Write", {}, wrote("t1", "update")), false);
  assert.equal(isNew("Write", {}, [...done("t1"), ...wrote("t2", "create")]), undefined);
  assert.equal(isNew("Edit", { old_string: "x" }, done("t1")), false);
  assert.equal(isNew("Edit", { old_string: "" }, done("t1")), undefined);
});

test("two names of one file count as one", () => {
  const lines = [use("t1", "Edit", { file_path: "/Users/me/shop/a.txt" }, 1), use("t2", "Edit", { file_path: "a.txt" }, 2), ...done("t1", "t2"), copy("/Users/me/shop/a.txt", "aa@v1")];
  const { edits, copies } = readTranscript(lines, "/workspaces/shop", (f) => f.replace("/Users/me/shop", "/workspaces/shop"));
  assert.deepEqual([...edits.keys()], ["/workspaces/shop/a.txt"]);
  assert.deepEqual([...copies], [["/workspaces/shop/a.txt", "aa@v1"]]);
});

test("a copy is found again when the folder is reached another way", () => {
  assert.equal(readTranscript([copy("sub/a.txt", "aa@v1", "/private/p/sub")], "/p").copies.get("/private/p/sub/a.txt"), "aa@v1");
});

test("splits file contents by their size", () => {
  assert.deepEqual(splitContents(Buffer.from("4\nné\nnone\n0\nunknown\n5\nnone\n")), ["né\n", null, "", undefined, "none\n"]);
  assert.deepEqual(splitContents(Buffer.from("")), []);
  assert.deepEqual(splitContents(Buffer.from("5\nhelloMORE")), ["hello"]); // it grew meanwhile, or was cut off
  const wide = Buffer.from("\ufeffné\n", "utf16le");
  const sized = (b: Buffer) => Buffer.concat([Buffer.from(`${b.length}\n`), b]);
  assert.deepEqual(splitContents(Buffer.concat([sized(wide), sized(Buffer.from(wide).swap16()), Buffer.from("none\n")])), ["né\n", "né\n", null]);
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
  put(file("made again.txt"), "from long ago\n");
  git("init", "-q");
  git("add", "-A");
  git("commit", "-qm", "x");

  const transcript = path.join(config, "projects", "-shop", "s1.jsonl");
  put(path.join(config, "file-history", "s1", "aa@v1"), "one\r\n");
  put(transcript, [use("t1", "Edit", { file_path: file("a.txt") }), use("t2", "Write", { file_path: file("new.txt") }), use("t3", "Edit", { file_path: file("gone.txt") }), ...["t1", "t2", "t3"].map((id) => result(id)), copy("a.txt", "aa@v1"), copy("new.txt", null), copy("gone.txt", "aa@v1"), ""].join("\n"));
  const helper = [
    use("h1", "Edit", { file_path: file("by helper.txt") }),
    use("h2", "Write", { file_path: file("helper new.txt") }),
    use("h3", "Edit", { file_path: file("not in git.txt") }),
    use("h4", "Write", { file_path: file("made again.txt") }),
    ...["h1", "h2", "h3"].map((id) => result(id)),
    result("h4", { toolResultWriteKind: "create" }),
  ];
  put(path.join(config, "projects", "-shop", "s1", "subagents", "agent-1.jsonl"), helper.join("\n"));
  put(file("a.txt"), "two\n");
  put(file("new.txt"), "n\n");
  put(file("by helper.txt"), "changed\n");
  put(file("helper new.txt"), "h\n");
  put(file("not in git.txt"), "changed\n");
  put(file("made again.txt"), "made\n");

  process.env.CLAUDE_CONFIG_DIR = config;
  const agent: Agent = { cwd: project, kind: "interactive", startedAt: 1, sessionId: "s1" };
  const changes = new Changes();
  const short = async (a = agent) => (await changes.of("k", a)).map((c) => [path.basename(c.file), c.kind, c.before]);
  assert.deepEqual(await short(), [
    ["a.txt", "edited", "one\r\n"],
    ["by helper.txt", "edited", "old\n"],
    ["gone.txt", "deleted", "one\r\n"],
    ["helper new.txt", "new", ""],
    ["made again.txt", "new", ""],
    ["new.txt", "new", ""],
    ["not in git.txt", "edited", undefined],
  ]);

  const names = async () => (await short()).map(([name]) => name);
  const later = (...lines: string[]) => fs.appendFileSync(transcript, `${lines.join("\n")}\n`);
  put(file("a.txt"), "one\n");
  fs.rmSync(file("new.txt"));
  later(use("t6", "Write", { file_path: file("later.txt") }), result("t6"), copy("later.txt", null));
  put(file("later.txt"), "l\n");
  assert.deepEqual(await names(), ["by helper.txt", "gone.txt", "helper new.txt", "later.txt", "made again.txt", "not in git.txt"]);

  // While an edit waits for the person's OK, the person may have changes of their own in the file.
  put(file("asked.txt"), "one\r\nmine\n");
  later(use("t7", "Edit", { file_path: file("asked.txt") }));
  assert.ok(!(await names()).includes("asked.txt"));
  later(copy("asked.txt", "aa@v1"), result("t7"));
  assert.deepEqual((await short())[0], ["asked.txt", "edited", "one\r\n"]);

  // From here on, the chat has a copy of its own of a file that only a subagent had edited.
  later(use("t8", "Edit", { file_path: file("not in git.txt") }), copy("not in git.txt", "aa@v1"), result("t8"));
  assert.deepEqual((await short()).at(-1), ["not in git.txt", "edited", "one\r\n"]);

  assert.deepEqual(await short({ ...agent, sessionId: "other" }), []);
  assert.deepEqual(await short({ ...agent, sessionId: "../s1" }), []);
});
