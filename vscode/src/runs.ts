// Chats that Collie runs by itself, so that one can start in another project while the person stays where they are.
//
// Claude Code's extension only starts chats in the project on show, and other extensions can fill its box, but not send.
// So Collie starts Claude Code the way the extension does, and talks to it the same way: one JSON object a line, see
// https://code.claude.com/docs/en/headless. When Claude is done, the program ends, and the chat opens like any other.

import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { OWN, type Agent } from "./agents.ts";
import { askOf, rulesIn, type Asks, type Decision } from "./asks.ts";
import { childEnv } from "./claude.ts";
import type { Container } from "./containers.ts";
import { SharedMap } from "./sharedMap.ts";
import { titleFrom } from "./typed.ts";
import { parse } from "./transcripts.ts";

/** Once Claude has answered and its last helper is done, it says one more thing. If that doesn't come, this is how long to wait. */
const LAST_WORD_MS = 30_000;
/** What Claude Code calls what runs in the background and works by itself. */
const HELPERS = ["local_agent", "local_workflow"];
/** So long it has to stop by itself. */
const STOP_MS = 5000;
const KEEP_MS = 60 * 24 * 60 * 60_000;
/** For so long, a chat that is done counts as one that rests. After that, it is one of the project's old chats. */
const REST_MS = 48 * 60 * 60_000;

/** A chat that Collie started, or went on with. */
export interface Run {
  root: string;
  /** How it began. Until Claude Code has written that down, it is the chat's title. */
  text: string;
  startedAt: number;
  /** Missing while Claude is at work. */
  endedAt?: number;
  container?: Container;
  /** For one that looks at what another chat did: the id of that one. */
  reviews?: string;
}

export interface Wanted {
  root: string;
  text: string;
  /** To go on with this chat, which has this title. Without it, a new one starts. */
  chat?: { session: string; title: string } | undefined;
  reviews?: string;
  /** For a new one, unless the text says enough. */
  title?: string;
  /** Where the project's chats run, if not on this computer. */
  container?: Container | undefined;
  /** For Claude Code, besides those that every chat of Collie's gets. */
  args: string[];
  env?: NodeJS.ProcessEnv;
}

/** How it went. `answer` is the JSON that the chat was asked for. */
export interface End {
  isOk: boolean;
  text: string;
  answer?: unknown;
  problem?: string;
  /** The person has stopped it. */
  isStopped?: boolean;
  /** The model that wrote the most, and the tokens of all of them. */
  spent?: { model: string; tokens: number };
}

const ALWAYS = ["--output-format", "stream-json", "--verbose", "--input-format", "stream-json", "--setting-sources=user,project,local"];

/** For a chat that reads, changes nothing, and gives its answer in the form of `schema`. What isn't here is denied without a question. */
export const readerArgs = (schema: string) => [
  "--permission-mode=dontAsk",
  "--allowedTools", "Read,Grep,Glob,Bash(git diff:*),Bash(git log:*),Bash(git show:*),Bash(git status:*)",
  "--disallowedTools", "Edit,Write,NotebookEdit",
  "--json-schema", schema,
]; // prettier-ignore

/** Claude Code keeps a copy of each file before it changes it. It has to be asked to when no person is there. */
const COPIES = { CLAUDE_CODE_ENABLE_SDK_FILE_CHECKPOINTING: "true" };

/** One whose program is there. */
interface Live {
  child: ChildProcess;
  statusAt: number;
  isStopped?: boolean;
  /** Claude has answered. Its helpers can still be at work, and ask something. */
  hasAnswered?: boolean;
  /** How many helpers are at work. */
  helpers: number;
}

/** Who has to know which chats Collie runs right now. `pid` is their program. */
export interface Keeper {
  begins(session: string, pid: number): void;
  ends(session: string): void;
}

export class Runs {
  private readonly asks: Asks;
  private readonly keeper: Keeper;
  private readonly onChange: () => void;
  private readonly saved: SharedMap<Run>;
  private readonly live = new Map<string, Live>();

  /** `file` holds the list while VS Code is closed. */
  constructor(file: string, asks: Asks, keeper: Keeper, onChange: () => void) {
    this.asks = asks;
    this.keeper = keeper;
    this.onChange = onChange;
    this.saved = new SharedMap(file, ({ startedAt }, now) => now - startedAt > KEEP_MS);
  }

  get(session: string | undefined): Run | undefined {
    return this.saved.get(session);
  }

  /** Whether Claude is at work in it, for the Collie of this window. */
  isAtWork(session: string | undefined): boolean {
    return session !== undefined && this.live.has(session);
  }

  /** As Claude Code would list them. It takes a moment to list one that begins, and doesn't list one that is done. */
  agents(now = Date.now()): Agent[] {
    return [...this.saved.all].flatMap(([sessionId, { root, text, startedAt, endedAt, container }]): Agent[] => {
      const agent = { cwd: root, kind: "interactive", name: text, startedAt, sessionId, entrypoint: OWN, ...(container ? { container } : {}) };
      const live = this.live.get(sessionId);
      if (live) {
        const { ask } = this.asks.of(sessionId) ?? {};
        const { statusAt } = live;
        return [{ ...agent, statusAt, ...(ask ? { status: "waiting", waitingFor: ask.kind === "question" ? "input needed" : "permission prompt" } : { status: "busy" }) }];
      }
      return endedAt === undefined || now - endedAt > REST_MS ? [] : [{ ...agent, status: "idle", state: "done", statusAt: endedAt }];
    });
  }

  /** `command` starts Claude Code in the project. Resolves with the chat's id, and `ended` with how it went. */
  start(command: string[], { root, text, chat, reviews, title = chat?.title ?? titleFrom(text), container, args, env }: Wanted): { session: string; ended: Promise<End> } {
    const id = chat?.session ?? randomUUID();
    const [program, ...before] = command as [string, ...string[]];
    // Without a name, Claude Code would call the chat by whatever was said last in it.
    const which = chat ? [`--resume=${id}`] : [`--session-id=${id}`, `--name=${title}`];
    const child = spawn(program, [...before, ...ALWAYS, ...args, ...which], { cwd: root, env: { ...childEnv(), ...COPIES, ...env }, stdio: ["pipe", "pipe", "pipe"] });
    this.live.set(id, { child, statusAt: Date.now(), helpers: 0 });
    if (child.pid !== undefined) this.keeper.begins(id, child.pid);
    this.saved.set(id, { root, text: title, startedAt: Date.now(), ...(container ? { container } : {}), ...(reviews === undefined ? {} : { reviews }) });
    const ended = this.follow(id, child, root).then((end): End => {
      const { isStopped } = this.live.get(id) ?? {};
      this.live.delete(id);
      this.keeper.ends(id);
      this.asks.remove(id);
      const run = this.saved.get(id);
      if (run) this.saved.set(id, { ...run, endedAt: Date.now() });
      this.onChange();
      return isStopped ? { isOk: false, text: "", isStopped } : end;
    });
    const say = (what: object) => child.stdin!.write(`${JSON.stringify(what)}\n`);
    say({ type: "control_request", request_id: "collie-start", request: { subtype: "initialize" } });
    say({ type: "user", message: { role: "user", content: text }, parent_tool_use_id: null, session_id: "" });
    return { session: id, ended };
  }

  private follow(id: string, child: ChildProcess, root: string): Promise<End> {
    let [rest, complaint] = ["", ""];
    let end: End | undefined;
    child.stdin!.on("error", () => {}); // it ended early, and the end says why
    child.stderr!.setEncoding("utf8").on("data", (part: string) => (complaint = (complaint + part).slice(-2000)));
    child.stdout!.setEncoding("utf8").on("data", (part: string) => {
      const lines = (rest += part).split("\n");
      rest = lines.pop()!;
      for (const line of lines) {
        const now = this.hear(id, child, root, parse(line));
        // What it says about its helpers comes after the answer that was asked for.
        if (now) end = { ...now, ...(now.answer === undefined && end?.answer !== undefined ? { answer: end.answer } : {}) };
      }
    });
    return new Promise((resolve) => {
      const done = (problem: string) => resolve(end ?? { isOk: false, text: "", problem });
      child.on("error", (e) => done(e.message));
      child.on("close", (code) => done(complaint.trim().split("\n").at(-1) || `Claude Code ended with ${code}`));
    });
  }

  /** Returns how it went, once Claude is done. */
  private hear(id: string, child: ChildProcess, root: string, said: Record<string, unknown>): End | undefined {
    const { type, subtype: about, request_id, request, result, is_error, structured_output, modelUsage, tasks } = said;
    const live = this.live.get(id);
    if (type === "control_request") {
      const { subtype, tool_name, input = {}, permission_suggestions, agent_id } = request as { subtype?: string; tool_name?: string; input?: Record<string, unknown>; permission_suggestions?: unknown; agent_id?: unknown };
      const name = String(request_id);
      const reply = (response: object) => child.stdin!.write(`${JSON.stringify({ type: "control_response", response: { request_id, ...response } })}\n`);
      if (subtype !== "can_use_tool") return void reply({ subtype: "error", error: "Collie doesn't know this." });
      const answer = async (decision: Decision) => {
        this.asks.remove(id, name);
        reply({ subtype: "success", response: decision.behavior === "allow" ? { updatedInput: input, ...decision } : decision });
        this.moved(id);
      };
      const rules = rulesIn(permission_suggestions);
      this.asks.add(id, name, { ask: { ...askOf(id, String(tool_name), input, root), ...(rules.length ? { rules } : {}), ...(typeof agent_id === "string" ? { helper: agent_id } : {}) }, answer });
      this.moved(id);
    }
    if (type === "control_cancel_request") {
      this.asks.remove(id, String(request_id));
      this.moved(id);
    }
    if (about === "background_tasks_changed" && live) {
      // Only these can still ask something. A command can also be a server, which never ends.
      live.helpers = Array.isArray(tasks) ? (tasks as Record<string, unknown>[]).filter((t) => HELPERS.includes(String(t?.task_type))).length : 0;
      if (live.hasAnswered && !live.helpers) setTimeout(() => !live.helpers && child.stdin!.end(), LAST_WORD_MS).unref();
    }
    if (type !== "result") return undefined;
    if (live) live.hasAnswered = true;
    // That is how it knows that nothing else will come. A helper that asks for permission after that would be told no.
    if (!live?.helpers || live.isStopped) child.stdin!.end();
    const text = typeof result === "string" ? result : "";
    const spent = spentIn(modelUsage);
    return { isOk: !is_error, text, ...(structured_output === undefined ? {} : { answer: structured_output }), ...(is_error ? { problem: text } : {}), ...(spent ? { spent } : {}) };
  }

  private moved(session: string): void {
    const live = this.live.get(session);
    if (live) live.statusAt = Date.now();
    this.onChange();
  }

  /** Stops Claude where it is, as the square button in Claude Code's chat does. One can go on with the chat afterwards. */
  stop(session: string | undefined): void {
    const live = this.live.get(session ?? "");
    if (!live) return;
    live.isStopped = true;
    live.child.stdin!.write(`${JSON.stringify({ type: "control_request", request_id: "collie-stop", request: { subtype: "interrupt" } })}\n`);
    // It has nothing to say to that when only its helpers are at work.
    if (live.hasAnswered) live.child.stdin!.end();
    setTimeout(() => live.child.kill(), STOP_MS).unref();
  }
}

/** From what Claude Code says at the end, also about the helpers. */
export function spentIn(usage: unknown): End["spent"] {
  const all = Object.entries((usage ?? {}) as Record<string, Record<string, unknown>>);
  const [first] = all.sort(([, a], [, b]) => Number(b.outputTokens) - Number(a.outputTokens));
  const kinds = ["inputTokens", "outputTokens", "cacheReadInputTokens", "cacheCreationInputTokens"];
  return first && { model: first[0], tokens: all.flatMap(([, u]) => kinds.map((k) => Number(u[k]) || 0)).reduce((a, b) => a + b, 0) };
}
