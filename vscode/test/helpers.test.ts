import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { test } from "node:test";
import type { Agent } from "../src/agents.ts";
import { helpersOf } from "../src/helpers.ts";

const T = Date.parse("2027-01-01T15:00:00.000Z");
const MIN = 60_000;
const at = (min: number) => new Date(T + min * MIN).toISOString();

// As Claude Code 2.1.358 writes it down
const line = (min: number, type: string, content: unknown) => JSON.stringify({ parentUuid: null, isSidechain: true, agentId: "a", type, message: { role: type, content }, uuid: "u", timestamp: at(min), userType: "external" });
const blob = JSON.stringify({ type: "api-request-blob", message: { content: [{ type: "text", text: "no time here" }] } });
const about = (description: string, more: object = {}) => ({ agentType: "general-purpose", isBuiltIn: true, description, toolUseId: "toolu_1", spawnDepth: 1, requestShape: "background", ...more });
const stopped = (min: number) => line(min, "user", [{ type: "text", text: "[Request interrupted by user for tool use]" }]);

/** Runs `look` with a folder of Claude Code's in which `write` puts a helper of the chat s1. */
async function withChat(look: (write: (id: string, about: object, ...lines: string[]) => void, says: (min: number, more?: Partial<Agent>) => Promise<string[]>, dir: string) => Promise<void>): Promise<void> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "collie-helpers-"));
  const before = process.env.CLAUDE_CONFIG_DIR;
  process.env.CLAUDE_CONFIG_DIR = dir;
  const folder = path.join(dir, "projects", "-code-app", "s1", "subagents");
  fs.mkdirSync(folder, { recursive: true });
  const write = (id: string, about: object, ...lines: string[]) => {
    fs.writeFileSync(path.join(folder, `agent-${id}.meta.json`), JSON.stringify(about));
    fs.writeFileSync(path.join(folder, `agent-${id}.jsonl`), lines.map((l) => `${l}\n`).join(""));
  };
  const agent: Agent = { cwd: "/code/app", kind: "interactive", startedAt: T - MIN, pid: 7, sessionId: "s1", status: "busy" };
  try {
    await look(write, async (min, more = {}) => (await helpersOf({ ...agent, ...more }, T + min * MIN)).map((t) => t.says), dir);
  } finally {
    if (before === undefined) delete process.env.CLAUDE_CONFIG_DIR;
    else process.env.CLAUDE_CONFIG_DIR = before;
    fs.rmSync(dir, { recursive: true });
  }
}

test("a helper is there until it is finished, and again when the chat sends it on", () =>
  withChat(async (write, says) => {
    assert.deepEqual(await says(1), [], "the chat has none");
    write("a2", about("Review: what it left behind"), line(0.2, "user", "Look at it"), blob);
    write("a9", about("Review: does it work"), line(0.1, "user", "Try it"), line(0.3, "assistant", [{ type: "tool_use", name: "Bash" }]));
    write("a1", about("Count them", { spawnDepth: 2, parentAgentId: "a2", requestShape: "foreground" }), line(0.4, "user", "How many?"));
    assert.deepEqual(await says(1), ["Review: does it work", "Review: what it left behind", "Count them"], "the first one first, and a helper's own helper too");
    write("a9", about("Review: does it work", { finished: true }), line(0.1, "user", "Try it"), line(2, "assistant", [{ type: "text", text: "It works." }]));
    assert.deepEqual(await says(3), ["Review: what it left behind", "Count them"]);
    write("a9", about("Review: does it work"), line(0.1, "user", "Try it"), line(2, "assistant", [{ type: "text", text: "It works." }]), line(4, "user", "Look again"));
    assert.deepEqual(await says(5), ["Review: does it work", "Review: what it left behind", "Count them"]);
  }));

test("what someone stopped is gone, and so is what ended with VS Code", () =>
  withChat(async (write, says) => {
    write("a1", about("Look into it"), line(0, "user", "Look"), stopped(1));
    assert.deepEqual(await says(2), [], "it never says that it is finished");
    write("a1", about("Look into it"), line(0, "user", "Look"), stopped(1), line(2, "user", "Go on after all"));
    assert.deepEqual(await says(3), ["Look into it"]);
    write("a1", about("Look into it"), line(0, "user", "[Request interrupted by user]"));
    assert.deepEqual(await says(3), ["Look into it"], "only what it was asked");
    assert.deepEqual(await says(3, { startedAt: T + MIN }), [], "the chat was opened again after that");
    assert.deepEqual(await says(119), ["Look into it"]);
    assert.deepEqual(await says(121), [], "it has said nothing for two hours");
  }));

test("only the chat's own helpers count, each once", () =>
  withChat(async (write, says, dir) => {
    write("a1", about("Look into it\nand more"), line(0, "user", "Look"));
    write("acompact-1", { agentType: "compact" }, line(0, "user", "Sum it up"));
    write("a3", { agentType: "general-purpose", toolUseId: "toolu_3" }, line(1, "user", "Look"));
    fs.writeFileSync(path.join(dir, "projects", "-code-app", "s1", "subagents", "agent-a4.meta.json"), JSON.stringify(about("It has written nothing yet")));
    fs.writeFileSync(path.join(dir, "projects", "-code-app", "s1", "subagents", "agent-a5.meta.json"), "{");
    fs.symlinkSync(path.join(dir, "projects", "-code-app"), path.join(dir, "projects", "-collie-window"));
    assert.deepEqual(await says(2), ["Look into it", "a helper"]);
    assert.deepEqual(await says(2, { sessionId: "s2" }), []);
    assert.deepEqual(await says(2, { sessionId: "../s1" }), []);
    assert.deepEqual(await says(2, { sessionId: undefined }), []);
  }));
