import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, test } from "node:test";
import { findClaude, listAgents, newestClaudeCode } from "../src/claude.ts";
import { hostOf, withDetails } from "../src/host.ts";
import { dirNameOf, isInside, isLabelOf, keeperOfNotes, listedAs, projectOf, repositoriesIn, titleOf, transcriptOf, useList } from "../src/projects.ts";
import { toRow } from "../src/rows.ts";
import { conversationIn, endingIn, isFromExtension, lastWordIn, newestFirst, titleIn } from "../src/transcripts.ts";
import { Shared, speaker, type Win } from "../src/shared.ts";
import { chain, whereIs } from "../src/where.ts";
import { nameOf, type Agent } from "../src/agents.ts";
import type { Bucket } from "../src/ledger.ts";

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "collie-test-")));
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

test("a folder on the list is a project of its own, with all that is in it", () => {
  for (const dir of ["all/.git", "all/kid/src", "all/shop/.git", "plain/sub"]) fs.mkdirSync(at("list", dir), { recursive: true });
  const [all, kid, plain] = ["all", "kid", "plain"].map((n) => at("list", n === "kid" ? "all/kid" : n)) as [string, string, string];
  const rootsOf = (...dirs: string[]) => dirs.map((d) => projectOf(d).root);
  assert.deepEqual(rootsOf(kid, path.join(kid, "src"), path.join(plain, "sub")), [all, all, path.join(plain, "sub")]);
  useList([all, kid, plain]);
  assert.deepEqual(rootsOf(kid, path.join(kid, "src"), path.join(plain, "sub"), all, path.join(all, "shop")), [kid, kid, plain, all, path.join(all, "shop")]);
  assert.equal(keeperOfNotes(kid).root, all, "Claude Code only goes by git");
  assert.deepEqual([all, plain].map((r) => keeperOfNotes(r).root), [all, plain]);
  useList([all]);
  assert.deepEqual(rootsOf(kid), [all], "taken off the list again");
  useList([]);
});

test("a project on the list by a link has the chats of the real folder, which is where Claude Code says they are", () => {
  fs.mkdirSync(at("real/store/.git/worktrees/fix"), { recursive: true });
  fs.symlinkSync(at("real/store"), at("linked"));
  write(at("store-fix/.git"), `gitdir: ${at("real/store/.git/worktrees/fix")}\n`);
  useList([at("linked")]);
  assert.deepEqual(projectOf(at("real/store/src")), { root: at("linked"), name: "linked" });
  assert.deepEqual(projectOf(at("linked")), { root: at("linked"), name: "linked" });
  assert.deepEqual(projectOf(at("store-fix")), { root: at("linked"), name: "linked", worktree: "store-fix" });
  assert.deepEqual(projectOf(at("real/store/.claude/worktrees/blue-fox")), { root: at("linked"), name: "linked", worktree: "blue-fox" });
  assert.equal(listedAs(dirNameOf(at("real/store"))), at("linked"));
  useList([]);
});

test("projects with the same name also have that of the folder around them, as far up as it takes", () => {
  const namesFor = (...roots: string[]) => {
    useList(roots);
    return roots.map((r) => projectOf(r).name);
  };
  assert.deepEqual(namesFor("/p/shop", "/old/shop", "/p/api"), ["p/shop", "old/shop", "api"]);
  assert.deepEqual(namesFor("/a/x/shop", "/b/x/shop", "/c/shop"), ["a/x/shop", "b/x/shop", "c/shop"]);
  assert.deepEqual(namesFor("/shop", "/p/shop"), ["shop", "p/shop"]);
  assert.deepEqual(namesFor("/p/shop"), ["shop"]);
  useList([]);
});

test("a folder that can't be read doesn't stop anything", () => {
  fs.symlinkSync(at("loop"), at("loop"));
  assert.equal(projectOf(at("loop")).root, at("loop"));
  useList([at("loop")]);
  assert.equal(projectOf(at("loop")).root, at("loop"));
  useList([]);
});

test("on a Mac, an umlaut is the same whichever way it is written", (t) => {
  const [one, two] = [at("Übung").normalize("NFC"), at("Übung").normalize("NFD")];
  const real = Object.getOwnPropertyDescriptor(process, "platform")!;
  t.after(() => Object.defineProperty(process, "platform", real));
  const be = (platform: string) => Object.defineProperty(process, "platform", { ...real, value: platform });
  be("linux");
  assert.notEqual(dirNameOf(one), dirNameOf(two), "elsewhere, these are two folders");
  be("darwin");
  assert.equal(dirNameOf(one), dirNameOf(two));
  useList([two]);
  assert.equal(projectOf(one).root, two);
  useList([]);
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
  for (const more of ["", "-quiet-river"]) assert.equal(titleOf(a("s9", `Local session (from a project)${more}`), transcriptOf(a("s9"), at("cfg"))), "Fix the login page");
  const titled = (text: string) => titleIn(write(at("asked.jsonl"), entry([{ type: "text", text }])));
  assert.equal(titled(`@"/tmp/a b.png" <system-note>Hidden</system-note>\n<chat from="phone">\n <message id="1">Tidy up\nplease</message></chat>`), "Tidy up");
  assert.equal(titled("<command-name>/clear</command-name>"), "");
  assert.equal(titled("<task-notification>\n<task-id>a1</task-id>\n<summary>A helper is done</summary>\n</task-notification>"), "", "Claude Code says that, not the person");
  assert.equal(titled("<ide_opened_file>x</ide_opened_file>"), "");
});

test("a chat that begins with an answer is called by what the person says, not by what they answer to", () => {
  const titled = (text: string, ...more: string[]) => titleIn(write(at("answer.jsonl"), [JSON.stringify({ type: "user", message: { content: text } }), ...more].join("\n")));
  const said = (text: string) => {
    titled(text);
    return conversationIn(at("answer.jsonl")).map((s) => s.text);
  };
  // As the Claude app passes it on.
  const passedOn = (text: string) => `<chat from="phone">\n<message id="1">${text}</message>\n</chat>`;
  const one = passedOn("&lt;!-- reply 1 --&gt;\n&gt; Shall I add a &lt;b&gt; tag &amp;amp; a test?\n&gt;\n&gt; Or later\n\nyes, but don&#39;t touch the prices\nthanks");
  assert.equal(titled(one), "yes, but don't touch the prices");
  assert.deepEqual(said(one), ["> Shall I add a <b> tag &amp; a test?\n>\n> Or later\nyes, but don't touch the prices\nthanks"]);
  const two = passedOn("&lt;!-- reply 1 --&gt;\n&gt; The cart?\n\nfix it\n\n&lt;!-- reply 2 --&gt;\n&gt; The login?\n\nlater");
  assert.equal(titled(two), "fix it");
  assert.deepEqual(said(two), ["> The cart?\nfix it\n> The login?\nlater"]);
  assert.equal(titled(passedOn("&lt;!-- reply --&gt;\n&gt; The cart?\n\nfix it")), "fix it");
  assert.equal(titled(passedOn("&lt;!-- reply 1 --&gt;\n&gt; The cart is empty\n")), "The cart is empty", "there is nothing better");
  // Without tags around it, or as it was written.
  assert.equal(titled("&lt;!-- reply 1 --&gt;\n&gt; The cart?\n\ndon&#39;t"), "don't");
  assert.equal(titled("<!-- reply 1 -->\n> The cart?\n\nfix it"), "fix it");
  assert.equal(titled("Why does &lt;b&gt; show up here?"), "Why does &lt;b&gt; show up here?", "the person wrote it like that");
  // Someone took that for the title.
  for (const customTitle of ["&lt;!-- reply 1 --&gt;", "Local session (from a project)"]) assert.equal(titled("<!-- reply 1 -->\n> The cart?\n\nfix it", JSON.stringify({ type: "custom-title", customTitle })), "fix it");
  assert.equal(titleOf(agent({ sessionId: "answer", name: "&lt;!-- reply 1 --&gt;" }), at("answer.jsonl")), "fix it");
});

test("a chat that is only a command is called by it, once Claude has done something with it", () => {
  const said = (name: string, args: string) => JSON.stringify({ type: "user", message: { content: `<command-message>x</command-message>\n<command-name>${name}</command-name>\n<command-args>${args}</command-args>` } });
  const answer = JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: "Fine." }] } });
  const titled = (...lines: string[]) => titleIn(write(at("command.jsonl"), lines.join("\n")));
  assert.equal(titled(said("/checkup", "the prices"), answer), "/checkup the prices");
  assert.equal(titled(said("/checkup", ""), answer, "{}"), "/checkup");
  assert.equal(titled(said("/model", "")), "");
  assert.equal(titled(said("/clear", ""), JSON.stringify({ type: "user", message: { content: "Fix it" } }), answer), "Fix it");
});

test("finds out about a chat that begins with a big picture", () => {
  const from = (entrypoint: string, content: unknown = "Go on") => JSON.stringify({ type: "user", timestamp: "2026-01-02T03:04:05Z", message: { content }, entrypoint });
  const picture = [{ type: "image", source: { data: "x".repeat(600_000) } }, { type: "text", text: "What is wrong here?" }];
  const other = JSON.stringify({ type: "mode", text: "x".repeat(200_000) });
  const file = (name: string, ...lines: string[]) => write(at("pictures", name), lines.join("\n"));
  assert.equal(isFromExtension(file("a.jsonl", from("claude-vscode", picture))), true);
  assert.equal(isFromExtension(file("b.jsonl", from("claude-vscode", picture), other)), true);
  assert.equal(titleIn(at("pictures/b.jsonl")), "What is wrong here?");
  assert.equal(isFromExtension(file("c.jsonl", from("cli", picture), other)), false);
  assert.equal(isFromExtension(file("d.jsonl", from("cli"), other, from("claude-vscode"))), true, "it went on there");
  assert.equal(isFromExtension(file("e.jsonl", from("claude-vscode"), other, from("cli"))), true, "it began there");
  assert.equal(isFromExtension(at("nowhere.jsonl")), false);
});

test("the last line that someone said tells how the last turn ended", () => {
  const line = (type: string, message: object, more = {}) => JSON.stringify({ type, timestamp: "2026-01-02T03:04:05Z", message, ...more });
  const text = (t: string) => ({ content: [{ type: "text", text: t }] });
  const outcome = (...lines: string[]) => endingIn(write(at("ending.jsonl"), [line("user", text("Fix it")), ...lines, line("user", text("Go on"), { isMeta: true }), '{"type":"mode"}', ""].join("\n")))?.outcome;
  assert.equal(outcome(), "open");
  assert.equal(outcome(line("assistant", { ...text("Done."), stop_reason: "end_turn" })), "done");
  assert.equal(outcome(line("assistant", { ...text("Let me look."), stop_reason: "tool_use" })), "open");
  assert.equal(outcome(line("assistant", { stop_reason: "tool_use" }), line("user", { content: [{ type: "tool_result", content: "ok" }] })), "open");
  assert.equal(outcome(line("assistant", { ...text("API Error"), stop_reason: "stop_sequence" }, { isApiErrorMessage: true })), "failed");
  for (const how of ["", " for tool use"]) assert.equal(outcome(line("user", text(`[Request interrupted by user${how}]`))), "stopped");
  assert.equal(endingIn(at("nowhere.jsonl")), undefined);
});

test("the chat in which something was said last comes first, not the one that was opened last", () => {
  const day = (n: number) => new Date(Date.UTC(2026, 0, n));
  const chat = (name: string, said: number, written: number) => {
    const file = write(at("order", name), JSON.stringify({ type: "user", timestamp: day(said).toISOString(), message: {} }));
    fs.utimesSync(file, day(written), day(written));
    return file;
  };
  const [a, b, c, d] = [chat("a", 3, 3), chat("b", 1, 9), chat("c", 5, 6), chat("d", 2, 2)] as const;
  assert.deepEqual([...newestFirst([a, b, c, d])], [c, a, d, b]);
  assert.deepEqual([...newestFirst([a, b, c, d], b)], [b, c, a, d]);
  assert.deepEqual([...newestFirst([a, b], d)], [a, b]);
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
  assert.deepEqual(withDetails(agent(), { entrypoint: "cli", statusUpdatedAt: 5 }), agent({ entrypoint: "cli", statusAt: 5 }));
  assert.deepEqual(withDetails(agent(), { entrypoint: 1 }), agent());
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
  const where = (a: Agent, up: number[] | undefined) => whereIs(a, up, me, [me, other]).in;
  assert.equal(where(agent({ kind: "background", id: "ab" }), []), "background");
  assert.equal(where(agent(), [40, 31, 5, 1]), "terminal");
  assert.equal(where(agent(), [40, 20, 1]), "chat");
  assert.equal(where(agent(), [40, 50, 1]), "window");
  assert.equal(where(agent(), [40, 61, 1]), "window");
  assert.equal(where(agent(), [40, 1]), "outside");
  assert.equal(where(agent(), undefined), "outside");
});

test("a chat in a container is in Collie's window if only that can be, and docker needn't answer for it", () => {
  const container = { id: "c1", user: "dev", folder: at("shop"), mount: "/workspace" };
  const collies = win({ pid: 20, isCollies: true });
  const inside = win({ pid: 50, place: at("shop") });
  const where = (a: Agent, up: number[] | undefined, all = [collies]) => whereIs({ ...a, container }, up, collies, all).in;
  assert.equal(where(agent(), [40]), "chat");
  assert.equal(where(agent({ entrypoint: "claude-vscode" }), undefined), "chat");
  assert.equal(where(agent(), undefined, [collies, inside]), "container");
  assert.equal(where(agent(), [40, 9, 1], [collies, inside]), "window");
  // `docker exec -it … claude` has nothing above it either.
  assert.equal(where(agent({ entrypoint: "cli" }), [40]), "container");
  assert.equal(where(agent({ entrypoint: "cli" }), undefined), "container");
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

  a.markSeen("k", { at: 7, isDone: false });
  assert.deepEqual(b.seen("k"), { at: 7, isDone: false });
  a.markSeen("k", { at: 8, isDone: true });
  assert.deepEqual(b.seen("k"), { at: 8, isDone: true });
  b.tidy(Date.now(), {});
  assert.equal(a.seen("k"), undefined);

  let ran = 0;
  await a.locked(async () => {
    ran++;
    await b.locked(async () => void ran++);
  });
  await b.locked(async () => void ran++);
  assert.equal(ran, 2);
  for (const [pid, count] of [[process.pid, 2], [9_999_999, 3]] as const) {
    fs.writeFileSync(at("shared", "poll.lock"), String(pid));
    await b.locked(async () => void ran++);
    assert.equal(ran, count, "a window that is gone doesn't hold up the others");
  }
  // Collie 0.9.2 didn't write down whose lock it is, and may have been stopped by an update.
  for (const [age, count] of [[5, 3], [12, 4]] as const) {
    fs.writeFileSync(at("shared", "poll.lock"), "");
    fs.utimesSync(at("shared", "poll.lock"), Date.now() / 1000 - age, Date.now() / 1000 - age);
    await b.locked(async () => void ran++);
    assert.equal(ran, count);
  }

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
  const long = Date.now() - 60_000;
  for (const key of ["first", "second", "first"]) a.notified(key, long);
  fs.writeFileSync(a.clicked, "");
  assert.deepEqual(b.takeClick(Date.now()), ["second", "first"]);
  assert.equal(a.takeClick(Date.now()), undefined);
  fs.writeFileSync(a.clicked, "");
  assert.equal(a.takeClick(Date.now() + 60_000), undefined);
});

test("every window knows which notifications may still be on the Mac", () => {
  const [a, b] = [new Shared(at("shared-told")), new Shared(at("shared-told"))];
  assert.deepEqual(a.told, []);
  a.told = [{ key: "one", since: 10 }, { key: "two", since: 20 }, { key: "one", since: 30 }];
  assert.deepEqual(b.told, [{ key: "one", since: 30 }, { key: "two", since: 20 }], "a newer one takes the place of the last one about a chat");
  b.told = [];
  assert.deepEqual(a.told, []);
  assert.equal(fs.existsSync(path.join(a.dir, "told")), false);
  // What an older Collie left there is looked for once, by one window.
  assert.equal(a.hasOldNotifications(), true);
  assert.equal(b.hasOldNotifications(), false);
  a.clear(); // someone starts over
  assert.equal(b.hasOldNotifications(), true);
});

test("a click right after a notification is about that one", () => {
  const s = new Shared(at("shared5"));
  fs.writeFileSync(path.join(s.dir, "notified"), "from-before"); // up to 0.22.0 without a time
  s.notified("old one", Date.now() - 60_000);
  const click = () => {
    fs.writeFileSync(s.clicked, "");
    return s.takeClick(Date.now());
  };
  assert.deepEqual(click(), ["from-before", "old one"]);
  s.notified("new", Date.now() - 2_000);
  assert.deepEqual(click(), ["new"]);
  s.notified("newer", Date.now());
  assert.deepEqual(click(), ["new", "newer"], "it can be either");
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
  const timeOf = (bucket: Bucket, transcript = file) => new Date(toRow("k", { agent: agent(), bucket, since: opened }, { at: opened, isDone: false }, transcript).at).toISOString().slice(0, 16);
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
