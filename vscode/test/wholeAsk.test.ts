import assert from "node:assert/strict";
import { test } from "node:test";
import { askOf } from "../src/asks.ts";
import { wholeOf } from "../src/wholeAsk.ts";

const of = (tool: string, input: Record<string, unknown>, isFileThere?: boolean) => wholeOf(askOf("s1", tool, input, "/code/shop-app"), isFileThere);

test("a command is there from its first to its last line, with all that goes with it", () => {
  const command = `cd api\n${"npm run check && ".repeat(40)}true\nrm -rf build`;
  assert.equal(askOf("s1", "Bash", { command }).isWhole, false);
  assert.deepEqual(of("Bash", { command, description: "Run all checks", timeout: 60_000, run_in_background: true }), {
    lead: "Claude wants to run this command:",
    about: "Run all checks",
    parts: [
      { look: "code", text: command },
      { look: "code", name: "With", text: "timeout: 60000\nrun_in_background: true" },
    ],
  });
  assert.equal(wholeOf({ ...askOf("s1", "Bash", { command: "ls" }), helper: "a1" }).lead, "One of Claude's helpers wants to run this command:");
});

test("signs that nobody sees, or that turn the text around, are written out", () => {
  assert.equal(of("Bash", { command: "echo \u202e1\u200b2\r\ntrue\u0007" }).parts[0]!.text, "echo \\u{202e}1\\u{200b}2\ntrue\\u{7}");
});

test("a change to a file shows what goes out and what comes in", () => {
  const input = { file_path: "/code/shop-app/src/cart.ts", old_string: "a\nb\nc\nd", new_string: "a\nB\nB2\nc\nd", replace_all: true };
  assert.deepEqual(of("Edit", input), {
    lead: "Claude wants to change src/cart.ts, in every place where it says this:",
    parts: [{ look: "changes", text: "  a\n- b\n+ B\n+ B2\n  c\n  d" }],
  });
  assert.equal(of("Edit", { ...input, replace_all: false }).lead, "Claude wants to change src/cart.ts:");
  const text = (old_string: string, new_string: string) => of("Edit", { file_path: "/x", old_string, new_string }).parts[0]!.text;
  assert.equal(text("", "new"), "+ new");
  assert.equal(text("old", ""), "- old");
  assert.equal(text("x\nx", "x\nx\nx"), "  x\n  x\n+ x");
});

test("a new file, and one that is there already", () => {
  const input = { file_path: "/code/shop-app/NOTES.md", content: "one\ntwo" };
  assert.deepEqual(of("Write", input), { lead: "Claude wants to write NOTES.md:", parts: [{ look: "code", text: "one\ntwo" }] });
  assert.equal(of("Write", input, true).lead, "Claude wants to replace all that is in NOTES.md with this:");
});

test("a plan, with what else a yes to it would allow", () => {
  const plan = "# Plan\n\n1. First";
  assert.deepEqual(of("ExitPlanMode", { plan, planFilePath: "/home/me/.claude/plans/x.md", allowedPrompts: [{ tool: "Bash", prompt: "run tests" }] }), {
    lead: "Claude has a plan and wants to start with it:",
    parts: [
      { look: "plan", text: plan },
      { look: "code", name: "With", text: `allowedPrompts: ${JSON.stringify([{ tool: "Bash", prompt: "run tests" }], null, 2)}` },
    ],
  });
  assert.deepEqual(of("ExitPlanMode", {}), { lead: "Claude wants to start with its plan, but didn't say what is in it.", parts: [] });
});

test("questions, with the choices", () => {
  const questions = [{ question: "Which one?", options: [{ label: "A", description: "the short one" }, { label: "B" }] }];
  assert.deepEqual(of("AskUserQuestion", { questions }), { lead: "Claude asks you something:", parts: [{ look: "words", name: "Which one?", text: "• A: the short one\n• B" }] });
});

test("anything else shows all that it was given", () => {
  assert.deepEqual(of("WebFetch", { url: "https://example.com/x", prompt: "Sum it up" }), {
    lead: "Claude wants to open this:",
    parts: [{ look: "code", text: "url: https://example.com/x\nprompt: Sum it up" }],
  });
  assert.deepEqual(of("Read", { file_path: "/etc/hosts" }).parts, [{ look: "code", text: "/etc/hosts" }]);
  assert.equal(of("mcp__Issues__addNote", { id: 1, text: "x" }).lead, "Claude wants to use addNote of Issues with this:");
  assert.deepEqual(of("mcp__Issues__list", {}), { lead: "Claude wants to use list of Issues with nothing else.", parts: [] });
});
