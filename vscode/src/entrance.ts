// The way into a project's dev container from Collie's window, so that the container needs no window of its own.

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { childEnv } from "./claude.ts";
import { docker, FOLDER_LABEL, metadataOf, readContainer, type Container } from "./containers.ts";
import { startScript } from "./oneWindow.ts";
import { dirNameOf, projectOf } from "./projects.ts";

export interface Entrance {
  docker: string;
  container: Container;
  /** What VS Code sets for everything it runs in there. */
  env: Record<string, string>;
}

/** What `docker inspect` says about a container, as far as it matters here. */
interface Details {
  Id: string;
  State?: { Running?: boolean; StartedAt?: string };
  Config: { Env?: string[]; Labels: Record<string, string> };
}

export function wantsContainer(root: string): boolean {
  return [".devcontainer", ".devcontainer.json"].some((f) => fs.existsSync(path.join(root, f)));
}

/** The project's dev container. One that is stopped only counts if the project still says that it wants one. */
export async function findEntrance(program: string, root: string): Promise<(Entrance & { isRunning: boolean }) | undefined> {
  const ids = (await docker(program, ["ps", "-a", "-q", "--filter", `label=${FOLDER_LABEL}`])).split(/\s+/).filter(Boolean);
  if (!ids.length) return undefined;
  const all = (JSON.parse(await docker(program, ["inspect", ...ids])) as Details[]).filter((d) => projectOf(d.Config.Labels[FOLDER_LABEL]!).root === root);
  const newest = all.sort((a, b) => (b.State?.StartedAt ?? "").localeCompare(a.State?.StartedAt ?? ""))[0];
  const found = all.find((d) => d.State?.Running) ?? (wantsContainer(root) ? newest : undefined);
  if (!found) return undefined;
  // The same short id that `docker ps` prints.
  const container = readContainer(found.Id.slice(0, 12), found);
  return { docker: program, container, env: remoteEnv(found, container.mount), isRunning: found.State?.Running ?? false };
}

export async function startContainer({ docker: program, container }: Entrance): Promise<void> {
  await docker(program, ["start", container.id], 120_000);
}

/** `remoteEnv` of devcontainer.json. It can use the variables of the container and of this computer, and the project's folder. */
export function remoteEnv({ Config }: Pick<Details, "Config">, mount: string): Record<string, string> {
  const own = Object.fromEntries((Config.Env ?? []).map((e) => [e.slice(0, e.indexOf("=")), e.slice(e.indexOf("=") + 1)]));
  const fill = (value: string) =>
    value
      .replaceAll("${localWorkspaceFolder}", Config.Labels[FOLDER_LABEL] ?? "")
      .replaceAll("${containerWorkspaceFolder}", mount)
      .replace(/\$\{(containerEnv|localEnv):([^}:]+)(?::([^}]*))?\}/g, (_, from: string, name: string, other = "") => (from === "localEnv" ? process.env : own)[name] ?? other);
  const env = metadataOf(Config.Labels).flatMap((p) => Object.entries(p.remoteEnv ?? {}));
  return Object.fromEntries(env.filter((e): e is [string, string] => typeof e[1] === "string").map(([name, value]) => [name, fill(value)]));
}

/** All that comes before what is to run in there. `flags`: "-i" to pass something in, "-it" for a terminal. */
export function execIn({ docker: program, container: c, env }: Entrance, flags: "-i" | "-it"): string[] {
  const look = flags === "-it" ? ["-e", "TERM", "-e", "COLORTERM"] : [];
  const variables = Object.entries(env).flatMap(([name, value]) => ["-e", `${name}=${value}`]);
  return [program, "exec", flags, "-u", c.user, "-w", c.mount, ...look, ...variables, c.id];
}

// VS Code's copy comes first: it is as new as the chat that talks to it. What someone's profile prints must not
// get between the two, so until claude starts, all output goes to stderr.
const CLAUDE = `
exec 4>&1 >&2
go='exec >&4 4>&-
PATH="$PATH:$HOME/.local/bin:/usr/local/share/nvm/current/bin"
for c in $(ls -t "$HOME"/.vscode-server/extensions/anthropic.claude-code-*/resources/native-binary/claude 2>/dev/null) "$(command -v claude)"; do
  [ -x "$c" ] && exec "$c" "$@"
done
echo "There is no Claude Code in this container." >&2
exit 127'
if command -v bash >/dev/null; then exec bash -lc "$go" claude "$@"; fi
exec sh -lc "$go" claude "$@"`;

/** Starts Claude Code in there. Its arguments come after this. */
export function claudeIn(e: Entrance, flags: "-i" | "-it"): string[] {
  return [...execIn(e, flags), "sh", "-c", CLAUDE, "claude"];
}

/** What `OneWindow.show` needs. */
export function startScriptOf(e: Entrance): string {
  return startScript(claudeIn(e, "-i"));
}

// Without any settings of its own, zsh starts with a page of questions. It asks when the folder that ZDOTDIR names
// has no settings either. So it gets one with a file in it, which cleans up after itself.
const SHELL = `
shell=$(getent passwd "$(id -un)" 2>/dev/null | cut -d: -f7)
case $shell in
  # The last two are for users that nobody is meant to sign in as.
  "" | /bin/sh | */nologin | */false) shell=$(command -v bash || echo /bin/sh) ;;
  */zsh)
    if [ -z "$ZDOTDIR" ] && ! ls ~/.zshenv ~/.zprofile ~/.zshrc ~/.zlogin 2>/dev/null | grep -q . && ZDOTDIR=$(mktemp -d); then
      echo 'rm -r "$ZDOTDIR"; unset ZDOTDIR' >"$ZDOTDIR/.zshenv"
      export ZDOTDIR
    fi ;;
esac
exec "$shell" -l`;

export function shellIn(e: Entrance): string[] {
  return [...execIn(e, "-it"), "sh", "-c", SHELL];
}

/**
 * VS Code tells the chat which file is open, by its place on this computer. So the project gets a second name
 * in the container, which is that place.
 */
export async function nameLikeHere({ docker: program, container: c }: Entrance): Promise<void> {
  if (!path.isAbsolute(c.folder) || c.folder === c.mount) return;
  const script = `[ -e "$1" ] || { mkdir -p "$(dirname "$1")" && ln -s "$2" "$1"; }`;
  await docker(program, ["exec", "-u", "root", c.id, "sh", "-c", script, "sh", c.folder, c.mount]);
}

/** What the script below ends with when the copy is of something else. */
const OTHER = 3;

/** The size, the time and the name of each chat. */
const CHATS = `
cd "\${CLAUDE_CONFIG_DIR:-$HOME/.claude}/projects/$1" 2>/dev/null || exit 0
find . -maxdepth 1 -name '*.jsonl' -mmin "-$2" -exec stat -c '%s %Y %n' {} +`;

// The part of the file $2 that starts at byte $3 and is $4 long. The $5 bytes before it must have the hash $6.
const PART = `
cd "\${CLAUDE_CONFIG_DIR:-$HOME/.claude}/projects/$1" || exit 1
[ "$5" = 0 ] || [ "$(tail -c "+$(($3 - $5 + 1))" "$2" | head -c "$5" | sha256sum | cut -d ' ' -f 1)" = "$6" ] || exit ${OTHER}
tail -c "+$(($3 + 1))" "$2" | head -c "$4"`;
/** How many bytes tell whether a copy is the start of the chat as it is now. */
const PROOF = 4096;
/** A copy that doesn't get any further for so long won't. */
const STUCK_MS = 20_000;

interface ChatFile {
  name: string;
  size: number;
  /** In seconds. */
  time: number;
}

/**
 * Copies the chats that changed in the last minutes from the container into a folder on this computer, the newest
 * ones first. After each one, it says which it was. A chat can have hundreds of megabytes, but only ever grows, so of
 * one that is there already, only the new part is copied.
 */
export async function* copyChats(e: Entrance, to: string, minutes: number): AsyncGenerator<string> {
  const slug = dirNameOf(e.container.mount);
  const { id, user } = e.container;
  const lines = (await docker(e.docker, ["exec", "-u", user, id, "sh", "-c", CHATS, "sh", slug, String(minutes)], 20_000)).split("\n").filter(Boolean);
  const files = lines.map((line): ChatFile => {
    const [size, time, ...name] = line.split(" ");
    return { size: Number(size), time: Number(time), name: path.basename(name.join(" ")) };
  });
  for (const file of files.sort((a, b) => b.time - a.time)) {
    await copyChat(e, slug, file, path.join(to, file.name));
    yield path.basename(file.name, ".jsonl");
  }
}

async function copyChat(e: Entrance, slug: string, { name, size, time }: ChatFile, to: string): Promise<void> {
  const has = fs.statSync(to, { throwIfNoEntry: false })?.size ?? 0;
  if (has === size) return;
  const isGrown = has > 0 && has < size && (await copyPart(e, slug, name, has, size, to));
  if (!isGrown) {
    const whole = `${to}.part`;
    fs.rmSync(whole, { force: true });
    await copyPart(e, slug, name, 0, size, whole);
    fs.renameSync(whole, to);
  }
  fs.utimesSync(to, time, time); // Claude Code sorts by it
}

/** Adds what comes after `from` to the file `to`. False if what is there isn't the start of the chat. */
export function copyPart({ docker: program, container: c }: Entrance, slug: string, name: string, from: number, size: number, to: string, stuck = STUCK_MS): Promise<boolean> {
  const proof = Math.min(from, PROOF);
  const args = [slug, name, from, size - from, proof, proof ? hashBefore(to, from, proof) : ""].map(String);
  const out = fs.openSync(to, "a", 0o600);
  return new Promise<boolean>((resolve, reject) => {
    const child = spawn(program, ["exec", "-u", c.user, c.id, "sh", "-c", PART, "sh", ...args], { env: childEnv(), stdio: ["ignore", out, "pipe"] });
    let problem = "";
    let last = from;
    const watch = setInterval(() => {
      const now = fs.fstatSync(out).size;
      if (now === last) child.kill();
      last = now;
    }, stuck);
    child.stderr!.on("data", (d: Buffer) => (problem += d));
    child.on("error", reject); // "close" comes after it
    child.on("close", (code) => {
      clearInterval(watch);
      if (code === OTHER) resolve(false);
      else if (code === 0 && fs.fstatSync(out).size === size) resolve(true);
      else reject(new Error(problem.trim() || `Only a part of ${name} arrived`));
    });
  }).finally(() => fs.closeSync(out));
}

function hashBefore(file: string, end: number, length: number): string {
  const bytes = Buffer.alloc(length);
  const fd = fs.openSync(file, "r");
  try {
    fs.readSync(fd, bytes, 0, length, end - length);
  } finally {
    fs.closeSync(fd);
  }
  return createHash("sha256").update(bytes).digest("hex");
}
