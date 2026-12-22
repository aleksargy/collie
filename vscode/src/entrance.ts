// The way into a project's dev container from Collie's window, so that the container needs no window of its own.

import * as fs from "node:fs";
import * as path from "node:path";
import { docker, FOLDER_LABEL, metadataOf, readContainer, type Container } from "./containers.ts";
import { dirNameOf } from "./notes.ts";
import { projectOf } from "./projects.ts";
import { run } from "./shell.ts";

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
if command -v bash; then exec bash -lc "$go" claude "$@"; fi
exec sh -lc "$go" claude "$@"`;

/** Starts Claude Code in there. Its arguments come after this. */
export function claudeIn(e: Entrance, flags: "-i" | "-it"): string[] {
  return [...execIn(e, flags), "sh", "-c", CLAUDE, "claude"];
}

const SHELL = `
shell=$(getent passwd "$(id -un)" 2>/dev/null | cut -d: -f7)
case $shell in "" | /bin/sh) shell=$(command -v bash || echo /bin/sh) ;; esac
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

const CHATS = `
cd "\${CLAUDE_CONFIG_DIR:-$HOME/.claude}/projects/$1" 2>/dev/null || exit 0
files=$(find . -maxdepth 1 -name '*.jsonl' -mmin "-$2")
[ -z "$files" ] || tar -cf - $files`;

/** Copies the chats that changed in the last minutes from the container into a folder on this computer. */
export async function copyChats({ container: c }: Entrance, to: string, minutes: number): Promise<void> {
  const packed = await run(c, CHATS, [dirNameOf(c.mount), String(minutes)]);
  if (packed.length) await run(undefined, `tar -xf - -C "$1"`, [to], packed);
}
