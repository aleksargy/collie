// What a chat has left running in the background after its answer. Claude Code counts a chat with a helper at work as busy,
// but not one that waits for a command. What was started and what has ended is in what it writes down of the chat. It doesn't
// document that (looked up in 2.1.358), so what doesn't fit is left out.

import { keyOf, type Agent } from "./agents.ts";
import { lateness } from "./containers.ts";
import { commandIn, partsOf } from "./ran.ts";
import { run } from "./shell.ts";
import { parse } from "./transcripts.ts";

/** A command or a helper that Claude started, and will hear of when it ends. */
export interface Task {
  id: string;
  /** What Claude calls it. */
  says: string;
  at: number;
  /** It has just ended, and Claude is about to hear of it. */
  isOver?: boolean;
}

interface Started extends Task {
  /** When it ends at the latest. */
  until: number;
  /** When it did end. */
  endedAt?: number;
}

/** Nobody can tell whether a command ever ends. So for longer than this, no chat counts as waiting for one. */
export const MOST_MS = 2 * 60 * 60_000;
/** Claude hears of the end right away, and is at work again. Its status is read a moment before the rest. */
const HEARS_MS = 5_000;
/** A chat gets its first status when its process starts. */
const START_MS = 1_000;

// The files can be big. What is still running was started near the end of them.
const FIND = `
cd "\${CLAUDE_CONFIG_DIR:-$HOME/.claude}/projects" 2>/dev/null || exit 0
files=$(ls -d ./*/"$1.jsonl" 2>/dev/null)
[ "$files" ] || exit 0
sum=$(ls -ln $files | cksum)
echo "$sum"
[ "$sum" = "$2" ] && exit 0
echo "now $(date +%s)"
for f in $files; do
  tail -c 30000000 "$f" | LC_ALL=C grep -E '"name":"(Bash|Monitor|Agent|Task)"|"backgroundTaskId":"|"isAsync":true|"timeoutMs":|"task_id":"|<task-notification>'
done
exit 0`;

/** Goes through what FIND prints. A container's clock can be `late`. */
export function readTasks(lines: string[], late = 0): Started[] {
  const tasks = new Map<string, Started & { use: string }>();
  const end = (id: string, at: number) => void (tasks.has(id) && (tasks.get(id)!.endedAt ??= at));
  for (const line of lines) {
    if (line.includes('"type":"assistant"')) continue;
    const { message, content, timestamp, toolUseResult, isSidechain } = parse(line);
    const at = Date.parse(String(timestamp)) + late;
    if (!at || isSidechain) continue;
    const said = (message as { content?: unknown } | undefined)?.content;
    for (const text of [content, said]) if (typeof text === "string") for (const id of endedIn(text)) end(id, at);
    if (!toolUseResult || typeof toolUseResult !== "object" || !Array.isArray(said)) continue;
    const { backgroundTaskId, isAsync, agentId, taskId, timeoutMs, persistent, task_id: stopped } = toolUseResult as Record<string, unknown>;
    if (typeof stopped === "string") end(stopped, at);
    // Only a monitor says how long it goes on.
    const id = backgroundTaskId ?? (isAsync === true ? agentId : typeof timeoutMs === "number" ? taskId : undefined);
    if (typeof id !== "string" || persistent === true) continue;
    const until = at + Math.min(MOST_MS, typeof timeoutMs === "number" ? timeoutMs : MOST_MS);
    tasks.set(id, { id, says: "", at, until, use: String((said[0] as { tool_use_id?: unknown } | undefined)?.tool_use_id) });
  }
  // A chat can have run thousands of commands, and only these few matter.
  const uses = new Map([...tasks.values()].map(({ use }) => [use, {} as Input]));
  for (const line of lines) {
    if (![...uses.keys()].some((use) => line.includes(`"id":"${use}"`))) continue;
    const { content } = (parse(line).message ?? {}) as { content?: { id?: string; input?: Input }[] };
    for (const { id = "", input } of Array.isArray(content) ? content : []) if (uses.has(id) && input) uses.set(id, input);
  }
  return [...tasks.values()].flatMap(({ use, ...task }) => {
    const { description, command } = uses.get(use)!;
    return typeof command === "string" && isEndless(command) ? [] : [{ ...task, says: String(description || command || "a command").split("\n")[0]! }];
  });
}

/** What Claude gave to the tool. */
interface Input {
  description?: unknown;
  command?: unknown;
}

/** Claude Code tells Claude in tags what has happened. One without a status is only a line that a monitor has seen. */
function endedIn(text: string): string[] {
  const told = text.match(/<task-notification>[^]*?<\/task-notification>/g) ?? [];
  return told.filter((t) => /<status>\w+<\/status>/.test(t)).flatMap((t) => [...t.matchAll(/<task-id>([^<]+)<\/task-id>/g)].map((m) => m[1]!));
}

const RUN = "(npm|pnpm|yarn|bun|deno task|make|just|task)( run)?( -\\S+)*";
/** Servers, and what watches files. They go on until someone stops them. */
const ENDLESS = [
  new RegExp(`^${RUN} (dev|start|serve|server|watch|preview|storybook|up)(:\\S+)?( |$)`),
  /^(vite|nodemon|ngrok|storybook|webpack-dev-server|http-server|live-server|serve|uvicorn|gunicorn|hypercorn|daphne|caddy|nginx|redis-server|postgres|mongod|mysqld|ptw|pytest-watch|watch|watchexec|entr)( (?!build\b|optimize\b|--version\b)|$)/,
  /^(next|nuxt|astro|remix|gatsby|expo|wrangler|vercel|netlify|fastapi|mint) (dev|start|develop|run)\b/,
  /^(ng|webpack|php artisan|hugo|jekyll|mkdocs) serve\b|^php -S |^http\.server\b|^(flask|streamlit|chainlit) run\b|^jupyter[ -](lab|notebook|server)\b|^celery\b.* (worker|beat)\b|^rails s(erver)?\b|^(\S*\/)?manage\.py runserver\b/,
  /^docker(-| )compose\b(?!.* (-d|--detach|--wait)\b).* up\b|^docker(-| )compose\b.* logs\b.* (-f|--follow)\b|^kubectl\b.* port-forward\b|^ssh\b.* -\w*[NLR]\b|^cloudflared tunnel\b|^tail\b.* (-\w*[fF]\w*|--follow)\b/,
  / --watch(All)?(=true)?( |$)|^(tsc|tsup|esbuild|rollup)\b.* -w\b|^cargo watch\b|^tsx watch\b/,
]; // prettier-ignore

/** Whether a command goes on until someone stops it, as far as anyone can tell by its name. */
export function isEndless(command: string): boolean {
  // A server that the shell puts aside is there for something else, such as a test, and ends with that.
  return partsOf(command).some(({ text, then }) => then !== "&" && ENDLESS.some((looks) => looks.test(commandIn(text))));
}

export class Tasks {
  private readonly known = new Map<string, { sum: string; tasks: Started[]; statusAt: number | undefined }>();
  private readonly isIgnored: (id: string) => boolean;

  /** `isIgnored` tells those that the person doesn't want a chat to wait for. */
  constructor(isIgnored: (id: string) => boolean) {
    this.isIgnored = isIgnored;
  }

  /** What the chat still waits for, after its answer. */
  async of(agent: Agent, now = Date.now()): Promise<Task[]> {
    const { container, sessionId = "", startedAt, statusAt } = agent;
    // If nothing has happened since it was opened, it has started nothing, and what it had started before is gone.
    if (!/^[\w-]+$/.test(sessionId) || (statusAt !== undefined && statusAt < startedAt + START_MS)) return [];
    const key = keyOf(agent);
    const was = this.known.get(key);
    const isRunning = ({ at, until, endedAt = Infinity }: Started) => at > startedAt && now < Math.min(until, endedAt + HEARS_MS);
    // It says nothing new until Claude or one of the tasks is done.
    if (!was || was.statusAt !== statusAt || was.tasks.some(isRunning)) {
      const [sum = "", clock = "", ...lines] = (await run(container, FIND, [sessionId, was?.sum ?? ""])).toString("utf8").split("\n");
      this.known.set(key, { sum, tasks: was?.sum === sum ? was.tasks : readTasks(lines, container && lateness(clock, now)), statusAt });
    }
    return this.known.get(key)!.tasks.filter((t) => isRunning(t) && !this.isIgnored(t.id)).map(({ id, says, at, endedAt }) => ({ id, says, at, ...(endedAt === undefined ? {} : { isOver: true }) }));
  }
}
