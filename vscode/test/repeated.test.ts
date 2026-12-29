import assert from "node:assert/strict";
import { test } from "node:test";
import { wordsOf } from "../src/ownWords.ts";
import { checkFixingText, checkMakingText, lessonsText, readLessons, ruleText, toRead, type Lesson, type Message, type Rules } from "../src/repeated.ts";

const DAY = 24 * 60 * 60_000;
const now = Date.parse("2026-12-20T12:00:00Z");
const said = (text: string, daysAgo: number, root = "/p/shop"): Message => ({ root, session: `s${daysAgo}`, at: now - daysAgo * DAY, text });
const messages = [said("Add gift cards", 9), said("did you open it? it looks broken", 8), said("hm, did you even open the page", 5, "/p/portal"), said("no new file for that please", 3), said("why a new file again", 1)];
const rules: Rules[] = [{ root: "/p/shop", project: "shop", file: "CLAUDE.md", text: "# Rules\n\n- Don't add a **new file** when an old one will do.\n- Prices are in cents.\n" }];
const answer = {
  lessons: [
    { messages: [2, 3, 3], said: "did you open it?", rule: "Open the page before you say that it is done.", becomes: "Claude opens the page before it says that it's done.", fits: "check" },
    { messages: [4, 5], said: "never make files", rule: "Don't make new files.", becomes: "Claude changes the files that are there.", fits: "rule", there: { project: "shop", line: "- Don't add a new file when an old one will do." } },
    { messages: [1], said: "Add gift cards", rule: "x", becomes: "y", fits: "rule" },
    { messages: [1, 99], said: "Add gift cards", rule: "x", becomes: "y", fits: "rule" },
  ],
};

test("Collie counts and quotes itself, whatever Claude says about it", () => {
  const found = readLessons(answer, messages, rules, [], now)!;
  assert.deepEqual([...found.keys()], ["did-you-open-it", "why-a-new-file-again"]);
  const [open, file] = [...found.values()] as [Lesson, Lesson];
  assert.deepEqual([open.times.length, open.said, open.fits, open.there], [2, "did you open it?", "check", undefined]);
  assert.equal(file.said, "why a new file again");
  assert.deepEqual(file.there, { root: "/p/shop", file: "CLAUDE.md", line: "Don't add a new file when an old one will do." });
});

test("a rule that nobody finds in the project's file isn't there", () => {
  const [, second] = answer.lessons;
  const found = readLessons({ lessons: [{ ...second, there: { project: "shop", line: "Make few files." } }] }, messages, rules, [], now)!;
  assert.equal([...found.values()][0]!.there, undefined);
});

test("a lesson keeps its name, and what the person decided stays", () => {
  const [[id, lesson]] = [...readLessons(answer, messages, rules, [], now)!] as [[string, Lesson]];
  const made: Lesson = { ...lesson, made: { how: "check", at: now - 6 * DAY, isShared: true, chats: {}, again: [], stops: [] } };
  const known: [string, Lesson][] = [[id, made], ["no-emojis", { ...lesson, noAt: now }], ["old", lesson]];
  const found = readLessons({ lessons: [{ ...answer.lessons[1], id: "old" }], again: [{ id, messages: [2, 3] }] }, messages, rules, known, now)!;
  assert.deepEqual([...found.keys()].sort(), [id, "no-emojis", "old"].sort());
  // What was said before the check was there doesn't count.
  assert.deepEqual(found.get(id)!.made!.again.map((m) => m.text), ["hm, did you even open the page"]);
  assert.equal(readLessons({ lessons: "none" }, messages, rules, known, now), undefined);
});

test("knows a lesson again when Claude doesn't say which one it is", () => {
  const [open, file] = [...readLessons(answer, messages, rules, [], now)!] as [[string, Lesson], [string, Lesson]];
  const later = [...messages, said("did you open that one", 0)];
  const made: Lesson = { ...open[1], made: { how: "rule", at: now - DAY / 2, isShared: true, chats: {}, again: [], stops: [] } };
  const known: [string, Lesson][] = [[open[0], made], [file[0], { ...file[1], noAt: now }]];
  const more = { lessons: [{ ...answer.lessons[0], messages: [2, 3, 6] }, answer.lessons[1]] };
  const found = readLessons(more, later, rules, known, now)!;
  assert.deepEqual([...found.keys()], [open[0], file[0]]);
  assert.deepEqual(found.get(open[0])!.made!.again.map((m) => m.text), ["did you open that one"]);
  assert.ok(found.get(file[0])!.noAt);
  assert.deepEqual([...readLessons(more, later, rules, [["old", open[1]]], now)!.keys()], ["old", file[0]]);
});

test("Claude gets the newest messages, and each only once", () => {
  assert.equal(toRead([...messages, { ...messages[1]!, session: "copy" }]).length, messages.length);
  const many = Array.from({ length: 1000 }, (_, i) => said("x".repeat(500), 1000 - i));
  const some = toRead(many);
  assert.ok(some.length > 100 && some.length < 200);
  assert.equal(some.at(-1), many.at(-1));
});

test("says what is a rule already, and what the person doesn't want", () => {
  const lesson = [...readLessons(answer, messages, rules, [], now)!.values()][0]!;
  const known: [string, Lesson][] = [["a", lesson], ["b", { ...lesson, noAt: now }], ["c", { ...lesson, made: { how: "rule", at: now - DAY, isShared: true, chats: {}, again: [], stops: [] } }]];
  const text = lessonsText([{ ...messages[1]!, why: "long" }, ...messages.slice(2)], (root) => root.slice(3), rules, known);
  assert.match(text, /^1\. \[shop, 12 Dec, sent the work back because it was too long\] did you open it\?/m);
  assert.match(text, /Known ones:\n- a: Open/);
  assert.match(text, /doesn't want these, so leave them out:\n- b: Open/);
  assert.match(text, /- c \[19 Dec\]: Open/);
  assert.match(text, /rules that shop already has, in CLAUDE\.md:\n<rules>\n# Rules/);
});

test("a rule for the person alone stays out of git", () => {
  const lesson = [...readLessons(answer, messages, rules, [], now)!.values()][0]!;
  assert.doesNotMatch(ruleText(lesson, true), /git/);
  assert.match(ruleText(lesson, false), /CLAUDE\.local\.md .*\n\n.*\n\n.*only for me.*info\/exclude/);
  assert.match(checkMakingText("open-it", lesson, true), /begins with “\[check: open-it\]”.*\.claude\/settings\.json/s);
  assert.match(checkFixingText("open-it", { ...lesson, made: { how: "check", at: 0, isShared: true, chats: {}, again: messages.slice(2, 3), stops: [] } }), /all the same:\n- “hm, did you even open the page”/);
});

const line = (more: object) => JSON.stringify({ type: "user", timestamp: new Date(now).toISOString(), entrypoint: "claude-vscode", message: { role: "user", content: "too long" }, ...more });
const back = (content: string) => ({ message: { role: "user", content: [{ type: "tool_result", tool_use_id: "t", is_error: true, content }] } });

test("only what the person typed counts as theirs", () => {
  assert.deepEqual(wordsOf(line({}), false), { text: "too long", at: now });
  assert.deepEqual(wordsOf(line({ origin: { kind: "human" } }), false), { text: "too long", at: now });
  assert.deepEqual(wordsOf(line({ message: { content: "<!-- reply 1 -->\n> Is that all right?\n\ntoo long" } }), false), { text: "too long", at: now }, "without what they answer to");
  assert.equal(wordsOf(line({ origin: { kind: "task-notification" } }), false), undefined);
  assert.equal(wordsOf(line({ isMeta: true }), false), undefined);
  assert.equal(wordsOf(line({ entrypoint: "sdk-cli" }), false), undefined);
  assert.deepEqual(wordsOf(line({ entrypoint: "sdk-cli" }), true), { text: "too long", at: now });
  assert.equal(wordsOf(line(back("too long")), false), undefined);
  assert.equal(wordsOf("{", false), undefined);
});

// As Claude Code 2.1.358 writes it.
test("counts how often a check stopped Claude", () => {
  assert.deepEqual(wordsOf(line(back('PreToolUse:Write hook error: ["$CLAUDE_PROJECT_DIR"/.claude/hooks/a.sh]: [check: no-new-file] Change the old one.\n')), false), { check: "no-new-file", at: now });
  assert.deepEqual(wordsOf(line({ isMeta: true, message: { role: "user", content: "Stop hook feedback:\n[a.sh]: [check: open-it] Open it first.\n" } }), false), { check: "open-it", at: now });
  // The chat that writes the check has its name in it too.
  assert.equal(wordsOf(line(back("echo '[check: open-it]' >&2")), false), undefined);
});
