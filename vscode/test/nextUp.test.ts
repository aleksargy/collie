import assert from "node:assert/strict";
import { test } from "node:test";
import { interrupted, type Agent } from "../src/agents.ts";
import type { Entry } from "../src/ledger.ts";
import { nextUp } from "../src/nextUp.ts";
import { toRow } from "../src/rows.ts";

const row = (key: string, since: number, more: Partial<Entry>, agent: Partial<Agent> = {}) =>
  toRow(key, { agent: { cwd: "/code/shop", kind: "interactive", startedAt: 1, ...agent }, bucket: "quiet", since, ...more }, undefined);

const rows = [
  row("works", 1, { bucket: "working" }),
  row("quiet", 2, { bucket: "quiet" }),
  row("finished", 3, { bucket: "finished" }),
  row("failed", 4, { bucket: "finished", failed: true }),
  row("interrupted", 5, { bucket: "needs" }, interrupted({ cwd: "/code/shop", kind: "interactive", startedAt: 1 })),
  row("asks later", 20, { bucket: "needs" }),
  row("asks first", 10, { bucket: "needs" }),
];

test("the key goes to the chat that has waited longest, and then on to the others", () => {
  const order: string[] = [];
  for (let here: string | undefined; order.length < 6; ) order.push((here = nextUp(rows, here)!.key));
  assert.deepEqual(order, ["asks first", "asks later", "interrupted", "failed", "finished", "asks first"]);
  assert.equal(nextUp(rows, "works")!.key, "asks first");
});

test("the key goes nowhere when no chat waits, and stays with the only one that does", () => {
  assert.equal(nextUp(rows.slice(0, 2), "works"), undefined);
  assert.equal(nextUp([rows[6]!], "asks first")!.key, "asks first");
});
