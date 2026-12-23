import assert from "node:assert/strict";
import { test } from "node:test";
import { groupOf, mayShare, readGroups, renamed, withGroup, without, withProject, withThoseLeaving } from "../src/groups.ts";

const groups = { Work: ["/p/shop", "/p/api"], Client: ["/p/secret"] };

test("notes stay inside a group, and projects without one share with each other", () => {
  assert.equal(mayShare(groups, "/p/shop", "/p/api"), true);
  assert.equal(mayShare(groups, "/p/shop", "/p/secret"), false);
  assert.equal(mayShare(groups, "/p/shop", "/p/blog"), false);
  assert.equal(mayShare(groups, "/p/blog", "/p/notes"), true);
  assert.equal(mayShare({}, "/p/shop", "/p/secret"), true);
});

test("a project is in one group at a time, and an empty group goes", () => {
  assert.deepEqual(withProject(groups, "/p/shop", "Client"), { Work: ["/p/api"], Client: ["/p/secret", "/p/shop"] });
  assert.deepEqual(withProject(groups, "/p/secret", undefined), { Work: ["/p/shop", "/p/api"] });
  assert.deepEqual(withProject({}, "/p/shop", "New"), { New: ["/p/shop"] });
  assert.deepEqual(withGroup(groups, "New", ["/p/shop", "/p/secret"]), { Work: ["/p/api"], New: ["/p/shop", "/p/secret"] });
  assert.deepEqual(withGroup(groups, "Work", ["/p/blog"]), { Work: ["/p/blog"], Client: ["/p/secret"] });
  assert.deepEqual(withGroup(groups, "Client", []), { Work: ["/p/shop", "/p/api"] });
});

test("a group can be renamed or removed", () => {
  assert.equal(groupOf(renamed(groups, "Work", "Shop"), "/p/api"), "Shop");
  assert.deepEqual(without(groups, "Work"), { Client: ["/p/secret"] });
});

test("whoever leaves a group stays on the list", () => {
  const after = (next: typeof groups | Record<string, string[]>) => withThoseLeaving(["/p/blog"], groups, next);
  assert.deepEqual(after(without(groups, "Work")), ["/p/blog", "/p/shop", "/p/api"]);
  assert.deepEqual(after(withProject(groups, "/p/secret", undefined)), ["/p/blog", "/p/secret"]);
  assert.deepEqual(after(withGroup(groups, "Work", ["/p/api"])), ["/p/blog", "/p/shop"]);
  assert.deepEqual(after(withProject(groups, "/p/shop", "Client")), ["/p/blog"], "it is still in a group");
  assert.deepEqual(after(renamed(groups, "Work", "Shop")), ["/p/blog"]);
});

test("reads the setting as people type it", () => {
  assert.deepEqual(readGroups({ Work: ["~/shop/", "/p/api", 3], Empty: [], Odd: "x" }, "/u/me"), { Work: ["/u/me/shop", "/p/api"] });
  assert.deepEqual(readGroups(undefined, "/u/me"), {});
  assert.deepEqual(readGroups(null, "/u/me"), {});
});
