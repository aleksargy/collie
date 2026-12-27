// What a chat asks the person before it goes on, and how Collie answers.
//
// When Claude Code is about to ask for permission, it also runs the hooks for that, and takes whichever answer comes first:
// https://code.claude.com/docs/en/hooks#permissionrequest. Collie's hook writes down the question, and waits for Collie's
// answer. This works the same in a dev container. If the person answers in the chat, Claude Code leaves the hook running
// and doesn't listen to it any more. So Collie finds out which questions are over, and ends their hooks.

import * as fs from "node:fs";
import * as path from "node:path";
import type { Container } from "./containers.ts";
import { defaultConfigDir } from "./projects.ts";
import { run } from "./shell.ts";
import { parse } from "./transcripts.ts";

export interface Choice {
  label: string;
  description: string;
}

export interface Question {
  question: string;
  choices: Choice[];
  /** More than one can be right. */
  isMulti: boolean;
}

export interface Ask {
  /** The chat's id. */
  session: string;
  /** The one of its helpers that asks. */
  helper?: string;
  /** What Claude Code calls what it wants to use, for example "Bash". */
  tool: string;
  kind: "permission" | "question" | "plan";
  /** What it wants to do, for example "Run", and `npm test`. */
  verb: string;
  object: string;
  /** Whether `object` says all that a yes would allow. If not, the person has to look at it in the chat. */
  isWhole: boolean;
  questions: Question[];
  input: Record<string, unknown>;
  /** What Claude Code would write into the project's settings so that it doesn't ask again, for example `Bash(npm test *)`. */
  rules?: string[];
}

/** What the person decided. `answers` are those to the questions, by their text. */
export type Decision = { behavior: "allow"; updatedInput?: Record<string, unknown> } | { behavior: "deny"; message: string; interrupt: true };

/** As if someone had said no in the chat: Claude stops, and waits for what they say. */
export const NO: Decision = { behavior: "deny", message: "The person said no.", interrupt: true };
/** Longer than this, nobody reads it in a list. */
const LONGEST = 240;

export function askOf(session: string, tool: string, input: Record<string, unknown>, root = ""): Ask {
  const text = (key: string) => (typeof input[key] === "string" ? (input[key] as string).trim() : "");
  const file = nameOfFile(text("file_path") || text("notebook_path") || text("path"), root);
  const ask = (verb: string, object: string, isWhole = object !== ""): Ask => {
    const isShort = object.length <= LONGEST && !object.includes("\n");
    return { session, tool, kind: "permission", verb, object: isShort ? object : `${object.split("\n")[0]!.slice(0, LONGEST)}…`, isWhole: isWhole && isShort, questions: [], input };
  };
  switch (tool) {
    case "Bash":
      return ask("Run", text("command"));
    case "Edit":
    case "NotebookEdit":
      return ask("Change", file);
    case "Write":
      return ask("Write", file);
    case "Read":
    case "Glob":
    case "Grep":
      return ask("Look at", file || text("pattern"));
    case "WebFetch":
      return ask("Open", text("url"));
    case "WebSearch":
      return ask("Search the web for", text("query"));
    case "ExitPlanMode":
      return { ...ask("Start with", "its plan", false), kind: "plan" };
    case "AskUserQuestion": {
      const questions = questionsIn(input);
      return { ...ask("Asks", questions[0]?.question ?? "something", false), kind: "question", questions };
    }
  }
  const [, server, name] = /^mcp__(.+?)__(.+)$/.exec(tool) ?? [];
  const what = JSON.stringify(input) ?? "";
  return ask(server ? `Use ${name} of ${server} with` : `Use ${tool} with`, what === "{}" ? "nothing else" : what);
}

/** As part of a sentence that begins with the chat. */
export function sentenceOf({ kind, verb, object }: Ask): string {
  if (kind === "question") return `asks: “${object}”`;
  return kind === "plan" ? "has a plan for you to read" : `wants to ${verb.toLowerCase()} ${object}`;
}

/** Without the project's folder in front. */
function nameOfFile(file: string, root: string): string {
  return root && file.startsWith(`${root}/`) ? file.slice(root.length + 1) : file;
}

function questionsIn(input: Record<string, unknown>): Question[] {
  const all = Array.isArray(input.questions) ? (input.questions as Record<string, unknown>[]) : [];
  return all.flatMap((q): Question[] => {
    if (typeof q?.question !== "string") return [];
    const options = Array.isArray(q.options) ? (q.options as Partial<Choice>[]) : [];
    const choices = options.flatMap((o) => (typeof o?.label === "string" ? [{ label: o.label, description: String(o.description ?? "") }] : []));
    return [{ question: q.question, choices, isMulti: q.multiSelect === true }];
  });
}

/** Claude Code suggests what to allow for good. Only what goes into the project's own settings counts here. */
export function rulesIn(suggestions: unknown): string[] {
  const all = Array.isArray(suggestions) ? (suggestions as Record<string, unknown>[]) : [];
  return all.filter((s) => s?.type === "addRules" && s.behavior === "allow" && s.destination === "localSettings" && Array.isArray(s.rules)).flatMap((s) =>
    (s.rules as Record<string, unknown>[]).flatMap(({ toolName, ruleContent }) => (typeof toolName !== "string" ? [] : [typeof ruleContent === "string" ? `${toolName}(${ruleContent})` : toolName])),
  );
}

/** `answers` has the text of each question, and what the person chose or wrote. */
export function yes(ask: Ask, answers?: Record<string, string>): Decision {
  return { behavior: "allow", ...(answers ? { updatedInput: { ...ask.input, answers } } : {}) };
}

// The hook

const DIR = "collie-asks";
/** Where the person's chats are, in Claude Code's own folder: Claude itself can't write there without asking. */
const PLACE = `"\${CLAUDE_CONFIG_DIR:-$HOME/.claude}/${DIR}"`;

const HOOK = `umask 077
mkdir -p ${PLACE} && cd ${PLACE} || exit 0
rm -f "$$.answer"
trap 'rm -f "$$.json" "$$.new" "$$.answer"' EXIT
trap 'exit 0' TERM INT HUP
cat >"$$.new" && mv "$$.new" "$$.json" || exit 0
n=0
while [ ! -e "$$.answer" ]; do
  kill -0 "$PPID" 2>/dev/null || exit 0
  n=$((n + 1))
  if [ $n -lt 1000 ]; then sleep 0.3; else sleep 2; fi
done
cat "$$.answer"`;

/** For Claude Code's option --settings. It comes on top of the person's own settings and hooks. */
export const HOOK_SETTINGS = JSON.stringify({ hooks: { PermissionRequest: [{ hooks: [{ type: "command", command: HOOK, timeout: 24 * 60 * 60 }] }] } });

/** A line for each question, the oldest first: the hook's process, and what it is about unless that is among the arguments. */
const LIST = `cd ${PLACE} 2>/dev/null || exit 0
for f in $(ls -tr); do
  case $f in *.json) ;; *) continue ;; esac
  id=\${f%.json}
  [ -e "$f" ] || continue
  kill -0 "$id" 2>/dev/null || { rm -f "$f"; continue; }
  case " $* " in *" $id "*) echo "$id" ;; *) printf '%s ' "$id"; tr -d '\\n' <"$f"; echo ;; esac
done`;
const ANSWER = `cd ${PLACE} && [ -e "$1.json" ] && umask 077 && cat >"$1.new" && mv "$1.new" "$1.answer"`;

/** So long before a chat's state was read, a question has to be there to be part of it. */
const SETTLED_MS = 3000;

/** The chat's question, and what a yes or no to it does. */
export interface Open {
  ask: Ask;
  /** Since when it is the one that the person has to answer. */
  at: number;
  answer: (decision: Decision) => Promise<void>;
}

export class Asks {
  /** By place, and there by the hook's process. The place is the container's id, or empty for this computer. */
  private readonly places = new Map<string, Map<string, Ask>>();
  /** Those of chats that Collie runs itself, which need no hook. Several helpers of a chat can ask at once: the first one counts. */
  private readonly own = new Map<string, (Open & { id: string })[]>();
  private readonly containers = new Map<string, Container>();
  /** Those that have an answer, until their hooks have read it. */
  private readonly answered = new Set<string>();
  /** When Collie saw it first. */
  private readonly since = new WeakMap<Ask, number>();
  private readonly report: (problem: string) => void;

  constructor(report: (problem: string) => void) {
    this.report = report;
  }

  /** Where the questions on this computer are, to watch it. */
  static folder(configDir = defaultConfigDir()): string {
    const dir = path.join(configDir, DIR);
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    return dir;
  }

  /** Looks for new ones on this computer, and in the containers in which a chat waits. True if there is anything new. */
  async read(containers: Container[]): Promise<boolean> {
    const before = JSON.stringify([...this.all()]);
    for (const id of this.places.keys()) if (id && !containers.some((c) => c.id === id)) this.places.delete(id);
    for (const c of containers) this.containers.set(c.id, c);
    await Promise.all([undefined, ...containers].map((c) => this.readIn(c).catch((e: Error) => this.report(e.message))));
    return JSON.stringify([...this.all()]) !== before;
  }

  /**
   * Ends the hooks of questions that someone has answered in the chat. A chat, and each of its helpers, asks one thing after
   * the other, so all but the newest are over. And so is the newest once the chat has gone on.
   */
  async tidy(hasGoneOn: (session: string) => boolean, readAt: number): Promise<void> {
    const isOver = (ask: Ask) => !this.open().some((o) => o.ask === ask) || (this.since.get(ask)! < readAt - SETTLED_MS && hasGoneOn(ask.session));
    const over = [...this.places].flatMap(([place, asks]) => [...asks].filter(([, ask]) => isOver(ask)).map(([id]) => ({ place, id })));
    // Without a word from the hook, Claude Code goes by what the person says in the chat.
    await Promise.all(over.map(({ place, id }) => this.reply(place, id, "").catch((e: Error) => this.report(e.message))));
  }

  private async readIn(c: Container | undefined): Promise<void> {
    const place = c?.id ?? "";
    const known = this.places.get(place) ?? new Map<string, Ask>();
    const now = new Map<string, Ask>();
    const listed = new Set<string>();
    const isQuiet = !c && !hasAny(path.join(defaultConfigDir(), DIR)); // most of the time, so don't start a shell for it
    const lines = isQuiet ? [] : (await run(c, LIST, [...known.keys()])).toString("utf8").split("\n").filter(Boolean);
    for (const line of lines) {
      const id = /^\d+/.exec(line)?.[0];
      if (!id) continue;
      const about = known.get(id) ?? readHook(line.slice(id.length + 1));
      if (!about) continue;
      listed.add(keyOf(place, id));
      if (this.answered.has(keyOf(place, id))) continue;
      now.set(id, about);
      if (!known.has(id)) this.since.set(about, Date.now());
    }
    this.places.set(place, now);
    // The computer gives the same number to another program one day.
    for (const key of this.answered) if (key.startsWith(`${place} `) && !listed.has(key)) this.answered.delete(key);
  }

  private *all(): Generator<[id: string, ask: Ask]> {
    for (const asks of this.places.values()) yield* asks;
  }

  /** The newest question of each chat and helper. */
  private open(): { place: string; id: string; ask: Ask }[] {
    const all = [...this.places].flatMap(([place, asks]) => [...asks].map(([id, ask]) => ({ place, id, ask })));
    return [...new Map(all.map((o) => [`${o.ask.session} ${o.ask.helper ?? ""}`, o])).values()];
  }

  /** What the chat asks now. When several of its helpers ask, the first. */
  of(session: string | undefined): Open | undefined {
    if (session === undefined) return undefined;
    const [own] = this.own.get(session) ?? [];
    if (own) return own;
    const first = this.open().find((o) => o.ask.session === session);
    if (!first) return undefined;
    const { place, id, ask } = first;
    return { ask, at: this.since.get(ask) ?? 0, answer: (decision) => this.reply(place, id, JSON.stringify({ hookSpecificOutput: { hookEventName: "PermissionRequest", decision } })) };
  }

  private async reply(place: string, id: string, answer: string): Promise<void> {
    this.places.get(place)?.delete(id);
    this.answered.add(keyOf(place, id));
    await run(place ? this.containers.get(place) : undefined, ANSWER, [id], answer);
  }

  /** For a chat that Collie runs itself. `id` is what Claude Code calls the question. */
  add(session: string, id: string, { ask, answer }: Omit<Open, "at">): void {
    this.own.set(session, [...(this.own.get(session) ?? []), { id, ask, answer, at: Date.now() }]);
  }

  /** The question is answered or taken back, or without `id` all of them. */
  remove(session: string, id?: string): void {
    const [first, ...others] = this.own.get(session) ?? [];
    const rest = id === undefined || !first ? [] : [first, ...others].filter((o) => o.id !== id);
    if (rest[0] && rest[0] !== first) rest[0] = { ...rest[0], at: Date.now() };
    if (rest.length) this.own.set(session, rest);
    else this.own.delete(session);
  }
}

const keyOf = (place: string, id: string) => `${place} ${id}`;

/** What Claude Code tells the hook. */
export function readHook(json: string): Ask | undefined {
  const { session_id, agent_id, tool_name, tool_input, cwd, permission_suggestions } = parse(json);
  if (typeof session_id !== "string" || typeof tool_name !== "string") return undefined;
  const rules = rulesIn(permission_suggestions);
  const ask = { ...askOf(session_id, tool_name, (tool_input ?? {}) as Record<string, unknown>, String(cwd ?? "")), ...(rules.length ? { rules } : {}) };
  return typeof agent_id === "string" ? { ...ask, helper: agent_id } : ask;
}

function hasAny(dir: string): boolean {
  try {
    return fs.readdirSync(dir).some((name) => name.endsWith(".json"));
  } catch {
    return false;
  }
}
