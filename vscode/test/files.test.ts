import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, test } from "node:test";
import { findClaude, listAgents, newestClaudeCode } from "../src/claude.ts";
import { hostOf } from "../src/host.ts";
import { isInside, isLabelOf, projectOf, repositoriesIn, titleOf, transcriptOf } from "../src/projects.ts";
import { toRow } from "../src/rows.ts";
import { conversationIn, lastWordIn, titleIn } from "../src/transcripts.ts";
import { Shared, speaker, type Win } from "../src/shared.ts";
import { chain, whereIs } from "../src/where.ts";
import { nameOf, type Agent } from "../src/agents.ts";
import type { Bucket } from "../src/ledger.ts";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "collie-test-"));
after(() => fs.rmSync(tmp, { recursive: true }));
const at = (...p: string[]) => path.join(tmp, ...p);
const write = (file: string, text: string, mode?: number) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, mode ? { mode } : {});
  return file;
};
const agent = (over: Partial<Agent> = {}): Agent => ({ cwd: at("shop"), kind: "interactive", startedAt: 1, pid: 40, sessionId: "s1", ...over });
const win = (over: Partial<Win> = {}): Win => ({ pid: process.pid, shells: [], focused: false, folders: [], at: Date.now(), ...over });

test("an agent in a subfolder or a worktree belongs to the main checkout", () => {
  fs.mkdirSync(at("shop/.git/worktrees/fix"), { recursive: true });
  fs.mkdirSync(at("shop/src/deep"), { recursive: true });
  write(at("shop-fix/.git"), `gitdir: ${at("shop/.git/worktrees/fix")}\n`);
  assert.deepEqual(projectOf(at("shop/src/deep")), { root: at("shop"), name: "shop" });
  assert.deepEqual(projectOf(at("shop-fix")), { root: at("shop"), name: "shop", worktree: "shop-fix" });
  assert.deepEqual(projectOf(at("shop/.claude/worktrees/blue-fox/src")), { root: at("shop"), name: "shop", worktree: "blue-fox" });
});

test("a submodule is its own project, and so is a folder without git", () => {
  write(at("shop/lib/.git"), "gitdir: ../.git/modules/lib\n");
  assert.equal(projectOf(at("shop/lib")).root, at("shop/lib"));
  assert.equal(projectOf("/nowhere/plain").name, "plain");
});

test("a folder is inside itself, but not inside one whose name starts the same", () => {
  assert.equal(isInside("/a/bc", "/a/b"), false);
  assert.equal(isInside("/a/b/..c", "/a/b"), false);
  assert.equal(isInside("/a/b", "/a/b"), true);
});

test("Source Control gets a project's own repository and those right in it", () => {
  for (const dir of ["all/.git", "all/one/.git", "all/two/deeper/.git", "all/node_modules/.git"]) fs.mkdirSync(at(dir), { recursive: true });
  write(at("all/three/.git"), "gitdir: ../.git/modules/three\n");
  assert.deepEqual(repositoriesIn(at("all")).sort(), [at("all"), at("all/one"), at("all/three")]);
  assert.deepEqual(repositoriesIn(at("all/two")), [at("all/two/deeper")]);
});

test("a chat without a title is called by what was asked", () => {
  const cwd = at("My_App");
  const a = (sessionId: string, name?: string) => agent({ cwd, sessionId, ...(name === undefined ? {} : { name }) });
  const entry = (content: unknown, more = {}) => JSON.stringify({ type: "user", message: { content }, ...more });
  write(
    at("cfg/projects", cwd.replace(/[^a-zA-Z0-9]/g, "-"), "s9.jsonl"),
    ['{"type":"other"}', entry("Caveat", { isMeta: true }), entry([{ type: "text", text: "<ide_opened_file>x</ide_opened_file>" }, { type: "text", text: "Fix the login page\nplease" }]), "{broken"].join("\n"),
  );
  assert.equal(titleOf(a("s9", "my-app-3f"), transcriptOf(a("s9"), at("cfg"))), "Fix the login page");
  assert.equal(titleOf(a("s9", "Login fix"), transcriptOf(a("s9"), at("cfg"))), "Login fix");
  assert.equal(titleOf(a("none", "my-app-7a"), transcriptOf(a("none"), at("cfg"))), "my-app-7a");
  // These say nothing about the chat either.
  assert.equal(titleOf(a("s9", "Local session (from a project)"), transcriptOf(a("s9"), at("cfg"))), "Fix the login page");
  const titled = (text: string) => titleIn(write(at("asked.jsonl"), entry([{ type: "text", text }])));
  assert.equal(titled(`@"/tmp/a b.png" <system-note>Hidden</system-note>\n<chat from="phone">\n <message id="1">Tidy up\nplease</message></chat>`), "Tidy up");
  assert.equal(titled("<command-name>/clear</command-name>"), "");
  assert.equal(titled("<ide_opened_file>x</ide_opened_file>"), "");
});

test("a conversation is what was said, and what Claude did right after", () => {
  const line = (type: string, content: unknown, more = {}) => JSON.stringify({ type, timestamp: "2026-01-02T03:04:05Z", message: { content }, ...more });
  const [text, tool] = [(t: string) => ({ type: "text", text: t }), (name: string) => ({ type: "tool_use", name })];
  const file = write(
    at("talk.jsonl"),
    [
      line("user", "Caveat", { isMeta: true }),
      line("user", "Fix it"),
      line("assistant", [tool("Read")]),
      line("user", [{ type: "tool_result", content: "secret" }]),
      line("assistant", [text("Found it."), tool("Edit"), tool("Edit"), tool("mcp__my_tracker__close_issue")]),
      line("assistant", [text("A helper's words")], { isSidechain: true }),
      '{"type":"assistant"',
    ].join("\n"),
  );
  const when = Date.UTC(2026, 0, 2, 3, 4, 5);
  const said = [
    { who: "person", text: "Fix it", at: when, did: {} },
    { who: "claude", text: "", at: when, did: { Read: 1 } },
    { who: "claude", text: "Found it.", at: when, did: { Edit: 2, "close issue": 1 } },
  ];
  assert.deepEqual(conversationIn(file), said);
  assert.deepEqual(conversationIn(file, 1), said.slice(-1));
  assert.deepEqual(conversationIn(at("nowhere.jsonl")), []);
});

test("knows which program runs a chat outside VS Code, and where it is on claude.ai", () => {
  const host = (about: object) => {
    write(at("cfg/sessions/40.json"), JSON.stringify({ sessionId: "s1", ...about }));
    return hostOf(agent(), at("cfg"));
  };
  assert.deepEqual(host({ entrypoint: "claude-desktop", bridgeSessionId: "session_01Ab" }), { kind: "claudeApp", url: "https://claude.ai/code/session_01Ab" });
  assert.deepEqual(host({ entrypoint: "cli" }), { kind: "terminal" });
  assert.deepEqual(host({ entrypoint: "sdk-py", bridgeSessionId: "../../evil" }), { kind: "other" });
  // Another process had this number before.
  assert.deepEqual(host({ entrypoint: "cli", sessionId: "s2" }), { kind: "other" });
  assert.deepEqual(hostOf(agent({ pid: 41 }), at("cfg")), { kind: "other" });
});

test("an old chat has the last title it got, and one that the person gave it comes first", () => {
  const line = (more: object) => JSON.stringify({ sessionId: "s", ...more });
  const asked = line({ type: "user", message: { content: "Fix the login page" } });
  const file = at("titles.jsonl");
  const titleOfLines = (...lines: string[]) => {
    write(file, lines.join("\n"));
    return titleIn(file);
  };
  assert.equal(titleOfLines(asked), "Fix the login page");
  const [first, second] = ["Login", "Login fix"].map((aiTitle) => line({ type: "ai-title", aiTitle }));
  assert.equal(titleOfLines(asked, first!, line({ pad: "x".repeat(200_000) }), second!, "{broken"), "Login fix");
  assert.equal(titleOfLines(asked, line({ type: "custom-title", customTitle: "Mine" }), second!), "Mine");
  assert.equal(titleIn(at("nowhere.jsonl")), "");
});

test("a tab belongs to the chat whose title it carries", () => {
  assert.equal(isLabelOf("Login fix ", "Login  fix"), true);
  assert.equal(isLabelOf("Login fi…", "Login fix"), true);
  assert.equal(isLabelOf("Login", "Login fix"), false);
  assert.equal(isLabelOf("…", "Login fix"), false);
  assert.equal(isLabelOf("Claude Code", "Login fix"), false);
});

test("finds claude where it is set, in the PATH, then inside the Claude Code extension", () => {
  const exe = process.platform === "win32" ? "claude.exe" : "claude";
  const inPath = write(at("bin", exe), "", 0o755);
  const bundled = write(at("ext/resources/native-binary", exe), "", 0o755);
  assert.equal(findClaude("", at("ext"), at("bin")), inPath);
  assert.equal(findClaude("", at("ext"), at("empty")), bundled);
  assert.equal(findClaude(bundled, undefined, at("bin")), bundled);
  assert.equal(findClaude("/not/there", at("ext"), at("bin")), undefined);
  assert.equal(findClaude("", undefined, at("empty")), undefined);

  for (const v of ["2.1.99", "2.1.353", "2.1.100"]) fs.mkdirSync(at(`exts/anthropic.claude-code-${v}-darwin-arm64`), { recursive: true });
  fs.mkdirSync(at("exts/zzz.other-9.9.9"));
  assert.equal(newestClaudeCode(at("exts")), at("exts/anthropic.claude-code-2.1.353-darwin-arm64"));
  assert.equal(newestClaudeCode(at("bin")), undefined);
});

test("asks claude for the list, and passes on what went wrong", { skip: process.platform === "win32" }, async () => {
  const good = write(at("good"), '#!/bin/sh\n[ "$*" = "agents --json --all" ] && echo \'[{"cwd":"/x","kind":"interactive","startedAt":1}]\'\n', 0o755);
  const bad = write(at("bad"), "#!/bin/sh\necho 'unknown option' >&2\nexit 1\n", 0o755);
  const odd = write(at("odd"), "#!/bin/sh\necho hello\n", 0o755);
  assert.equal((await listAgents(good)).length, 1);
  await assert.rejects(listAgents(bad), /unknown option/);
  await assert.rejects(listAgents(odd), /Unexpected answer.*hello/s);
});

test("follows a process up to its window", () => {
  assert.deepEqual(chain(40, "   1 0\n  20 1\n  30 20\n  40 30\n  99 1\n"), [40, 30, 20, 1]);
  assert.deepEqual(chain(7, "7 7\n"), [7]);
});

test("a click goes where the agent runs", () => {
  const me = win({ pid: 20, shells: [31] });
  const other = win({ pid: 50, shells: [61] });
  const where = (a: Agent, up: number[]) => whereIs(a, up, me, [me, other]).in;
  assert.equal(where(agent({ kind: "background", id: "ab" }), []), "background");
  assert.equal(where(agent(), [40, 31, 5, 1]), "terminal");
  assert.equal(where(agent(), [40, 20, 1]), "chat");
  assert.equal(where(agent(), [40, 50, 1]), "window");
  assert.equal(where(agent(), [40, 61, 1]), "window");
  assert.equal(where(agent(), [40, 1]), "outside");
  assert.equal(where(agent(), []), "outside");
});

test("process ids and background sessions count only within one container", () => {
  const container = { id: "c1", user: "dev", folder: at("shop"), mount: "/workspace" };
  const mac = win({ pid: 20, shells: [31] });
  const inside = win({ pid: 50, shells: [31], place: at("shop") });
  const elsewhere = win({ pid: 70, shells: [31], place: at("other") });
  const all = [elsewhere, mac, inside];
  const chat = agent({ container });
  const background = agent({ kind: "background", id: "ab" });
  const boxed = agent({ kind: "background", id: "ab", container });

  assert.deepEqual(whereIs(chat, [40, 31, 1], mac, all), { in: "window", window: inside });
  assert.deepEqual(whereIs(chat, [40, 31, 1], inside, all), { in: "terminal", shell: 31 });
  assert.equal(whereIs(chat, [40, 9, 1], inside, all).in, "chat");
  assert.equal(whereIs(chat, [40, 31, 1], mac, [mac, elsewhere]).in, "container");

  assert.deepEqual(whereIs(boxed, [], mac, all), { in: "window", window: inside });
  assert.equal(whereIs(boxed, [], inside, all).in, "background");
  assert.equal(whereIs(boxed, [], mac, [mac]).in, "container");

  assert.deepEqual(whereIs(agent(), [40, 31, 1], inside, all), { in: "window", window: mac });
  assert.deepEqual(whereIs(background, [], inside, all), { in: "window", window: mac });
  assert.equal(whereIs(background, [], inside, [inside]).in, "outside");
});

test("windows share one list, and one of them speaks", async () => {
  const a = new Shared(at("shared"));
  const b = new Shared(at("shared"));
  a.writeState({ version: 1, polledAt: 5, entries: {} });
  assert.equal(b.state()?.polledAt, 5);
  assert.equal(a.claim("k", 1), true);
  assert.equal(b.claim("k", 1), false);
  assert.equal(b.claim("k", 2), true);

  a.markSeen("k", 7);
  assert.equal(b.seenAt("k"), 7);
  b.tidy(Date.now(), {});
  assert.equal(a.seenAt("k"), undefined);

  let ran = 0;
  await a.locked(async () => {
    ran++;
    await b.locked(async () => void ran++);
  });
  await b.locked(async () => void ran++);
  assert.equal(ran, 2);

  a.send(5, "k");
  assert.equal(b.receive(5, Date.now()), "k");
  assert.equal(b.receive(5, Date.now()), undefined);
  a.send(5, "k");
  assert.equal(b.receive(5, Date.now() + 60_000), undefined);
  // A window that is only just opening has no process to write to yet, and takes longer.
  a.send("/p/shop", "k");
  assert.equal(b.receive("/p/api", Date.now()), undefined);
  assert.equal(b.receive("/p/shop", Date.now() + 60_000), "k");

  assert.equal(b.addressOf("/p/shop"), undefined);
  a.rememberAddress("/p/shop", "vscode-remote://dev-container+1/workspace");
  assert.equal(b.addressOf("/p/shop"), "vscode-remote://dev-container+1/workspace");
  assert.equal(b.isSetUp, false);
  a.panes = "inPlace";
  assert.deepEqual([b.isSetUp, b.panes], [true, "inPlace"]);
  // As Collie wrote it up to 0.6, and then in 0.7 and 0.8.
  for (const [text, panes] of [["", "old"], ["middle", "old"], ["terminal below", "withoutChanges"]] as const) {
    fs.writeFileSync(at("shared", "set-up"), text);
    assert.deepEqual([b.isSetUp, b.panes], [true, panes]);
  }
  a.panes = "untouched";
  assert.equal(b.isSetUp, false);
});

test("one window gets the click on a Mac notification", () => {
  const [a, b] = [new Shared(at("shared4")), new Shared(at("shared4"))];
  assert.equal(a.takeClick(Date.now()), undefined);
  a.notified("first");
  a.notified("second");
  fs.writeFileSync(a.clicked, "");
  assert.equal(b.takeClick(Date.now()), "second");
  assert.equal(a.takeClick(Date.now()), undefined);
  fs.writeFileSync(a.clicked, "");
  assert.equal(a.takeClick(Date.now() + 60_000), undefined);
});

test("remembers who went into the archive and who came out, for a year", () => {
  const s = new Shared(at("shared3"));
  const now = Date.now();
  const chat = agent({ sessionId: "s-1" });
  const container = { id: "c1", user: "dev", folder: "/p/shop", mount: "/workspace" };
  assert.equal(nameOf(chat), nameOf({ ...chat, container }));
  assert.equal(s.moveOf("s-1"), undefined);
  for (const into of [true, false]) {
    s.move(nameOf(chat), { into, at: now });
    assert.deepEqual(s.moveOf("s-1"), { into, at: now });
  }
  const day = 24 * 3_600_000;
  s.tidy(now + 60 * day, {});
  assert.notEqual(s.moveOf("s-1"), undefined);
  s.tidy(now + 400 * day, {});
  assert.equal(s.moveOf("s-1"), undefined);
});

test("the last word in a chat is what someone said, not that someone opened it", () => {
  const file = at("words.jsonl");
  const said = (type: string, timestamp: string, more = {}) => JSON.stringify({ type, timestamp, ...more });
  const lines = [said("user", "2026-12-01T10:00:00Z"), said("assistant", "2026-12-01T10:01:00Z")];
  const last = () => new Date(lastWordIn(file)!).toISOString().slice(0, 16);
  write(file, lines.join("\n"));
  assert.equal(last(), "2026-12-01T10:01");
  lines.push(said("user", "2026-12-09T10:00:00Z", { isMeta: true }), said("attachment", "2026-12-09T10:00:00Z", { text: '"type":"user"'.repeat(20_000) }), '{"type":"mode"}');
  write(file, lines.join("\n"));
  assert.equal(last(), "2026-12-01T10:01");
  write(file, [...lines, said("user", "2026-12-10T08:00:00Z"), ""].join("\n"));
  assert.equal(last(), "2026-12-10T08:00");
  assert.equal(lastWordIn(at("nowhere.jsonl")), undefined);

  const opened = Date.parse("2026-12-12T12:00:00Z");
  const timeOf = (bucket: Bucket, transcript = file) => new Date(toRow("k", { agent: agent(), bucket, since: opened }, opened, transcript).at).toISOString().slice(0, 16);
  assert.deepEqual([timeOf("quiet"), timeOf("finished"), timeOf("quiet", at("nowhere.jsonl"))], ["2026-12-10T08:00", "2026-12-12T12:00", "2026-12-12T12:00"]);
});

test("windows that are gone don't count", () => {
  const s = new Shared(at("shared2"));
  s.writeWindow(win());
  s.writeWindow(win({ pid: 999_999_9 }));
  assert.deepEqual(s.windows(Date.now()).map((w) => w.pid), [process.pid]);
  assert.deepEqual(s.windows(Date.now() + 120_000), []);
});

test("the window in front speaks, else the first", () => {
  assert.equal(speaker([win({ pid: 9, focused: true }), win({ pid: 3 })])?.pid, 9);
  assert.equal(speaker([win({ pid: 9 }), win({ pid: 3 })])?.pid, 3);
  assert.equal(speaker([]), undefined);
});
