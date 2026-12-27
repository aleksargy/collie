// Collie's window shows one project at a time, and changes the project without stopping any chat.
//
// When the first folder of a window changes, VS Code restarts the window's extensions, and every chat stops. So
// the first folder is an empty one that always stays, and the project is the second. But Claude Code starts its
// chats in the first folder, and looks for old ones there. Two things put that right:
// - It can start its chats through another program (the setting claudeCode.claudeProcessWrapper). Collie's goes to
//   the project's folder first, or into its dev container.
// - Its folder for the chats of that empty folder is a link to the one of the project on show.

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { HOOK_SETTINGS } from "./asks.ts";
import { ALWAYS, CALM } from "./calm.ts";
import { quote } from "./shell.ts";
import { notesDirOf } from "./notes.ts";
import { defaultConfigDir, dirNameOf } from "./projects.ts";
import { isAlive } from "./shared.ts";
import { isFromExtension, newestFirst } from "./transcripts.ts";

const HOME = ".collie";
const PREFIX = "window-";
/** VS Code shows this name above the list of files. */
const FILE = "Files.code-workspace";
export const TITLE = "window.title";
/** What it was up to version 0.6. */
const OLD_FILE = "Collie.code-workspace";
/** Where the old chats of a container's project are copied to. They stay when the container is gone. */
const COPIES = "copies";
/** The name of the terminal that opens where the project is. Also in package.json. */
const TERMINAL = "Project";
/** The mark on a project that the person trusts. */
const TRUSTED = "trusted";
/** While this is there, new chats wait. It holds the id of the process that put it there, in case that one is gone. */
const WAIT = "wait";
/** Holds the id of the old chat that has started last. The time of this file and of the next one says when. */
const RESUMED = "resumed";
/** Written when a new chat starts and it is clear in which project. */
const BEGUN = "begun";
/** The chats that Collie itself runs right now, each with the id of its program. */
const RUNNING = "running";
/** More settings for every chat, so that Collie can answer what it asks. See asks.ts. */
const HOOK = "asks.json";

const PROGRAM = `#!/bin/sh
# Written by Collie, which has the setting claudeCode.claudeProcessWrapper point here.
# In Collie's window, a chat starts in the project on show, and an old chat in the project it belongs to.
# In all other windows this changes nothing, but for a chat that Collie itself runs right now: two programs with the same
# chat would each know only half of it.
here=$(dirname "$0") before=
for arg; do
  chat=
  case $arg in --resume=*) chat=\${arg#--resume=} ;; esac
  [ "$before" = --resume ] && chat=$arg
  before=$arg
  [ "$chat" ] && by=$(cat "$here/${RUNNING}/$chat" 2>/dev/null) && kill -0 "$by" 2>/dev/null || continue
  echo "Collie is running this chat right now, so it can't be open here as well. Click it in Collie to read along and to answer. Once Claude is done, it opens here." >&2
  exit 1
done
[ . -ef "$here/${HOME}" ] || exec "$@"
wait_for() {
  while [ -e "$1/${WAIT}" ] && kill -0 "$(cat "$1/${WAIT}")" 2>/dev/null; do sleep 0.1; done
}
project=$here/open claude=$1 before= chat= sources= asks=
for arg; do
  shift
  case $arg in
    --resume=*) chat=\${arg#--resume=} ;;
    --setting-sources=*) sources=\${arg#--setting-sources=} ;;
    --permission-prompt-tool*) asks=yes ;;
    # Whether the empty folder is trusted. Collie asks for each project instead, see trust.ts.
    workspace-trust) project= ;;
  esac
  case $before in
    --resume) chat=$arg ;;
    --setting-sources) sources=$arg ;;
  esac
  before=$arg
  # Claude Code adds the project on show to every chat, also to those of other projects.
  case $arg in --add-dir=*)
    for p in "$here"/projects/*; do
      [ "$arg" = "--add-dir=$(readlink "$p/folder")" ] && continue 2
    done ;;
  esac
  set -- "$@" "$arg"
done
[ "$asks" ] && [ -s "$here/${HOOK}" ] && set -- "$@" --settings "$(cat "$here/${HOOK}")"
if [ "$chat" ]; then
  echo "$chat" >"$here/${RESUMED}"
  for p in "$here"/projects/*; do [ -f "$p/chats/$chat.jsonl" ] && project=$p; done
elif [ "$project" ]; then
  # While another project comes on show, it isn't clear yet which one a new chat is for.
  wait_for "$here"
fi
[ "$project" ] && project=$(cd "$project" && pwd -P)
# From here on, someone can go to another project, and this one still starts where they asked for it.
[ "$chat" ] || [ ! "$project" ] || : >"$here/${BEGUN}"
# The project's container can still be starting.
[ "$project" ] && wait_for "$project"
[ -x "$project/start" ] || exec "$@"
# A project's settings can run programs, so they are only for projects that the person trusts. Asking Claude Code
# takes a moment, so Collie leaves a mark once it has.
if [ "$sources" != user ] && [ ! -e "$project/${TRUSTED}" ]; then
  case $("$project/start" "$claude" --setting-sources user workspace-trust --json 2>/dev/null </dev/null) in
    *'"trusted":false'*)
      echo "Claude Code doesn't work in this project until you say that you trust it. To be asked again, click the + beside it in Collie." >&2
      exit 1 ;;
  esac
fi
exec "$project/start" "$@"
`;

const START_HERE = `#!/bin/sh
# Written by Collie. Starts Claude Code in this project.
cd "$(dirname "$0")/folder" && cd "$(pwd -P)" && exec "$@"
`;

export class OneWindow {
  readonly dir: string;
  /** What VS Code opens. */
  file: string;
  /** The empty first folder. */
  readonly home: string;
  /** What Claude Code starts its chats through. */
  readonly program: string;
  /** Whether the person started this chat through Collie. Claude Code takes those for the chats of a script. */
  isOwn = (_session: string): boolean => false;
  private readonly transcripts: string;

  /**
   * The one that is there, or else a new one. A new one gets a new name each time, because VS Code remembers the
   * open tabs and the chat of a window by its name, also when its files are long gone.
   */
  static in(storage: string): OneWindow {
    const names = fs.existsSync(storage) ? fs.readdirSync(storage).filter((n) => n.startsWith(PREFIX)).sort() : [];
    return new OneWindow(path.join(storage, names[0] ?? `${PREFIX}${randomBytes(4).toString("hex")}`));
  }

  constructor(dir: string, configDir = defaultConfigDir()) {
    this.dir = dir;
    const old = path.join(dir, OLD_FILE);
    this.file = fs.existsSync(old) ? old : path.join(dir, FILE);
    this.home = path.join(dir, HOME);
    this.program = path.join(dir, "claude");
    this.transcripts = path.join(configDir, "projects");
  }

  /** The project on show, or the one that will be when the window opens. */
  get shown(): string | undefined {
    return readLink(path.join(this.dir, "open", "folder"));
  }

  /** Writes what the window needs. Leaves the window's own file alone if there is one, because VS Code writes to it too. */
  prepare(): void {
    fs.mkdirSync(this.home, { recursive: true });
    fs.mkdirSync(path.join(this.dir, "projects"), { recursive: true });
    fs.writeFileSync(path.join(this.dir, HOOK), HOOK_SETTINGS);
    writeProgram(this.program, PROGRAM);
    this.forgetEnded();
    const history = path.join(this.transcripts, dirNameOf(fs.realpathSync(this.home)));
    fs.mkdirSync(this.transcripts, { recursive: true });
    // Chats that were started here before Collie had put its program in place.
    if (fs.lstatSync(history, { throwIfNoEntry: false })?.isDirectory()) fs.renameSync(history, `${history}-${Date.now()}`);
    link(path.join(this.dir, "open", "chats"), history);
  }

  /** Whether its file is still called what it was up to version 0.6. For VS Code, a file with another name is another window. */
  get hasOldName(): boolean {
    return path.basename(this.file) === OLD_FILE;
  }

  takeNewName(): void {
    const file = path.join(this.dir, FILE);
    fs.renameSync(this.file, file);
    this.file = file;
  }

  /** For opening the window: writes its file anew, with this project in it. */
  write(root: string, isCalm: boolean): void {
    this.prepare();
    const system = { darwin: "osx", win32: "windows" }[process.platform as string] ?? "linux";
    const settings = {
      // Hides the first folder in the list of files.
      "files.exclude": { [`**/${HOME}`]: true },
      // Without this, VS Code asks which of the two folders a new terminal is for.
      "terminal.integrated.cwd": path.join(this.dir, "open", "folder"),
      [`terminal.integrated.defaultProfile.${system}`]: TERMINAL,
      // Otherwise the window has the name of this file. It changes with the project.
      [TITLE]: path.basename(root),
      ...ALWAYS,
      ...(isCalm ? CALM : {}),
    };
    fs.writeFileSync(this.file, `${JSON.stringify({ folders: [{ path: HOME }, { path: root }], settings }, null, 2)}\n`);
  }

  /** From now on, new chats start in this project. `start` is as in `know`. */
  show(root: string, start?: string): void {
    this.know(root, start);
    link(this.projectDir(root), path.join(this.dir, "open"));
  }

  /** Writes down how the project's chats start. `start` is a script that starts them somewhere else, in a container. */
  know(root: string, start = START_HERE): void {
    const project = this.projectDir(root);
    fs.mkdirSync(project, { recursive: true });
    link(root, path.join(project, "folder"));
    if (readFile(this.startOf(root)) !== start) {
      this.setTrusted(root, false); // another container, for example
      writeProgram(this.startOf(root), start);
    }
    const chats = start === START_HERE ? path.join(this.transcripts, notesDirOf(root)) : path.join(project, COPIES);
    if (start !== START_HERE && !fs.existsSync(chats) && fs.existsSync(this.keptOf(project))) fs.renameSync(this.keptOf(project), chats);
    fs.mkdirSync(chats, { recursive: true });
    link(chats, this.chatsOf(root));
  }

  /** Like `show`, but its chats start the way they did the last time. */
  showAsBefore(root: string): void {
    if (fs.existsSync(this.projectDir(root))) link(this.projectDir(root), path.join(this.dir, "open"));
    else this.show(root);
  }

  /** From now on new chats wait, or with `root` all chats of this project, until it is clear where they start. */
  hold(root?: string): void {
    fs.writeFileSync(root === undefined ? path.join(this.dir, WAIT) : this.waitFileOf(root), String(process.pid));
  }

  release(root?: string): void {
    fs.rmSync(root === undefined ? path.join(this.dir, WAIT) : this.waitFileOf(root), { force: true });
  }

  /** From now on this chat doesn't open in Claude Code's chat, because Collie runs it. */
  begins(session: string, pid: number): void {
    fs.mkdirSync(path.join(this.dir, RUNNING), { recursive: true });
    fs.writeFileSync(path.join(this.dir, RUNNING, session), String(pid));
  }

  ends(session: string): void {
    fs.rmSync(path.join(this.dir, RUNNING, session), { force: true });
  }

  /** VS Code can end before they do. After a restart of the computer, another program can have the same number. */
  private forgetEnded(): void {
    const dir = path.join(this.dir, RUNNING);
    const bootedAt = Date.now() - os.uptime() * 1000;
    for (const session of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
      const file = path.join(dir, session);
      if (!isAlive(Number(readFile(file))) || (fs.statSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0) < bootedAt) this.ends(session);
    }
  }

  waitFileOf(root: string): string {
    return path.join(this.projectDir(root), WAIT);
  }

  /** For the terminals of the project that wait until its container is back. */
  stoppedOf(root: string): string {
    return path.join(this.projectDir(root), "stopped");
  }

  /** When this old chat last started, unless another one has since. */
  resumedAt(chat: string): number | undefined {
    const file = path.join(this.dir, RESUMED);
    return readFile(file)?.trim() === chat ? fs.statSync(file).mtimeMs : undefined;
  }

  /** When a new chat last started in this window. */
  get begunAt(): number {
    return fs.statSync(path.join(this.dir, BEGUN), { throwIfNoEntry: false })?.mtimeMs ?? 0;
  }

  /** The script that starts Claude Code in the project. */
  startOf(root: string): string {
    return path.join(this.projectDir(root), "start");
  }

  isTrusted(root: string): boolean {
    return fs.existsSync(path.join(this.projectDir(root), TRUSTED));
  }

  /** Only for what Claude Code itself has said. */
  setTrusted(root: string, isTrusted: boolean): void {
    const mark = path.join(this.projectDir(root), TRUSTED);
    if (isTrusted) fs.writeFileSync(mark, "");
    else fs.rmSync(mark, { force: true });
  }

  /** The project's old chats. For a project in a container, Collie keeps copies here, because Claude Code can't look in there. */
  chatsOf(root: string): string {
    return path.join(this.projectDir(root), "chats");
  }

  /** The chats someone had in Claude Code's extension or through Collie, and not in a terminal or a script. The newest comes first, after `last`. */
  *chatsIn(root: string, last?: string): Generator<string> {
    const dir = this.chatsOf(root);
    const files = (fs.existsSync(dir) ? fs.readdirSync(dir) : []).filter((f) => f.endsWith(".jsonl")).map((f) => path.join(dir, f));
    for (const f of newestFirst(files, last && path.join(dir, `${last}.jsonl`))) {
      const session = path.basename(f, ".jsonl");
      if (isFromExtension(f) || this.isOwn(session)) yield session;
    }
  }

  /** Whether its chats ran in a container the last time. */
  isInContainer(root: string): boolean {
    return path.basename(readLink(this.chatsOf(root)) ?? "") === COPIES;
  }

  /** The copies of chats stay: when a container was deleted, there are no others. The next window takes them over. */
  remove(): void {
    const projects = path.join(this.dir, "projects");
    for (const project of fs.existsSync(projects) ? fs.readdirSync(projects).map((p) => path.join(projects, p)) : []) {
      const [from, to] = [path.join(project, COPIES), this.keptOf(project)];
      if (!fs.existsSync(from)) continue;
      fs.mkdirSync(to, { recursive: true });
      for (const chat of fs.readdirSync(from)) fs.renameSync(path.join(from, chat), path.join(to, chat));
    }
    if (fs.existsSync(this.home)) fs.rmSync(path.join(this.transcripts, dirNameOf(fs.realpathSync(this.home))), { force: true });
    fs.rmSync(this.dir, { recursive: true, force: true });
  }

  /** Where the copies of a project's chats are while there is no window. */
  private keptOf(project: string): string {
    return path.join(path.dirname(this.dir), COPIES, path.basename(project));
  }

  private projectDir(root: string): string {
    return path.join(this.dir, "projects", createHash("sha256").update(root).digest("hex").slice(0, 16));
  }
}

/** Whether this is a program of Collie's for `claudeCode.claudeProcessWrapper`, maybe one that is long gone or from another computer. */
export function isCollies(program: string): boolean {
  return /[\\/]aleksargy\.collie[\\/]window-[0-9a-f]+[\\/]claude$/.test(program);
}

function writeProgram(file: string, text: string): void {
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text, { mode: 0o700 });
  fs.renameSync(tmp, file); // a chat that starts right now never sees half of it
}

/** Points the link `at` to `target`, in one step. */
function link(target: string, at: string): void {
  if (readLink(at) === target) return;
  const tmp = `${at}.${process.pid}.tmp`;
  fs.rmSync(tmp, { force: true });
  fs.symlinkSync(target, tmp);
  fs.renameSync(tmp, at);
}

function readFile(file: string): string | undefined {
  try {
    return fs.readFileSync(file, "utf8");
  } catch {
    return undefined;
  }
}

function readLink(file: string): string | undefined {
  try {
    return fs.readlinkSync(file);
  } catch {
    return undefined;
  }
}

/** The script that starts Claude Code in a container. `command` is all that comes before Claude Code's own arguments. */
export function startScript(command: string[]): string {
  const [docker, exec, ...rest] = command.map(quote);
  return `#!/bin/sh
# Written by Collie. Starts Claude Code in this project's dev container.
shift # the claude of this computer
set -- ${rest.join(" ")} "$@"
# What Claude Code's extension tells its chats, but not where this computer keeps things or who is signed in here.
for name in $(env | sed -n 's/^\\(CLAUDE_[A-Za-z0-9_]*\\)=.*/\\1/p' | grep -v -e CONFIG_DIR -e TMPDIR -e TOKEN -e KEY); do
  set -- -e "$name" "$@"
done
exec ${docker} ${exec} "$@"
`;
}
