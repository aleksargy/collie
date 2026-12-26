import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, test } from "node:test";
import { ProjectFolders } from "../src/projectFolders.ts";

const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "collie-folders-")));
after(() => fs.rmSync(tmp, { recursive: true }));
const at = (...p: string[]) => path.join(tmp, ...p);

test("reads the branch without running git, and notices when a folder goes and comes back", async () => {
  const folders = new ProjectFolders();
  const look = async () => {
    await folders.look([at("shop")]);
    return folders.of(at("shop"));
  };
  assert.deepEqual(folders.of(at("shop")), { isGone: false, branch: "" }, "nobody has looked yet");
  assert.deepEqual(await look(), { isGone: true, branch: "" });
  fs.mkdirSync(at("shop/real"), { recursive: true });
  assert.deepEqual(await look(), { isGone: false, branch: "" });
  fs.writeFileSync(at("shop/real/HEAD"), "ref: refs/heads/feature/x\n");
  fs.writeFileSync(at("shop/.git"), "gitdir: real\n");
  assert.equal((await look()).branch, "feature/x");
  fs.writeFileSync(at("shop/real/HEAD"), "0123456789abcdef\n");
  assert.equal((await look()).branch, "0123456");
});

test("a disk that doesn't answer holds up nobody", { skip: process.platform === "win32" }, async () => {
  fs.mkdirSync(at("slow/.git"), { recursive: true });
  fs.mkdirSync(at("fast/.git"), { recursive: true });
  fs.writeFileSync(at("fast/.git/HEAD"), "ref: refs/heads/main\n");
  // To read this takes until someone writes into it.
  execFileSync("mkfifo", [at("slow/.git/HEAD")]);
  const folders = new ProjectFolders();
  const slow = folders.look([at("slow")]);
  await folders.look([at("slow"), at("fast")]);
  assert.equal(folders.of(at("fast")).branch, "main");
  fs.writeFileSync(at("slow/.git/HEAD"), "ref: refs/heads/late\n");
  await slow;
  assert.equal(folders.of(at("slow")).branch, "late");
});
