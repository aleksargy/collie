// Agents inside dev containers. A container has its own Claude Code, which `claude agents` on this
// computer knows nothing about, so Collie asks the claude in there, through docker.

import { execFile } from "node:child_process";
import * as os from "node:os";
import * as path from "node:path";
import { parseAgents, type Agent } from "./agents.ts";
import { childEnv, isProgram, searchPath } from "./claude.ts";
import { withDetails } from "./host.ts";
import { isInside } from "./projects.ts";
import { endingOf, parse, type Ending } from "./transcripts.ts";

export interface Container {
  id: string;
  user: string;
  /** The project folder on this computer. */
  folder: string;
  /** Where the container has that folder, usually /workspace or /workspaces/<name>. */
  mount: string;
  /** Where Claude Code keeps its files in there, if VS Code tells it. */
  configDir?: string;
}

const DOCKER_DIRS = [path.join(os.homedir(), ".docker", "bin"), "/Applications/Docker.app/Contents/Resources/bin"];
export const FOLDER_LABEL = "devcontainer.local_folder";
/** The longest break before Collie asks again what gave no answer. */
const RETRY_MS = 30_000;
/** For so long, the last answer counts if there is no new one. */
const KEEP_MS = 60_000;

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
  /** What docker and each container said last. */
  private running: { containers: Container[]; at: number } = { containers: [], at: 0 };
  private readonly agents = new Map<string, { list: Agent[]; at: number }>();
  /** The last time that someone asked docker. */
  private question: { answer: Promise<Container[] | undefined>; at: number } | undefined;
  private readonly failing = new Map<string, { since: number; retryAt: number; problem: string }>();
  private readonly report: (problem: string) => void;

  constructor(report: (problem: string) => void) {
    this.report = report;
  }

  /** The dev containers that are running. An answer that docker gave after `since` will do. */
  async open(program: string, now: number, since = now): Promise<Container[]> {
    return (await this.askDocker(program, now, since)) ?? this.lastOpen(now);
  }

  async list(program: string, now: number): Promise<Agent[]> {
    const running = await this.askDocker(program, now, now);
    const lists = (running ?? this.lastOpen(now)).map(async (c) => {
      const agents = running && (await this.unlessItFails(c.id, now, () => ask(program, c)));
      if (agents) this.agents.set(c.id, { list: agents, at: now });
      const last = this.agents.get(c.id);
      return last && now - last.at < KEEP_MS ? last.list : [];
    });
    return (await Promise.all(lists)).flat();
  }

  /** How the last turn of a chat in the container ended. */
  async endingOf(program: string, c: Container, session: string): Promise<Ending | undefined> {
    try {
      const silent = this.failing.get("docker");
      if (silent) throw new Error(silent.problem);
      return endingOf((await docker(program, ["exec", ...inside(c), "sh", "-c", END, "sh", session])).split("\n"));
    } catch (e) {
      return { outcome: HAS_ENDED.test((e as Error).message) ? "open" : "unknown", at: Date.now() };
    }
  }

  private lastOpen(now: number): Container[] {
    return now - this.running.at < KEEP_MS ? this.running.containers : [];
  }

  /** Undefined if docker doesn't answer. */
  private askDocker(program: string, now: number, since: number): Promise<Container[] | undefined> {
    if (!this.question || this.question.at < since) this.question = { answer: this.unlessItFails("docker", now, () => this.ps(program, now)), at: now };
    return this.question.answer;
  }

  /**
   * One failure can be a hiccup, so the next round asks again. But docker may be closed, or a container may have no
   * claude, and then asking every few seconds would be a waste. So the breaks get as long as it has been failing.
   */
  private async unlessItFails<T>(what: string, now: number, work: () => Promise<T>): Promise<T | undefined> {
    const before = this.failing.get(what);
    if (before && now < before.retryAt) return undefined;
    try {
      const result = await work();
      this.failing.delete(what);
      return result;
    } catch (e) {
      const problem = (e as Error).message;
      if (!before) this.report(`${what === "docker" ? what : `Container ${what}`}: ${problem}`);
      const since = before?.since ?? now;
      this.failing.set(what, { since, retryAt: now + Math.min(now - since, RETRY_MS), problem });
      return undefined;
    }
  }

  private async ps(program: string, now: number): Promise<Container[]> {
    const ids = (await docker(program, ["ps", "-q", "--filter", `label=${FOLDER_LABEL}`])).split(/\s+/).filter(Boolean);
    const fresh = ids.filter((id) => !this.containers.has(id));
    if (fresh.length) {
      const details = JSON.parse(await docker(program, ["inspect", ...fresh])) as unknown[];
      fresh.forEach((id, i) => this.containers.set(id, readContainer(id, details[i])));
    }
    const containers = ids.map((id) => this.containers.get(id)!);
    this.running = { containers, at: now };
    return containers;
  }
}

/** `details` is one entry of what `docker inspect` prints. */
export function readContainer(id: string, details: unknown): Container {
  const { Config, Mounts } = details as {
    Config: { User?: string; Env?: string[]; Labels: Record<string, string> };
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
  const mount = nearest ? path.posix.join(nearest.Destination, path.relative(nearest.source, folder)) : "/workspace";
  const { CLAUDE_CONFIG_DIR: configDir } = remoteEnv({ Config }, mount);
  return { id, folder, mount, user: remoteUser(Config.Labels) ?? (Config.User || "root"), ...(configDir ? { configDir } : {}) };
}

/** What comes after `docker exec` for a script that looks into Claude Code's files. */
export function inside({ id, user, configDir }: Container): string[] {
  return ["-u", user, ...(configDir === undefined ? [] : ["-e", `CLAUDE_CONFIG_DIR=${configDir}`]), id];
}

/** `remoteEnv` of devcontainer.json. It can use the variables of the container and of this computer, and the project's folder. */
export function remoteEnv({ Config }: { Config: { Env?: string[]; Labels: Record<string, string> } }, mount: string): Record<string, string> {
  const own = Object.fromEntries((Config.Env ?? []).map((e) => [e.slice(0, e.indexOf("=")), e.slice(e.indexOf("=") + 1)]));
  const fill = (value: string) =>
    value
      .replaceAll("${localWorkspaceFolder}", Config.Labels[FOLDER_LABEL] ?? "")
      .replaceAll("${containerWorkspaceFolder}", mount)
      .replace(/\$\{(containerEnv|localEnv):([^}:]+)(?::([^}]*))?\}/g, (_, from: string, name: string, other = "") => (from === "localEnv" ? process.env : own)[name] ?? other);
  const env = metadataOf(Config.Labels).flatMap((p) => Object.entries(p.remoteEnv ?? {}));
  return Object.fromEntries(env.filter((e): e is [string, string] => typeof e[1] === "string").map(([name, value]) => [name, fill(value)]));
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

// The claude command if there is one, else the copy in the Claude Code extension that VS Code put there. What Claude
// Code's files say about its processes comes first, a line for each, see host.ts. And before that, the time.
const ASK = `
PATH="$PATH:$HOME/.local/bin:/usr/local/share/nvm/current/bin"
echo "now $(date +%s)"
awk 1 "\${CLAUDE_CONFIG_DIR:-$HOME/.claude}"/sessions/*.json 2>/dev/null
for c in "$(command -v claude)" $(ls -t "$HOME"/.vscode-server/extensions/anthropic.claude-code-*/resources/native-binary/claude 2>/dev/null); do
  if [ -x "$c" ] && out=$("$c" agents --json --all 2>/dev/null); then printf '%s' "$out"; exit 0; fi
done
echo "found no claude in there that can list its agents" >&2
exit 1`;

async function ask(program: string, c: Container): Promise<Agent[]> {
  const output = await docker(program, ["exec", ...inside(c), "sh", "-c", ASK]);
  const late = lateness(output, Date.now());
  const abouts = output.split("\n").filter((line) => line.startsWith("{")).map(parse);
  // Containers can share a ~/.claude. Then each lists the background agents of all of them, but only its own have a process.
  const own = parseAgents(output).filter((a) => a.pid !== undefined || isInMount(a.cwd, c));
  return own.map((a) => {
    const about = abouts.find(({ pid, sessionId }) => pid === a.pid && sessionId === a.sessionId);
    const { statusAt, ...agent } = withDetails({ ...a, cwd: toHost(a.cwd, c), container: c }, about ?? {});
    return { ...agent, startedAt: a.startedAt + late, ...(statusAt === undefined ? {} : { statusAt: statusAt + late }) };
  });
}

/** How far the container's clock is behind this computer's, in milliseconds. After a Mac has slept, that can be a lot. */
export function lateness(output: string, now: number): number {
  const time = Number(/^now (\d+)$/m.exec(output)?.[1]) * 1000;
  // It says only full seconds, and the answer takes a moment.
  return Math.abs(now - time) > 5000 ? now - time : 0;
}

const isInMount = (dir: string, c: Container) => !path.posix.relative(c.mount, dir).startsWith("..");

/** A folder in the container, as this computer knows it. */
export function toHost(dir: string, c: Container): string {
  return isInMount(dir, c) ? path.join(c.folder, path.posix.relative(c.mount, dir)) : c.folder;
}

/** What docker says when the container has stopped, and with it what ran in there. Anything else can be over in a moment. */
const HAS_ENDED = /no such container|is not running|cannot connect to the docker daemon/i;
const END = `tail -c 131072 "\${CLAUDE_CONFIG_DIR:-$HOME/.claude}"/projects/*/"$1.jsonl"`;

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
