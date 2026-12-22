// Agents inside dev containers. A container has its own Claude Code, which `claude agents` on this
// computer knows nothing about, so Collie asks the claude in there, through docker.

import { execFile } from "node:child_process";
import * as os from "node:os";
import * as path from "node:path";
import { parseAgents, type Agent } from "./agents.ts";
import { childEnv, isProgram, searchPath } from "./claude.ts";
import { isInside } from "./projects.ts";

export interface Container {
  id: string;
  user: string;
  /** The project folder on this computer. */
  folder: string;
  /** Where the container has that folder, usually /workspace or /workspaces/<name>. */
  mount: string;
}

const DOCKER_DIRS = [path.join(os.homedir(), ".docker", "bin"), "/Applications/Docker.app/Contents/Resources/bin"];
export const FOLDER_LABEL = "devcontainer.local_folder";
const RETRY_MS = 30_000;

export function findDocker(dirs = [searchPath(), ...DOCKER_DIRS].join(path.delimiter)): string | undefined {
  const exe = process.platform === "win32" ? "docker.exe" : "docker";
  return dirs.split(path.delimiter).map((d) => path.join(d, exe)).find(isProgram);
}

export function docker(program: string, args: string[], timeout = 5_000): Promise<string> {
  return new Promise((resolve, reject) => {
    const options = { env: childEnv(), timeout, maxBuffer: 16 * 1024 * 1024 };
    execFile(program, args, options, (error, stdout, stderr) => {
      if (error) reject(new Error(stderr.trim() || error.message));
      else resolve(stdout);
    });
  });
}

/** Reads the agents of every running dev container. What goes wrong here never holds up the rest of the list. */
export class ContainerAgents {
  private readonly containers = new Map<string, Container>();
  private readonly last = new Map<string, { agents: Agent[]; at: number }>();
  private readonly retryAt = new Map<string, number>();
  private readonly report: (problem: string) => void;

  constructor(report: (problem: string) => void) {
    this.report = report;
  }

  /** The dev containers that are running. */
  async open(program: string, now: number): Promise<Container[]> {
    return (await this.unlessItJustFailed("docker", now, () => this.running(program))) ?? [];
  }

  async list(program: string, now: number): Promise<Agent[]> {
    const lists = (await this.open(program, now)).map(async (c) => {
      const agents = await this.unlessItJustFailed(c.id, now, () => ask(program, c));
      if (agents) this.last.set(c.id, { agents, at: now });
      const last = this.last.get(c.id);
      return last && now - last.at < RETRY_MS * 2 ? last.agents : [];
    });
    return (await Promise.all(lists)).flat();
  }

  /** Docker may be closed, or a container may have no claude. Asking again every few seconds would be a waste. */
  private async unlessItJustFailed<T>(what: string, now: number, work: () => Promise<T>): Promise<T | undefined> {
    if (now < (this.retryAt.get(what) ?? 0)) return undefined;
    try {
      const result = await work();
      this.retryAt.delete(what);
      return result;
    } catch (e) {
      if (!this.retryAt.has(what)) this.report(`${what === "docker" ? what : `Container ${what}`}: ${(e as Error).message}`);
      this.retryAt.set(what, now + RETRY_MS);
      return undefined;
    }
  }

  private async running(program: string): Promise<Container[]> {
    const ids = (await docker(program, ["ps", "-q", "--filter", `label=${FOLDER_LABEL}`])).split(/\s+/).filter(Boolean);
    const fresh = ids.filter((id) => !this.containers.has(id));
    if (fresh.length) {
      const details = JSON.parse(await docker(program, ["inspect", ...fresh])) as unknown[];
      fresh.forEach((id, i) => this.containers.set(id, readContainer(id, details[i])));
    }
    return ids.map((id) => this.containers.get(id)!);
  }
}

/** `details` is one entry of what `docker inspect` prints. */
export function readContainer(id: string, details: unknown): Container {
  const { Config, Mounts } = details as {
    Config: { User?: string; Labels: Record<string, string> };
    Mounts?: { Source?: string; Destination?: string }[];
  };
  const folder = Config.Labels[FOLDER_LABEL]!;
  // Docker Desktop can put /host_mnt in front of a path on the Mac.
  const inside = (Mounts ?? []).flatMap(({ Source, Destination }) => {
    const source = Source?.replace(/^\/host_mnt(?=\/)/, "");
    // For a folder further down in a git repository, the whole repository is there.
    return source && Destination && isInside(folder, source) ? [{ source, Destination }] : [];
  });
  const nearest = inside.sort((a, b) => b.source.length - a.source.length)[0];
  const mount = nearest && path.posix.join(nearest.Destination, path.relative(nearest.source, folder));
  return { id, folder, mount: mount ?? "/workspace", user: remoteUser(Config.Labels) ?? (Config.User || "root") };
}

/** What devcontainer.json and the parts it uses say. Later parts win: https://containers.dev/implementors/spec/#merge-logic */
interface Metadata {
  remoteUser?: string;
  containerUser?: string;
  remoteEnv?: Record<string, string | null>;
}

export function metadataOf(labels: Record<string, string>): Metadata[] {
  try {
    return [JSON.parse(labels["devcontainer.metadata"] ?? "[]")].flat() as Metadata[];
  } catch {
    return [];
  }
}

/** The user VS Code works as in there. */
function remoteUser(labels: Record<string, string>): string | undefined {
  const last = (key: "remoteUser" | "containerUser") => metadataOf(labels).map((p) => p[key]).filter(Boolean).at(-1);
  return last("remoteUser") ?? last("containerUser");
}

// The claude command if there is one, else the copy in the Claude Code extension that VS Code put there.
const ASK = `
PATH="$PATH:$HOME/.local/bin:/usr/local/share/nvm/current/bin"
for c in "$(command -v claude)" $(ls -t "$HOME"/.vscode-server/extensions/anthropic.claude-code-*/resources/native-binary/claude 2>/dev/null); do
  if [ -x "$c" ] && out=$("$c" agents --json --all 2>/dev/null); then printf '%s' "$out"; exit 0; fi
done
echo "found no claude in there that can list its agents" >&2
exit 1`;

async function ask(program: string, c: Container): Promise<Agent[]> {
  const agents = parseAgents(await docker(program, ["exec", "-u", c.user, c.id, "sh", "-c", ASK]));
  return agents.map((a) => ({ ...a, cwd: toHost(a.cwd, c), container: c }));
}

/** A folder in the container, as this computer knows it. */
export function toHost(dir: string, c: Container): string {
  const rel = path.posix.relative(c.mount, dir);
  return rel.startsWith("..") ? c.folder : path.join(c.folder, rel);
}

/** The container's processes as "pid parent" lines, like `ps`, which small images don't have. */
export function containerProcesses(program: string, c: Container): Promise<string> {
  const script = `for s in /proc/[0-9]*/status; do awk '/^Pid:|^PPid:/ {printf "%s ", $2} END {print ""}' "$s" 2>/dev/null; done; true`;
  return docker(program, ["exec", "-u", c.user, c.id, "sh", "-c", script]);
}

/**
 * The project folder behind a Dev Containers window. Its address holds that folder in hex, as plain text
 * or as JSON with a hostPath. This isn't documented. Without it, a click can't find the container's window.
 */
export function folderOfAuthority(authority: string): string | undefined {
  const hex = /^dev-container\+([0-9a-f]+)/i.exec(authority)?.[1];
  if (!hex) return undefined;
  const text = Buffer.from(hex, "hex").toString("utf8");
  if (!text.startsWith("{")) return text;
  try {
    return (JSON.parse(text) as { hostPath?: string }).hostPath;
  } catch {
    return undefined;
  }
}
