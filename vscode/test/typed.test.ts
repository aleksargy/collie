import assert from "node:assert/strict";
import { test } from "node:test";
import { offered, readLine, titleFrom } from "../src/typed.ts";

const projects = ["intact", "shop", "shop app", "tg-ai-services"].map((name) => ({ root: `/p/${name}`, name }));
const read = (text: string, here?: string) => readLine(text, projects, here);

test("the task goes to the project after the @, word for word", () => {
  assert.deepEqual(read("@intact fix the login bug, see @src/login.ts"), { root: "/p/intact", task: "fix the login bug, see @src/login.ts" });
  assert.deepEqual(read("  @Intact\nfix it\n\nand test it "), { root: "/p/intact", task: "fix it\n\nand test it" });
  assert.deepEqual(read("@shop app fix it"), { root: "/p/shop app", task: "fix it" });
  assert.deepEqual(read("@shop fix it"), { root: "/p/shop", task: "fix it" });
});

test("the beginning of a name will do if only one project has it", () => {
  assert.deepEqual(read("@tg retry"), { root: "/p/tg-ai-services", task: "retry" });
  assert.deepEqual(read("@sh retry"), { unknown: "sh", task: "retry" });
  assert.deepEqual(read("@nobody retry", "/p/shop"), { unknown: "nobody", task: "retry" });
});

test("without a project, it is for the one on show", () => {
  assert.deepEqual(read("fix it", "/p/shop"), { root: "/p/shop", task: "fix it" });
  assert.deepEqual(read("@src/a.ts is broken", "/p/shop"), { root: "/p/shop", task: "@src/a.ts is broken" });
  assert.deepEqual(read("fix it"), { task: "fix it" });
});

test("calls a chat by the first line of its task", () => {
  assert.equal(titleFrom("\nFix the login\n\nIt breaks on Safari"), "Fix the login");
  assert.equal(titleFrom("x".repeat(200)), `${"x".repeat(80)}…`);
});

test("offers names while someone types one, those that begin with it first", () => {
  const names = (text: string) => offered(text, projects)?.map((p) => p.name);
  assert.deepEqual(names("@"), ["intact", "shop", "shop app", "tg-ai-services"]);
  assert.deepEqual(names("@s"), ["shop", "shop app", "tg-ai-services"]);
  assert.deepEqual(names("@shop a"), ["shop app"]);
  assert.equal(names("@intact fix"), undefined);
  assert.equal(names("fix @in"), undefined);
});
