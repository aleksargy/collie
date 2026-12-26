import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { after, beforeEach, test } from "node:test";
import type { Container } from "../src/containers.ts";
import { entryOf, foldersNamed, idOf, parseReading, readNotes, removeNote, rootOf, type Note } from "../src/notes.ts";
import { notesFolderOf, readNotesSetting, type NotesFolder } from "../src/notesFolder.ts";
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

beforeEach(() => {
  fs.rmSync(path.join(tmp, "claude config"), { recursive: true, force: true });
  for (const p of ["shop", "api"]) fs.rmSync(project(p), { recursive: true, force: true });
  for (const p of ["shop", "api", "my docs.site"]) fs.mkdirSync(path.join(project(p), ".git"), { recursive: true });
  fs.mkdirSync(memory("shop"), { recursive: true });
  fs.writeFileSync(path.join(memory("shop"), "azure-sign-in.md"), NOTE);
  fs.writeFileSync(path.join(memory("shop"), "MEMORY.md"), "- [Signing in to Azure](azure-sign-in.md) — use the device code\n");
});

const readAll = async (...chosen: NotesFolder[]) => (await readNotes(undefined, chosen))!.reading;
const readShop = async (): Promise<Note> => (await readAll()).notes.find((n) => n.root === project("shop"))!;

test("reads the notes of every project", async () => {
  const { sum, reading } = (await readNotes(undefined, []))!;
  assert.deepEqual(
    reading.notes.map(({ text: _, ...n }) => n),
    [{ root: project("shop"), folder: memory("shop"), file: "azure-sign-in.md", title: "Signing in to Azure" }],
  );
  assert.equal(reading.notes[0]!.text, NOTE);
  assert.equal(await readNotes(undefined, [], sum), undefined, "nothing changed, so nothing is read again");
  fs.appendFileSync(path.join(memory("shop"), "azure-sign-in.md"), "Ünd more.\n");
  assert.match((await readNotes(undefined, [], sum))!.reading.notes[0]!.text, /Ünd more\.\n$/);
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
    await removeNote({ folder: memory("shop"), file } as Note, entryOf(list("shop"), file).line);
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
  await removeNote({ folder: memory("shop"), file: "azure-sign-in.md" } as Note);
  assert.equal(fs.readFileSync(real, "utf8"), "- Signing in to Azure — use the device code\n");
  assert.equal(fs.lstatSync(at).isSymbolicLink(), true);
});

test("a reading that was cut off counts for nothing", () => {
  // As wc prints it on a Mac, which puts spaces in front.
  const good = "/c/projects\n/c/projects/-p-shop/\n\n\n       5 /c/projects/-p-shop/memory/a.md\n       6 /c/projects/-p-shop/memory/b c.md\n      11 total\n\nhelloä you";
  const { dirs, notes } = parseReading(Buffer.from(good));
  assert.deepEqual([dirs, notes], [["-p-shop"], []], "this computer has no such project");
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

// Notes in a folder that the project's settings name

const settings = (name: string, folder: unknown, file = "settings.json") => {
  fs.mkdirSync(path.join(project(name), ".claude"), { recursive: true });
  fs.writeFileSync(path.join(project(name), ".claude", file), JSON.stringify({ autoMemoryDirectory: folder }));
};
const devcontainer = (name: string, text: string) => {
  fs.mkdirSync(path.join(project(name), ".devcontainer"), { recursive: true });
  fs.writeFileSync(path.join(project(name), ".devcontainer", "devcontainer.json"), text);
};
const chosenBy = async (name: string, container?: Container) => {
  const setting = await readNotesSetting(project(name));
  return setting && notesFolderOf(project(name), setting, container);
};
const place = async (name: string, container?: Container) => {
  const { folder, isInContainer } = (await chosenBy(name, container)) ?? {};
  return [folder, isInContainer];
};

test("a project can have its notes in a folder of its own", async () => {
  assert.deepEqual(await place("api"), [undefined, undefined]);
  settings("api", "~/api notes/");
  assert.deepEqual(await place("api"), [path.join(os.homedir(), "api notes"), false]);
  settings("api", path.join(tmp, "api notes"), "settings.local.json");
  assert.deepEqual(await place("api"), [path.join(tmp, "api notes"), false], "the file that is only for this computer wins");
  for (const odd of ["notes", "", 3]) {
    settings("api", odd, "settings.local.json");
    assert.deepEqual(await place("api"), [path.join(os.homedir(), "api notes"), false], "Claude Code ignores that one");
  }
});

test("a folder in a dev container is found on this computer too, whether the container runs or not", async () => {
  settings("api", "/workspace/.claude/memory");
  const here = [path.join(project("api"), ".claude", "memory"), false];
  devcontainer("api", `{
    // "workspaceMount": "source=/x,target=/old",
    "workspaceMount": "source=\${localWorkspaceFolder},target=/workspace,type=bind,consistency=delegated",
    "workspaceFolder": "/workspace",
  }`);
  assert.deepEqual(await place("api"), here);
  devcontainer("api", `{ "dockerComposeFile": "compose.yml", "workspaceFolder": "/workspace" }`);
  assert.deepEqual(await place("api"), here);
  devcontainer("api", "{}");
  assert.deepEqual(await place("api"), ["/workspace/.claude/memory", true], "nobody can tell where that is until the container runs");
  assert.deepEqual(await place("api", box("one", "api", "/workspace")), here);
  settings("api", "/workspaces/api/notes");
  assert.deepEqual(await place("api"), [path.join(project("api"), "notes"), false], "where a container has the project if nothing else is said");
});

test("only what is in the chosen folder counts then", async () => {
  settings("shop", path.join(tmp, "elsewhere"));
  const [shop, api] = [(await chosenBy("shop"))!, { root: project("api"), folder: path.join(tmp, "elsewhere"), isInContainer: false }];
  assert.deepEqual((await readAll(shop)).notes, [], "Claude doesn't look in the usual place any more");
  fs.mkdirSync(path.join(tmp, "elsewhere"), { recursive: true });
  fs.writeFileSync(path.join(tmp, "elsewhere", "MEMORY.md"), "- [Paying](pay.md)\n");
  fs.writeFileSync(path.join(tmp, "elsewhere", "pay.md"), "With a card");
  const seen = async (...chosen: NotesFolder[]) => (await readAll(...chosen)).notes.map((n) => [path.basename(n.root), n.title, n.folder]);
  assert.deepEqual(await seen(shop), [["shop", "Paying", path.join(tmp, "elsewhere")]]);
  assert.deepEqual((await seen(shop, api)).map(([name]) => name), ["shop", "api"], "two projects can have the same one");
  assert.deepEqual(await seen({ ...shop, folder: memory("shop") }), [["shop", "Signing in to Azure", memory("shop")]], "the usual one, but by its name");
});

// A stand-in for docker: every container is a folder with its own ~/.claude in it.
const bin = path.join(tmp, "bin");
fs.mkdirSync(bin);
fs.writeFileSync(
  path.join(bin, "docker"),
  `#!/bin/sh\nshift; [ "$1" = -i ] && shift; shift 2; id=$1; shift\nHOME="${tmp}/home of $id" CLAUDE_CONFIG_DIR="${tmp}/claude config/$id" exec "$@"\n`,
  { mode: 0o755 },
);
process.env.PATH = `${bin}:${process.env.PATH}`;
const box = (id: string, name: string, mount = `/workspaces/${name}`) => ({ id, user: "dev", folder: project(name), mount });
const write = (folder: string, file: string, text: string) => {
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, file), text);
};

test("reads and deletes the notes in a container", async () => {
  const inside = path.join(tmp, "claude config", "one", "projects", "-workspaces-shop", "memory");
  write(inside, "a.md", NOTE);
  const [note] = (await readNotes(box("one", "shop"), []))!.reading.notes;
  assert.deepEqual([note!.root, note!.folder, note!.title, note!.container?.id], [project("shop"), inside, "Azure sign in", "one"]);
  assert.notEqual(idOf(note!), idOf({ ...note!, container: undefined } as unknown as Note));
  await removeNote(note!);
  assert.equal(fs.existsSync(path.join(inside, "a.md")), false);
});

test("a folder that only the container has is read in there, and only for its own project", async () => {
  settings("shop", "~/my notes");
  devcontainer("shop", "{}");
  const chosen = (await chosenBy("shop", box("one", "shop")))!;
  assert.deepEqual([chosen.folder, chosen.isInContainer], ["~/my notes", true]);
  const inside = path.join(tmp, "home of one", "my notes");
  write(inside, "a.md", NOTE);
  assert.deepEqual((await readNotes(box("one", "shop"), [chosen]))!.reading.notes.map((n) => [n.folder, n.title]), [[inside, "Azure sign in"]]);
  assert.deepEqual((await readNotes(box("one", "api"), [chosen]))!.reading.notes, []);
  assert.deepEqual((await readAll(chosen)).notes, [], "those on this computer aren't what Claude has in there");
});
