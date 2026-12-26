import assert from "node:assert/strict";
import { test } from "node:test";
import { readHook } from "../src/asks.ts";
import { readSaid } from "../src/said.ts";

const time = (second: number) => new Date(Date.UTC(2026, 11, 22, 9, 0, second)).toISOString();
const use = (second: number, id: string, name: string, input: object) => JSON.stringify({ type: "assistant", timestamp: time(second), message: { content: [{ type: "tool_use", id, name, input }] } });
const result = (second: number, id: string, content: string, more: object = {}, isError = false) => JSON.stringify({ type: "user", timestamp: time(second), message: { content: [{ type: "tool_result", tool_use_id: id, content, ...(isError ? { is_error: true } : {}) }] }, ...more });
const seenAt = Date.parse(time(3));

test("finds out what the person said in the chat", () => {
  const run = use(1, "a", "Bash", { command: "npm test" });
  assert.deepEqual(readSaid([run, result(9, "a", "ok")], "npm test", seenAt), { isYes: true });
  assert.deepEqual(readSaid([run, JSON.stringify({ type: "call-started", timestamp: time(5), toolUseId: "a" })], "npm test", seenAt), { isYes: true }, "it still runs");
  assert.deepEqual(readSaid([run, result(9, "a", "The user doesn't want to proceed with this tool use. The tool use was rejected", {}, true)], "npm test", seenAt), { isYes: false });
  assert.deepEqual(readSaid([run, result(9, "a", "Exit code 1", {}, true)], "npm test", seenAt), { isYes: true });
  assert.equal(readSaid([run], "npm test", seenAt), undefined);
  assert.equal(readSaid([use(1, "b", "Bash", { command: "ls" }), result(2, "b", "ok")], "npm test", seenAt), undefined, "another command");
  const ask = use(1, "q", "AskUserQuestion", { questions: [{ question: "Which one?", options: [] }] });
  assert.deepEqual(readSaid([ask, result(9, "q", "Your questions have been answered", { toolUseResult: { answers: { "Which one?": "The first" } } })], "Which one?", seenAt), { isYes: true, answer: "The first" });
});

test("takes over what Claude Code suggests to allow", () => {
  const hook = (permission_suggestions: unknown) => readHook(JSON.stringify({ session_id: "s", tool_name: "Bash", tool_input: { command: "npm test" }, permission_suggestions }));
  const rule = { type: "addRules", rules: [{ toolName: "Bash", ruleContent: "npm test *" }], behavior: "allow", destination: "localSettings" };
  assert.deepEqual(hook([rule])!.rules, ["Bash(npm test *)"]);
  assert.equal(hook([{ ...rule, destination: "session" }, { type: "setMode", mode: "acceptEdits", destination: "session" }])!.rules, undefined);
  assert.equal(hook(undefined)!.rules, undefined);
});
