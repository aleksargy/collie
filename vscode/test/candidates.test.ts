import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, afterEach, test } from "node:test";
import { candidates } from "../src/candidates.ts";
import { useList } from "../src/projects.ts";

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "collie-candidates-")));
after(() => fs.rmSync(tmp, { recursive: true }));
afterEach(() => useList([]));
const at = (...p: string[]) => path.join(tmp, ...p);
for (const dir of ["code/shop/.git", "code/api/.git", "code/plain", "all/.git", "all/kid", "disk"]) fs.mkdirSync(at(dir), { recursive: true });

test("everything on the list is offered as it is, also what isn't there right now", () => {
  const listed = [at("disk/unplugged"), at("all/kid"), at("code/shop")];
  useList(listed);
  assert.deepEqual(candidates(listed, []).slice(0, 3), listed);
  assert.deepEqual(candidates(listed, [at("all/kid/src"), at("disk/gone")]), [...listed, at("code/api")]);
});

test("offers what Collie knows, and the repositories next to it", () => {
  assert.deepEqual(candidates([], [at("code/shop/src"), at("code/plain")]), [at("code/api"), at("code/plain"), at("code/shop")]);
  assert.deepEqual(candidates([], [os.homedir()]), []);
});
