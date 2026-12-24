import assert from "node:assert/strict";
import { test } from "node:test";
import { readAnswer } from "../src/limits.ts";

const answer = (rate_limits: unknown, id = "collie-usage") => JSON.stringify({ type: "control_response", response: { subtype: "success", request_id: id, response: { rate_limits } } });

test("reads how much of the plan is used", () => {
  const limits = { five_hour: { utilization: 36.6, resets_at: "2026-12-24T18:40:00Z" }, seven_day: { utilization: 120, resets_at: null } };
  assert.deepEqual(readAnswer(answer(limits)), { fiveHours: { percent: 37, endsAt: Date.parse("2026-12-24T18:40:00Z") }, week: { percent: 100 } });
});

test("an answer without limits is an answer too, and anything else isn't one", () => {
  assert.equal(readAnswer(answer(null)), null);
  assert.equal(readAnswer(answer({ five_hour: "soon" })), null);
  assert.equal(readAnswer(answer({}, "collie-start")), undefined);
  assert.equal(readAnswer('{"collie-usage'), undefined);
});
