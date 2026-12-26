import assert from "node:assert/strict";
import { test } from "node:test";
import { planLine, readAnswer } from "../src/limits.ts";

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

test("one line says how much of the plan is used, and stands out once little is left", () => {
  // A Saturday, 17:30.
  const now = new Date(2026, 11, 26, 17, 30).getTime();
  const [soon, monday] = [new Date(2026, 11, 26, 21, 0).getTime(), new Date(2026, 11, 28, 9, 0).getTime()];
  const line = (five: number, week: number, at = now) => planLine({ fiveHours: { percent: five, endsAt: soon }, week: { percent: week, endsAt: monday } }, at);
  assert.deepEqual(line(62, 79), { text: "Plan: 62% used, resets at 21:00", about: "5 hours: 62% used, resets at 21:00\nWeek: 79% used, resets Monday at 09:00", isNear: false });
  assert.deepEqual([line(80, 20)?.text, line(80, 20)?.isNear], ["Plan: 80% used, resets at 21:00", true]);
  assert.deepEqual([line(62, 91)?.text, line(62, 91)?.isNear], ["Plan: 91% of the week used, resets Monday at 09:00", true], "the limit of the week comes first");
  assert.equal(line(95, 91)?.text, "Plan: 95% used, resets at 21:00");
  assert.equal(line(62, 40, soon), undefined, "nobody has said yet how much of the next five hours is used");
  assert.equal(line(62, 91, soon)?.about, "Week: 91% used, resets Monday at 09:00");
  assert.equal(planLine({ fiveHours: { percent: 0 } }, now)?.text, "Plan: 0% used", "before the first message");
  assert.equal(planLine({ week: { percent: 40 } }, now), undefined);
  assert.equal(planLine({ fiveHours: { percent: 5, endsAt: new Date(2026, 11, 27).getTime() } }, now)?.text, "Plan: 5% used, resets at 00:00");
});
