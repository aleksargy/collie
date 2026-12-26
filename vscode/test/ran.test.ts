import assert from "node:assert/strict";
import { test } from "node:test";
import { kindOf, partsOf, readRan } from "../src/ran.ts";

test("knows a check by its command, whatever stands before it", () => {
  const kinds = {
    tests: ["npm test", "npm run test:unit -- --watch=false", "CI=1 npx vitest run", "uv run pytest -q tests/a.py", "python3 -m pytest", "docker compose exec -T web pytest", "timeout 60 go test ./...", "node --test test/*.test.ts", ".venv/bin/pytest", "bash scripts/test.sh", "make test", "npx playwright test"],
    types: ["npx tsc --noEmit", "uv run mypy src", "npm run typecheck", "pnpm type-check"],
    lint: ["ruff check .", "ruff .", "npm run lint", "npx eslint src", "ruff format --check ."],
    build: ["npm run build", "next build"],
    checks: ["scripts/check.sh", "npm run check", "pre-commit run --all-files", "make check"],
  }; // prettier-ignore
  for (const [kind, commands] of Object.entries(kinds)) for (const c of commands) assert.equal(kindOf(c), kind, c);
  for (const c of ["grep -r pytest .", "pip install pytest", "cat jest.config.js", "ruff format .", "git commit -m 'npm test'", "npm install", "ls tests", "pytest --collect-only", "npm run dev", "vim test.sh"]) assert.equal(kindOf(c), undefined, c);
});

test("takes a command apart, but not what is in quotes", () => {
  assert.deepEqual(partsOf(`cd a && npm test 2>&1 | tail -5; echo "x; npm test"`).map((p) => [p.text, p.then]), [["cd a", "&&"], ["npm test 2>&1", "|"], ["tail -5", ";"], [`echo "x; npm test"`, ""]]);
  assert.deepEqual(partsOf("cat > a.sh <<'EOF'\nnpm test\nEOF\nls").map((p) => p.text), ["cat > a.sh", "ls"]);
  assert.deepEqual(partsOf(`git commit -m "it's done && npm test"`).length, 1);
});

let nextId = 0;
/** The shapes that Claude Code 2.1.358 wrote. */
function ran(command: string, output: string, more: { isError?: boolean; input?: object } = {}): string[] {
  const id = `toolu_${nextId++}`;
  return [
    JSON.stringify({ type: "assistant", timestamp: "2026-12-26T10:00:00.000Z", message: { content: [{ type: "tool_use", id, name: "Bash", input: { command, ...more.input } }] } }),
    JSON.stringify({ type: "user", message: { content: [{ tool_use_id: id, type: "tool_result", content: output, is_error: more.isError ?? false }] } }),
  ];
}
const resultOf = (...of: Parameters<typeof ran>) => readRan(ran(...of)).map((r) => r.isOk);

test("says how a check went, and only when that is certain", () => {
  assert.deepEqual(resultOf("npm test", "whatever"), [true]);
  assert.deepEqual(resultOf("npm test", "Exit code 1\n2 failed", { isError: true }), [false]);
  assert.deepEqual(resultOf("npm test 2>&1 | tail -5", "Tests  2 failed | 31 passed (33)"), [false], "the end of a pipe says nothing about its beginning");
  assert.deepEqual(resultOf("npm test 2>&1 | tail -5", "Tests  33 passed (33)"), [true]);
  assert.deepEqual(resultOf("npm test 2>&1 | tail -5", "ℹ duration_ms 200"), [undefined]);
  assert.deepEqual(resultOf("node --test | tail -8", "ℹ pass 12\nℹ fail 0\nℹ cancelled 0"), [true]);
  assert.deepEqual(resultOf("node --test | tail -8", "ℹ pass 12\nℹ fail 2"), [false]);
  assert.deepEqual(resultOf("npm run lint; npm test", "Exit code 1\n3 failed", { isError: true }), [false, false]);
  assert.deepEqual(resultOf("npm test && git push", "Exit code 1\nrejected", { isError: true }), [undefined], "the second one may have failed");
  assert.deepEqual(resultOf("npm run lint && npm test", "33 passed"), [true, true]);
  assert.deepEqual(resultOf("set -o pipefail; npm test | tail -1", "ok"), [true]);
  assert.deepEqual(resultOf("pytest -k nothing", "Exit code 5\nno tests ran in 0.01s", { isError: true }), [undefined]);
  assert.deepEqual(resultOf("npm test", "Command running in background with ID: b1", { input: { run_in_background: true } }), [undefined]);
});

test("skips what never ran", () => {
  assert.deepEqual(readRan(ran("npm test", "The user doesn't want to proceed with this tool use.", { isError: true })), []);
  assert.deepEqual(readRan(ran("npm test", "Exit code 127\nnpm: command not found", { isError: true })), []);
  assert.deepEqual(readRan(ran("npm test", "x").slice(0, 1)), [], "it waits for a yes");
  assert.deepEqual(readRan(["{cut off", "null", '{"message":{"content":"x"}}']), []);
});
