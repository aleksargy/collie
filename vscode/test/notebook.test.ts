import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, beforeEach, test } from "node:test";
import { Notebook, shareId } from "../src/notebook.ts";
import { copyFor, entryOf, foldersNamed, isNearlyFull, isSameNote, parseReading, putNote, readNotes, removeNote, rootOf, type Note } from "../src/notes.ts";
import { dirNameOf, useList } from "../src/projects.ts";

// The scripts run in a real sh, against folders made for the test.
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "collie-notes-")));
process.env.CLAUDE_CONFIG_DIR = path.join(tmp, "claude config");
after(() => fs.rmSync(tmp, { recursive: true }));

const project = (name: string) => path.join(tmp, "code", name);
const memory = (name: string) => path.join(tmp, "claude config", "projects", dirNameOf(project(name)), "memory");
const list = (name: string) => fs.readFileSync(path.join(memory(name), "MEMORY.md"), "utf8");

// The shape that Claude Code 2.1.355 wrote.
const NOTE = `---
name: azure-sign-in
description: Azure sign-in needs the device code flow
metadata:
  type: reference
---

Run \`az login --use-device-code\`. The "browser" flow hangs.
`;
const COPY = "from-shop-azure-sign-in.md";

let notebook: Notebook;
beforeEach(() => {
  fs.rmSync(path.join(tmp, "claude config"), { recursive: true, force: true });
  fs.rmSync(path.join(tmp, "notebook"), { recursive: true, force: true });
  for (const p of ["shop", "api", "my docs.site"]) fs.mkdirSync(path.join(project(p), ".git"), { recursive: true });
  fs.mkdirSync(memory("shop"), { recursive: true });
  fs.writeFileSync(path.join(memory("shop"), "azure-sign-in.md"), NOTE);
  fs.writeFileSync(path.join(memory("shop"), "MEMORY.md"), "- [Signing in to Azure](azure-sign-in.md) — use the device code\n");
  notebook = new Notebook(path.join(tmp, "notebook"));
});

const readAll = async () => (await readNotes(undefined))!.reading;
const readShop = async (): Promise<Note> => (await readAll()).notes.find((n) => n.root === project("shop"))!;
const share = async (...to: string[]) => notebook.share(await readShop(), to.map(project), "2026-12-22", []);

test("reads the notes of every project", async () => {
  const { sum, reading } = (await readNotes(undefined))!;
  assert.deepEqual(
    reading.notes.map(({ text: _, ...n }) => n),
    [{ root: project("shop"), dir: dirNameOf(project("shop")), file: "azure-sign-in.md", title: "Signing in to Azure", description: "Azure sign-in needs the device code flow" }],
  );
  assert.equal(reading.notes[0]!.text, NOTE);
  assert.equal(await readNotes(undefined, sum), undefined, "nothing changed, so nothing is read again");
  fs.appendFileSync(path.join(memory("shop"), "azure-sign-in.md"), "Ünd more.\n");
  assert.match((await readNotes(undefined, sum))!.reading.notes[0]!.text, /Ünd more\.\n$/);
});

test("without any notes there is nothing to read", async () => {
  fs.rmSync(path.join(tmp, "claude config"), { recursive: true });
  assert.deepEqual((await readAll()).notes, []);
});

test("a note without a line in the list is called after its name", async () => {
  fs.rmSync(path.join(memory("shop"), "MEMORY.md"));
  assert.equal((await readShop()).title, "Azure sign in");
  fs.writeFileSync(path.join(memory("shop"), "azure-sign-in.md"), "Just text");
  assert.equal((await readShop()).title, "Azure sign in");
});

// Claude writes about one note in the line of another, and people write whole sentences.
const RELEASE = "- [Release](release.md) — only after [Sign-in](sign-in.md) works";
const SIGN_IN = "- [Sign-in](sign-in.md) — device code";

test("every note has its own title, whatever the lines of the others say", () => {
  const titleOf = (list: string, file: string) => entryOf(list, file).title;
  assert.equal(titleOf(`${RELEASE}\n${SIGN_IN}`, "release.md"), "Release");
  assert.equal(titleOf(`${RELEASE}\n${SIGN_IN}`, "sign-in.md"), "Sign-in");
  const sentence = "- Before a release read [Deploy](deploy.md) and [Azure](azure (old).md), then tell Kim";
  assert.equal(titleOf(sentence, "deploy.md"), "Deploy");
  assert.equal(titleOf(sentence, "azure (old).md"), "Azure");
  assert.equal(titleOf(sentence, "old.md"), undefined);
});

test("only a line that is about nothing but the note goes with it", async () => {
  const write = (...lines: string[]) => fs.writeFileSync(path.join(memory("shop"), "MEMORY.md"), `${lines.join("\n")}\n`);
  const remove = async (file: string) => {
    fs.writeFileSync(path.join(memory("shop"), file), NOTE);
    await removeNote(undefined, dirNameOf(project("shop")), file, entryOf(list("shop"), file).line);
    assert.equal(fs.existsSync(path.join(memory("shop"), file)), false);
    return list("shop");
  };
  write("# Notes", "", RELEASE, SIGN_IN);
  assert.equal(await remove("sign-in.md"), "# Notes\n\n- [Release](release.md) — only after Sign-in works\n");
  write(RELEASE, SIGN_IN);
  assert.equal(await remove("release.md"), `- Release — only after [Sign-in](sign-in.md) works\n${SIGN_IN}\n`);
  write("- Before a release read [Deploy](deploy.md) & [Deploy](deploy.md) again \\n, then tell Kim");
  assert.equal(await remove("deploy.md"), "- Before a release read Deploy & Deploy again \\n, then tell Kim\n");
  assert.deepEqual(fs.readdirSync(memory("shop")).sort(), ["MEMORY.md", "azure-sign-in.md"], "no leftovers");
});

test("a list that is a link stays one", async () => {
  const [real, at] = [path.join(tmp, "in the repository.md"), path.join(memory("shop"), "MEMORY.md")];
  fs.renameSync(at, real);
  fs.symlinkSync(real, at);
  await putNote(undefined, dirNameOf(project("shop")), "b.md", "Text", "new", "- [B](b.md)");
  assert.match(fs.readFileSync(real, "utf8"), /^- \[Signing in.*\n- \[B\]\(b\.md\)\n$/);
  assert.equal(fs.lstatSync(at).isSymbolicLink(), true);
});

test("a reading that was cut off counts for nothing", () => {
  // As wc prints it on a Mac, which puts spaces in front.
  const good = "/c/projects\n./-p-shop/\n\n       5 ./-p-shop/memory/a.md\n       6 ./-p-shop/memory/b c.md\n      11 total\n\nhelloä you";
  const { files, notes } = parseReading(Buffer.from(good));
  assert.deepEqual([[...files], notes], [["-p-shop/a.md", "-p-shop/b c.md"], []]);
  assert.throws(() => parseReading(Buffer.from(`${good} and more`)));
  assert.throws(() => parseReading(Buffer.from(good.slice(0, -1))));
});

test("finds the folder behind Claude Code's name for it", () => {
  assert.deepEqual(foldersNamed(dirNameOf(project("my docs.site"))), [project("my docs.site")]);
  assert.deepEqual(foldersNamed(dirNameOf(project("gone"))), []);
  fs.mkdirSync(path.join(project("shop"), "src"), { recursive: true });
  assert.equal(rootOf(dirNameOf(path.join(project("shop"), "src"))), project("shop"));
  // That of Collie's window is a link to the notes of the project on show.
  fs.mkdirSync(path.join(project("window-1a2b"), ".collie"), { recursive: true });
  assert.equal(rootOf(dirNameOf(path.join(project("window-1a2b"), ".collie"))), undefined);
});

test("a folder on the list comes before others that Claude Code has the same name for", () => {
  fs.mkdirSync(path.join(project("my"), "app"), { recursive: true });
  fs.mkdirSync(project("my-app"), { recursive: true });
  const dir = dirNameOf(project("my-app"));
  useList([project("my-app")]);
  assert.equal(rootOf(dir), project("my-app"));
  useList([path.join(project("my"), "app")]);
  assert.equal(rootOf(dir), path.join(project("my"), "app"));
  useList([]);
});

test("in a container, only its own project counts", () => {
  const c = { id: "c1", user: "dev", folder: project("shop"), mount: "/workspaces/shop" };
  assert.equal(rootOf("-workspaces-shop", c), project("shop"));
  assert.equal(rootOf("-workspaces-shop-src", c), project("shop"));
  assert.equal(rootOf("-workspaces-shopping", c), undefined);
  assert.equal(rootOf(dirNameOf(project("api")), c), undefined);
});

test("a shared note arrives as a file and a line in the list", async () => {
  fs.mkdirSync(memory("api"), { recursive: true });
  fs.writeFileSync(path.join(memory("api"), "MEMORY.md"), "- [Own](own.md) — no newline at the end");
  await share("api", "my docs.site");

  const copy = fs.readFileSync(path.join(memory("api"), COPY), "utf8");
  assert.equal(
    copy,
    `---
name: from-shop-azure-sign-in
description: Azure sign-in needs the device code flow
metadata:
  type: reference
shared-from: shop
---

Shared from the project shop on 2026-12-22. Check that it applies here.

Run \`az login --use-device-code\`. The "browser" flow hangs.
`,
  );
  const line = `- [Signing in to Azure](${COPY}) — Azure sign-in needs the device code flow (from shop)\n`;
  assert.equal(list("api"), `- [Own](own.md) — no newline at the end\n${line}`);
  assert.equal(list("my docs.site"), line);
  assert.deepEqual(fs.readdirSync(memory("api")).sort(), ["MEMORY.md", COPY], "no leftovers");
  assert.equal((await readAll()).notes.find((n) => n.root === project("api"))!.from, "shop");
});

test("updating replaces the copy and its line, and leaves the rest of the list alone", async () => {
  await share("api");
  fs.appendFileSync(path.join(memory("api"), "MEMORY.md"), "- [Own](own.md) — a & b \\n c\n");
  const file = path.join(memory("shop"), "azure-sign-in.md");
  fs.writeFileSync(file, NOTE.replace("needs the device code flow", "works again").replace("hangs", "is fine"));
  await share("api");
  assert.match(fs.readFileSync(path.join(memory("api"), COPY), "utf8"), /is fine/);
  assert.equal(list("api"), `- [Signing in to Azure](${COPY}) — Azure sign-in works again (from shop)\n- [Own](own.md) — a & b \\n c\n`);
});

test("to stop sharing removes the copy and its line, and nothing else", async () => {
  await share("api", "my docs.site");
  fs.appendFileSync(path.join(memory("api"), "MEMORY.md"), "- [Own](own.md) — mine\n");
  const { id } = notebook.all()[0]!;
  await notebook.unshare(id, [project("api")], []);
  assert.equal(list("api"), "- [Own](own.md) — mine\n");
  assert.equal(fs.existsSync(path.join(memory("api"), COPY)), false);
  assert.deepEqual(notebook.all()[0]!.to, [project("my docs.site")]);
  await notebook.unshare(id, [project("my docs.site")], []);
  assert.equal(list("my docs.site"), "");
  assert.deepEqual(notebook.all(), []);
  assert.equal(fs.readFileSync(path.join(memory("shop"), "azure-sign-in.md"), "utf8"), NOTE, "the original stays");
});

test("of several quick clicks, every one counts", async () => {
  const note = await readShop();
  await Promise.all([
    notebook.share(note, [project("api")], "2026-12-22", []),
    notebook.share(note, [project("my docs.site")], "2026-12-22", []),
    notebook.unshare(shareId(note), [project("api")], []),
  ]);
  assert.deepEqual(notebook.all()[0]!.to, [project("my docs.site")]);
  assert.equal(fs.existsSync(path.join(memory("api"), COPY)), false);
  assert.equal(fs.existsSync(path.join(memory("my docs.site"), COPY)), true);
});

test("what someone wrote into a copy stays as a note of that project", async () => {
  const kept: string[] = [];
  notebook = new Notebook(path.join(tmp, "notebook"), (s, root) => kept.push(`${s.title} in ${path.basename(root)}`));
  const add = (text: string) => fs.appendFileSync(path.join(memory("api"), COPY), text);
  const own = () => fs.readdirSync(memory("api")).filter((f) => f.startsWith("shop-azure-sign-in-"));
  await share("api");
  const line = list("api");

  add("In api the tenant is contoso-prod.\n");
  fs.appendFileSync(path.join(memory("api"), "MEMORY.md"), `- [Azure](${COPY}) here: the API key is in 1Password\n`);
  fs.appendFileSync(path.join(memory("shop"), "azure-sign-in.md"), "The original has more now, too.\n");
  await share("api");
  assert.equal(own().length, 1);
  assert.match(fs.readFileSync(path.join(memory("api"), own()[0]!), "utf8"), /contoso-prod/);
  assert.match(fs.readFileSync(path.join(memory("api"), COPY), "utf8"), /The original has more now/);
  assert.match(list("api"), /^- \[Signing in to Azure \(changed here\)\]\(shop-azure-sign-in-/);
  assert.match(list("api"), /the API key is in 1Password\n$/);

  add("And the port is 8443.\n");
  await notebook.unshare(notebook.all()[0]!.id, [project("api")], []);
  assert.equal(own().length, 2);
  assert.equal(fs.existsSync(path.join(memory("api"), COPY)), false);
  assert.match(list("api"), /- Azure here: the API key is in 1Password\n/);
  assert.equal(list("api").includes(line), false);
  assert.deepEqual(kept, ["Signing in to Azure in api", "Signing in to Azure in api"]);
});

test("a copy that is still as Collie wrote it just goes, also one of Collie 0.9.2", async () => {
  await share("api");
  const [file] = fs.readdirSync(path.join(tmp, "notebook")).map((f) => path.join(tmp, "notebook", f));
  const { copies, ...old } = JSON.parse(fs.readFileSync(file!, "utf8"));
  fs.writeFileSync(file!, JSON.stringify({ ...old, copies: copies.map(({ wrote: _, ...c }: { wrote: unknown }) => c) }));
  // Claude opened it and saved it again.
  const copy = path.join(memory("api"), COPY);
  fs.writeFileSync(copy, fs.readFileSync(copy, "utf8").replace("  type:", "  modified: 2026-12-23T10:00:00Z\n  type:"));
  await notebook.unshare(old.id, [project("api")], []);
  assert.deepEqual(fs.readdirSync(memory("api")), ["MEMORY.md"]);
  assert.equal(list("api"), "");
});

test("two notes never get the same copy", async () => {
  for (const name of ["größe", "grüße"]) fs.writeFileSync(path.join(memory("shop"), `${name}.md`), `About ${name}`);
  const notes = (await readAll()).notes.filter((n) => n.file.startsWith("gr"));
  for (const n of notes) await notebook.share(n, [project("api")], "2026-12-22", []);
  const copies = () => fs.readdirSync(memory("api")).filter((f) => f !== "MEMORY.md").map((f) => fs.readFileSync(path.join(memory("api"), f), "utf8").split("\n").at(-1));
  assert.deepEqual(copies().sort(), ["About größe", "About grüße"]);
  for (const n of notes) await notebook.share(n, [], "2026-12-23", []);
  assert.equal(copies().length, 2, "they keep their names");
  await notebook.unshare(shareId(notes[0]!), [project("api")], []);
  assert.deepEqual(copies(), ["About grüße"]);
});

test("an update passes nothing on that the groups don't allow", async () => {
  await share("api", "my docs.site");
  fs.appendFileSync(path.join(memory("shop"), "azure-sign-in.md"), "New.\n");
  await notebook.share(await readShop(), [], "2026-12-23", [], (_, to) => to !== project("api"));
  const isNew = (name: string) => /New\.\n$/.test(fs.readFileSync(path.join(memory(name), COPY), "utf8"));
  assert.deepEqual([isNew("api"), isNew("my docs.site")], [false, true]);
});

test("a copy that was deleted doesn't come back", async () => {
  await share("api", "my docs.site");
  const before = notebook.all();
  fs.rmSync(path.join(memory("api"), COPY));
  await notebook.noticeDeleted(before, [await readAll()], []);
  await notebook.catchUp([], () => true);
  assert.equal(fs.existsSync(path.join(memory("api"), COPY)), false);
  assert.equal(list("api"), "", "and its line goes too");
  assert.deepEqual(notebook.all()[0]!.to, [project("my docs.site")]);
});

test("a failed or empty reading doesn't look like deleted copies", async () => {
  await share("api");
  await notebook.noticeDeleted(notebook.all(), [], []);
  await notebook.noticeDeleted(notebook.all(), [parseReading(Buffer.from(""))], []);
  assert.deepEqual(notebook.all()[0]!.to, [project("api")]);
});

test("two projects of the same name don't overwrite each other's notes", async () => {
  const twin = path.join(tmp, "code", "old", "shop");
  fs.mkdirSync(path.join(twin, ".git"), { recursive: true });
  await share("api");
  await notebook.share({ ...(await readShop()), root: twin, dir: dirNameOf(twin) }, [project("api")], "2026-12-22", []);
  assert.deepEqual(notebook.all().map((s) => s.from).sort(), ["old/shop", "shop"]);
  assert.equal(fs.readdirSync(memory("api")).length, 3);
});

// A stand-in for docker: every container is a folder with its own ~/.claude in it.
const bin = path.join(tmp, "bin");
fs.mkdirSync(bin);
fs.writeFileSync(
  path.join(bin, "docker"),
  `#!/bin/sh\nshift; [ "$1" = -i ] && shift; shift 2; id=$1; shift\nCLAUDE_CONFIG_DIR="${tmp}/claude config/$id" exec "$@"\n`,
  { mode: 0o755 },
);
process.env.PATH = `${bin}:${process.env.PATH}`;
const box = (id: string, name: string) => ({ id, user: "dev", folder: project(name), mount: `/workspaces/${name}` });
const inside = (id: string, name: string) => path.join(tmp, "claude config", id, "projects", `-workspaces-${name}`, "memory");

test("a project with a dev container gets the note in there too, when it runs", async () => {
  await share("api");
  await notebook.catchUp([box("one", "api")], () => true);
  assert.match(fs.readFileSync(path.join(inside("one", "api"), COPY), "utf8"), /device-code/);
  await notebook.catchUp([box("two", "api")], () => true);
  assert.match(fs.readFileSync(path.join(inside("two", "api"), "MEMORY.md"), "utf8"), /from shop/, "rebuilt");

  await notebook.unshare(notebook.all()[0]!.id, [project("api")], [box("one", "api")]);
  assert.equal(fs.existsSync(path.join(inside("one", "api"), COPY)), false);
  assert.equal(fs.existsSync(path.join(inside("two", "api"), COPY)), true, "not running, so it has to wait");
  await notebook.catchUp([box("two", "api")], () => true);
  assert.equal(fs.existsSync(path.join(inside("two", "api"), COPY)), false);
  assert.deepEqual(notebook.all(), []);
});

test("a shared note comes back when its own container was rebuilt", async () => {
  const [old, fresh] = [box("one", "shop"), box("two", "shop")];
  fs.mkdirSync(inside("one", "shop"), { recursive: true });
  fs.writeFileSync(path.join(inside("one", "shop"), "azure-sign-in.md"), NOTE);
  const note = (await readNotes(old))!.reading.notes[0]!;
  await notebook.share(note, [project("api")], "2026-12-22", [old]);
  assert.equal(fs.existsSync(path.join(memory("api"), COPY)), true);

  await notebook.catchUp([fresh], () => true);
  assert.equal(fs.readFileSync(path.join(inside("two", "shop"), "azure-sign-in.md"), "utf8"), NOTE);
  assert.match(fs.readFileSync(path.join(inside("two", "shop"), "MEMORY.md"), "utf8"), /^- \[Azure sign in\]\(azure-sign-in\.md\)/);
  fs.rmSync(path.join(inside("two", "shop"), "azure-sign-in.md"));
  await notebook.catchUp([fresh], () => true);
  assert.equal(fs.existsSync(path.join(inside("two", "shop"), "azure-sign-in.md")), false, "deleted there on purpose");
});

test("a rebuilt container gets nothing from outside its group", async () => {
  await share("api");
  await notebook.catchUp([box("one", "api")], () => false);
  assert.equal(fs.existsSync(inside("one", "api")), false);
});

test("the time of a change is not a change", () => {
  assert.equal(isSameNote(NOTE, NOTE.replace("  type", "  modified: 2026-12-22T10:00:00Z\n  type")), true);
  assert.equal(isSameNote(NOTE, `${NOTE}More.`), false);
});

test("a note without a head still gets one", () => {
  const { file, text, line } = copyFor({ file: "Odd name!.md", text: "Text\n", title: "Odd [name]", description: "", from: "shop", day: "2026-12-22" });
  assert.equal(file, "from-shop-odd-name-.md");
  assert.match(text, /^---\nname: from-shop-odd-name-\ndescription: "Odd \[name\]"\nshared-from: shop\n---\n[\s\S]*\nText\n$/);
  assert.equal(line, "- [Odd name](from-shop-odd-name-.md) (from shop)");
});

test("knows when a list is nearly too long for Claude Code", () => {
  assert.equal(isNearlyFull("- line\n".repeat(100)), false);
  assert.equal(isNearlyFull("- line\n".repeat(190)), true);
  assert.equal(isNearlyFull("x".repeat(24_000)), true);
});
