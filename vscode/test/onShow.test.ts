import assert from "node:assert/strict";
import { test } from "node:test";
import type { Bucket } from "../src/ledger.ts";
import { onShowNow } from "../src/onShow.ts";
import { toRow } from "../src/rows.ts";

const row = (key: string, startedAt: number, bucket: Bucket, since?: number) =>
  toRow(key, { agent: { cwd: "/code/shop", kind: "interactive", startedAt }, bucket, ...(since === undefined ? {} : { since }) }, undefined);

test("a chat that was started since is the one on show", () => {
  assert.equal(onShowNow({ at: 100 }, [row("old", 50, "quiet"), row("new", 120, "working", 121)]).key, "new");
  assert.equal(onShowNow({ key: "old", at: 100 }, [row("old", 50, "working", 90), row("new", 120, "quiet")]).key, "new");
});

test("the chat that Collie opened stays on show while it works", () => {
  const shown = { key: "a", at: 100 };
  assert.deepEqual(onShowNow(shown, [row("a", 50, "working", 130), row("b", 60, "finished", 140)]), shown);
});

test("when another chat starts working, Collie can't tell any more", () => {
  const now = onShowNow({ key: "a", at: 100 }, [row("a", 50, "working", 90), row("b", 60, "working", 130)]);
  assert.deepEqual(now, { at: 130 });
  assert.equal(onShowNow(now, [row("a", 50, "finished", 140), row("b", 60, "working", 130)]).key, undefined);
});
