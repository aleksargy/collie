import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { test } from "node:test";
import { COAT, PALE, THEMED } from "../src/coat.ts";
import { BUILD_IT, CARRY_ON, COURSE, DRAFT_PR, nextWork, onwardFrom, sendOnText, sentTo, stepOfChat, workIn, workOf } from "../src/course.ts";
import { lambsThatFit, lookFor, poseOf, sayLook, type Seen } from "../src/flock.ts";
import { paintFor, PAINTS } from "../src/paint.ts";
import { CELL, dogFrames, fenceFrame, lambFrames, LAMB, logoFrame, POST, sheepFrames, smallLogoFrame, tuftFrame, type Frame, type Hat, type Pose } from "../src/sprites.ts";
import { isFromCollie, type Handoff } from "../src/steps.ts";
import { lastSkill, skillIn } from "../src/transcripts.ts";

const POSES: Pose[] = ["stand", "walk", "graze", "ask", "wait", "cast", "pen", "sleep"];
const HATS: (Hat | undefined)[] = [undefined, "spec", "build", "review", "pr"];
const sizeOf = (frame: Frame) => [frame[0]!.length, frame.length];
const lettersOf = (frames: Frame[]) => new Set(frames.flatMap((f) => f.flat()).filter((l) => l !== "."));
const text = (frame: Frame) => frame.map((row) => row.join("")).join("\n");

// The drawings

test("every sheep fills its cell, whatever it does, wears and is marked with", () => {
  for (const pose of POSES) {
    for (const hat of HATS) {
      for (const mark of [undefined, 0, 3, 4, 7]) {
        const frames = sheepFrames({ pose, hat, mark });
        assert.ok(frames.length === 1 || frames.length === 2, `${pose}: one frame, or two that take turns`);
        for (const frame of frames) {
          assert.deepEqual(sizeOf(frame), [CELL.width, CELL.height], `${pose} ${hat} ${mark}`);
          assert.ok(frame.every((row) => row.length === CELL.width), `${pose} ${hat} ${mark}: every row is as long`);
        }
      }
    }
  }
});

test("every letter of every drawing has a colour", () => {
  const all = [
    ...POSES.flatMap((pose) => HATS.flatMap((hat) => [0, 1, 2, 3, 5].flatMap((mark) => sheepFrames({ pose, hat, mark })))),
    ...lambFrames(), ...lambFrames(2), ...dogFrames(true), ...dogFrames(false), fenceFrame(), POST.frame(), tuftFrame(0), tuftFrame(1), tuftFrame(2), logoFrame(), smallLogoFrame(),
  ]; // prettier-ignore
  const known = new Set([...Object.keys(COAT), ...Object.keys(THEMED)]);
  assert.deepEqual([...lettersOf(all)].filter((l) => !known.has(l)), []);
  assert.deepEqual(Object.keys(COAT).filter((l) => l in THEMED), [], "a letter is of the animal or of the theme, not both");
  assert.ok([...PALE].every((l) => l in COAT));
  assert.ok(Object.values(COAT).every((c) => /^#[0-9a-f]{6}$/.test(c)));
  assert.ok(Object.values(THEMED).every(([name, darker]) => name.startsWith("--") && darker >= 0 && darker < 1));
});

test("the paint is one of four colours, on the rump for the first four projects and on the shoulder for the next", () => {
  const where = (mark: number) => {
    const [frame] = sheepFrames({ pose: "stand", mark });
    const y = frame!.findIndex((row) => row.includes(String(mark % 4)));
    return { letter: String(mark % 4), x: frame![y]!.indexOf(String(mark % 4)), has: y >= 0 };
  };
  assert.ok([0, 1, 2, 3, 4, 5, 6, 7].every((m) => where(m).has));
  assert.ok(where(5).x > where(1).x, "further to the front");
  assert.equal(where(4).x, where(7).x);
  assert.ok(!text(sheepFrames({ pose: "stand" })[0]!).match(/[0-3]/), "none without a project's paint");
});

test("a hat changes the drawing, and so does what a chat is doing", () => {
  const drawn = (pose: Pose, hat?: Hat) => text(sheepFrames({ pose, hat })[0]!);
  const hats = HATS.map((hat) => drawn("stand", hat));
  assert.equal(new Set(hats).size, HATS.length);
  assert.equal(new Set(POSES.map((pose) => drawn(pose))).size, POSES.length);
  // Only who eats or walks has two frames that differ in the body. The others stay as they are, or only their sign moves.
  for (const pose of ["graze", "walk"] as const) assert.notEqual(text(sheepFrames({ pose })[0]!), text(sheepFrames({ pose })[1]!));
  assert.equal(sheepFrames({ pose: "pen" }).length, 1, "nothing moves in the pen");
});

test("the other figures have the sizes that the field counts on", () => {
  assert.deepEqual(sizeOf(fenceFrame()), [CELL.width, CELL.height], "as wide as a sheep, so that the pen is one fence");
  assert.deepEqual(sizeOf(POST.frame()), [POST.width, CELL.height]);
  assert.deepEqual(sizeOf(lambFrames()[0]!), [LAMB.width, CELL.height]);
  for (const sits of [true, false]) assert.deepEqual(dogFrames(sits).map(sizeOf), [[CELL.width, CELL.height], [CELL.width, CELL.height]]); // prettier-ignore
  assert.notEqual(text(dogFrames(true)[0]!), text(dogFrames(false)[0]!));
  assert.deepEqual(sizeOf(smallLogoFrame()), [16, 16], "one pixel of the drawing for each of a 16 pixel icon");
  assert.ok([...lettersOf([logoFrame(), smallLogoFrame()])].every((l) => l in COAT), "the logo is the dog alone, in its own colours");
});

// What a chat looks like

const chat = (more: Partial<Seen>): Seen => ({ state: "working", ...more });

test("as many lambs stand beside each sheep as there is room for", () => {
  assert.equal(Math.min(3, lambsThatFit([3, 0], 20)), 3);
  assert.equal(lambsThatFit([3, 1], 3), 2, "two beside the first one, and one beside the other");
  assert.equal(lambsThatFit([20], 20), 6);
  assert.equal(lambsThatFit([3, 1], 1), 0);
  assert.equal(lambsThatFit([2], -4), 0, "the flock has no room for itself");
});

test("how a chat stands says how it is doing", () => {
  assert.equal(poseOf(chat({})), "graze");
  assert.equal(poseOf(chat({ waitsFor: ["npm test"] })), "wait");
  assert.equal(poseOf(chat({ state: "needs" })), "ask");
  assert.equal(poseOf(chat({ state: "needs", isInterrupted: true })), "cast", "it can't go on alone");
  assert.equal(poseOf(chat({ state: "failed" })), "cast");
  assert.equal(poseOf(chat({ state: "finished" })), "pen");
  assert.equal(poseOf(chat({ state: "quiet" })), "sleep");
  assert.equal(poseOf(chat({ state: "quiet", opened: "finished" })), "pen", "the Inbox still shows it as it was");
});

test("the hat is the kind of work, and whoever lies down has none on", () => {
  assert.deepEqual(lookFor(chat({ work: "build", mark: 2 })), { pose: "graze", mark: 2, hat: "build" });
  assert.deepEqual(lookFor(chat({ state: "quiet", work: "build", mark: 2 })), { pose: "sleep", mark: 2 });
  assert.deepEqual(lookFor(chat({ state: "failed", work: "pr" })), { pose: "cast" });
  assert.deepEqual(lookFor(chat({ state: "needs" })), { pose: "ask" });
  assert.equal(sayLook(chat({ state: "needs", work: "pr" })), "Needs you, pull request");
  assert.equal(sayLook(chat({})), "Working");
  assert.equal(sayLook(chat({ state: "failed", work: "spec" })), "Stuck");
});

// The course

test("a skill's name says which step it is for", () => {
  const steps = (...names: string[]) => names.map(workOf);
  assert.deepEqual(steps("spec", "plan", "design-doc", "tech-spec", "anthropic-skills:spec"), ["spec", "spec", "spec", "spec", "spec"]);
  assert.deepEqual(steps("build", "implement", "fix-bug", "my-plugin:build"), ["build", "build", "build", "build"]);
  assert.deepEqual(steps("review-change", "code-review", "security-review", "verify", "anthropic-skills:review-change"), ["review", "review", "review", "review", "review"]);
  assert.deepEqual(steps("pr", "pr-comments", "commit", "pull-request", "ship"), ["pr", "pr", "pr", "pr", "pr"]);
  assert.deepEqual(steps("meeting-notes", "next", "handoff", "update-docs", "rebuild-index", "press", "", undefined as unknown as string), Array(8).fill(undefined));
  assert.equal(workOf("Spec"), "spec", "however it is written");
});

test("the course goes from the spec to the pull request, and the button says where to", () => {
  assert.deepEqual(COURSE, ["spec", "build", "review", "pr"]);
  assert.deepEqual(COURSE.map(nextWork), ["build", "review", "pr", undefined]);
  assert.deepEqual(COURSE.map((w) => onwardFrom(w)?.label), ["Build it", "Review it", "Draft the PR", undefined]);
});

const handoff = (more: Partial<Handoff>): Handoff => ({ root: "/p", now: "build", since: 100, wantsReview: true, past: [], ...more });

test("a chat stands at the step of its last skill, or of Collie's own review, whichever is newer", () => {
  assert.equal(stepOfChat({ name: "spec", at: 50 }, undefined), "spec");
  assert.equal(stepOfChat(undefined, undefined), undefined, "a plain chat isn't on the course");
  assert.equal(stepOfChat({ name: "meeting-notes", at: 50 }, undefined), undefined);
  assert.equal(workIn(handoff({ now: "review" })), "review");
  assert.equal(workIn(handoff({ now: "fix" })), "build", "it builds what the review found");
  assert.equal(workIn(handoff({ now: "done", past: [{ what: "reviewed", at: 150 }] })), "review");
  assert.equal(workIn(handoff({ now: "done" })), undefined, "nothing was reviewed");
  assert.equal(stepOfChat({ name: "spec", at: 50 }, handoff({ now: "review", since: 100 })), "review", "the review came after the spec");
  assert.equal(stepOfChat({ name: "pr", at: 200 }, handoff({ now: "review", since: 100 })), "pr");
  assert.equal(stepOfChat({ name: "meeting-notes", at: 200 }, handoff({ now: "review", since: 100 })), "review", "a skill that isn't a step takes nothing away");
});

test("a chat is sent on with the person's own skill for the step, and in plain words without one", () => {
  assert.equal(sendOnText("build", [], ["spec", "build", "pr"]), "/build");
  assert.equal(sendOnText("review", ["anthropic-skills:review-change"], ["code-review"]), "/anthropic-skills:review-change", "the one that was used here last comes first");
  assert.equal(sendOnText("pr", ["spec"], []), DRAFT_PR);
  assert.equal(sendOnText("build", [], []), BUILD_IT);
  assert.equal(sendOnText("review", [], ["build"]), undefined, "a fresh chat reviews it then");
  assert.ok(DRAFT_PR.includes("Don't commit, and don't push"));
  assert.ok([BUILD_IT, DRAFT_PR, CARRY_ON].every(isFromCollie), "none of these is something the person asked for");
});

// The paint of a project

test("a project keeps its paint, and a new one gets what the fewest have", () => {
  assert.deepEqual(paintFor(["/a", "/b", "/c"], {}), { "/a": 0, "/b": 1, "/c": 2 });
  assert.deepEqual(paintFor(["/d", "/a", "/b"], { "/a": 0, "/b": 1, "/gone": 2 }), { "/a": 0, "/b": 1, "/d": 2 });
  const many = paintFor(Array.from({ length: 10 }, (_, i) => `/p${i}`), {});
  assert.deepEqual(Object.values(many), [0, 1, 2, 3, 4, 5, 6, 7, 0, 1], "after eight, two share one");
  assert.deepEqual(paintFor(["/a", "/b"], { "/a": 99, "/b": -1 }), { "/a": 0, "/b": 1 }, "a number that makes no sense is no paint");
  assert.equal(PAINTS, 8);
});

// The skill that a chat ran last

const line = (more: object) => JSON.stringify({ type: "assistant", timestamp: "2026-12-29T10:00:00.000Z", message: { content: [{ type: "text", text: "ok" }] }, ...more });

test("the last skill is the one of the newest answer that came of one", () => {
  const lines = [line({ attributionSkill: "spec" }), line({}), line({ attributionSkill: "build", timestamp: "2026-12-29T10:05:00.000Z" }), line({})];
  assert.deepEqual(lastSkill(lines), { name: "build", at: Date.parse("2026-12-29T10:05:00.000Z") });
  assert.equal(lastSkill([line({}), "", "not json"]), undefined);
  assert.equal(lastSkill([line({ attributionSkill: "build", isSidechain: true })]), undefined, "a helper's skill is its own");
  assert.equal(lastSkill([JSON.stringify({ type: "user", attributionSkill: "build" })]), undefined);
});

test("a skill counts from the moment Claude starts it", () => {
  const starts = line({ message: { content: [{ type: "text", text: "I'll review it." }, { type: "tool_use", name: "Skill", input: { skill: "review-change" } }] } });
  assert.equal(lastSkill([line({ attributionSkill: "build" }), starts])?.name, "review-change");
  assert.equal(lastSkill([line({ message: { content: [{ type: "tool_use", name: "Bash", input: { command: 'echo "name":"Skill"' } }] } })]), undefined);
});

test("Collie's own words for a step count like a skill for it, but are none", () => {
  const says = (text: unknown, more = {}) => JSON.stringify({ type: "user", timestamp: "2026-12-29T10:07:00.000Z", message: { role: "user", content: text }, ...more });
  assert.deepEqual(lastSkill([line({ attributionSkill: "review-change" }), says(DRAFT_PR), line({})]), { name: "pr", at: Date.parse("2026-12-29T10:07:00.000Z"), isWords: true });
  assert.equal(lastSkill([says([{ type: "text", text: `\n${BUILD_IT}\n` }])])?.name, "build", "pasted into Claude Code's own box, on a line of its own");
  assert.equal(lastSkill([line({ attributionSkill: "spec" }), says(`He wrote: ${BUILD_IT}`)])?.name, "spec", "only at the start of a message");
  assert.equal(lastSkill([says(CARRY_ON)]), undefined, "going on is no step");
  assert.equal(lastSkill([says(BUILD_IT, { isSidechain: true })]), undefined);
  assert.equal(sentTo(BUILD_IT), "build");
  assert.equal(sentTo("Build something else."), undefined);
});

test("a chat's file is read once, and then only what is new in it", () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "collie-skill-")), "chat.jsonl");
  assert.equal(skillIn(file), undefined, "no file yet");
  fs.writeFileSync(file, `${line({ attributionSkill: "spec" })}\n`);
  assert.equal(skillIn(file)?.name, "spec");
  fs.appendFileSync(file, `${line({})}\n`);
  assert.equal(skillIn(file)?.name, "spec", "an answer without a skill takes nothing away");
  fs.appendFileSync(file, `${line({ attributionSkill: "build" })}\n${line({ attributionSkill: "pr" }).slice(0, 40)}`);
  assert.equal(skillIn(file)?.name, "build", "half a line isn't read yet");
  fs.appendFileSync(file, `${line({ attributionSkill: "pr" }).slice(40)}\n`);
  assert.equal(skillIn(file)?.name, "pr", "and it is read whole once the rest is there");
  fs.writeFileSync(file, `${line({})}\n`);
  assert.equal(skillIn(file), undefined, "a shorter file is another one");
});
