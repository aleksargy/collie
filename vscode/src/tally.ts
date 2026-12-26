// What the answers in one chat took, and when, and whether the chat built something or reviewed it. Claude Code writes
// down with each answer how many tokens it had. That isn't documented (looked up in 2.1.358), so what doesn't fit is left out.

import { parse } from "./transcripts.ts";

/** The five hours of a plan begin and end at any ten minutes. */
export const SPAN_MS = 10 * 60_000;

/** For a million tokens each: what goes in, what comes out, and what is read from the cache. */
type Prices = [input: number, output: number, read: number];

// Anthropic's list prices. They only weigh the tokens against each other, because one that is written takes far more than
// one that is read, and a big model more than a small one. Nobody pays them on a plan, so Collie never shows them.
const PRICES: Record<string, Prices> = {
  "claude-opus-5": [4, 20, 0.2],
  "claude-sonnet-5": [2, 10, 0.1],
  "claude-fable-5-1": [10, 50, 1],
  "claude-fable-5": [8, 40, 0.2],
  "claude-haiku-5": [0.1, 0.5, 0.01],
};
const USUAL: Prices = PRICES["claude-opus-5"]!;
/** Writing into the cache takes more than the input itself, and more still if it stays there for an hour. */
const [WRITE, WRITE_FOR_AN_HOUR] = [1.25, 2];

const pricesOf = (model: unknown): Prices => Object.entries(PRICES).find(([name]) => String(model).startsWith(name))?.[1] ?? USUAL;

export function weightOf(model: unknown, usage: Record<string, unknown>): number {
  const [input, output, read] = pricesOf(model);
  const n = (value: unknown) => (typeof value === "number" ? value : 0);
  const anHour = n((usage.cache_creation as Record<string, unknown> | undefined)?.ephemeral_1h_input_tokens);
  const short = Math.max(0, n(usage.cache_creation_input_tokens) - anHour);
  return (n(usage.input_tokens) * input + n(usage.output_tokens) * output + n(usage.cache_read_input_tokens) * read + short * input * WRITE + anHour * input * WRITE_FOR_AN_HOUR) / 1e6;
}

/** Whose pull request it was shows by the numbers that the task names. */
export interface Reviews {
  /** All of them, also those that may be something else, like "#12". */
  numbers: number[];
  /** One of them is surely that of a pull request. */
  isPull?: true;
}

/** What Collie keeps of one file. */
export interface Tally {
  /** How far it was read. */
  size: number;
  /** The folder that has the file, see `Saved.folders`. */
  folder: string;
  /** For a chat that reviews: what its task says about the pull request. */
  reviews?: Reviews;
  /** Whether it is clear what the chat does. */
  isSorted?: boolean;
  /** By spans of ten minutes, counted from 1970. */
  spans: Record<string, number>;
  /** The last answers. Claude Code writes a line for each part of an answer, and each says what all of it took so far. */
  last?: [id: string, span: number, weight: number][];
}

/** Parts of an answer can have those of another one between them. */
const FEW = 12;
/** Claude Code's chat runs in the same process, so it gets a turn after so long. */
const TURN_MS = 12;

const REVIEWER = /review|sweep|lens|consolidat|fact-check/i;
const NUMBER = /(?:\bPR ?|pull request |\/pull\/|#)(\d+)\b/g;
const PULL = /\bPR ?#?\d|pull request #?\d|\/pull\/\d/;
const MOST_NUMBERS = 8;

/** What a helper's task says about the pull request, if it is there to review one. `about` is how the chat that started it calls it. */
export function reviewedIn(about: string, task: string): Reviews | undefined {
  if (!REVIEWER.test(about) && !task.slice(0, 400).includes("reviewer")) return undefined;
  const text = `${about} ${task.slice(0, 1500)}`;
  return { numbers: [...new Set([...text.matchAll(NUMBER)].map((m) => Number(m[1])))].slice(0, MOST_NUMBERS), ...(PULL.test(text) ? { isPull: true } : {}) };
}

/** All that a message says, without what is attached to it. */
function textOf(message: unknown): string {
  const { content } = (message ?? {}) as { content?: unknown };
  if (typeof content === "string") return content;
  return Array.isArray(content) ? content.map((block: { text?: string }) => block?.text ?? "").join(" ") : "";
}

/** What one can't tell from the lines of a file. */
export interface About {
  /** The id of the chat that the file belongs to. */
  session?: string;
  /** For a helper: how the chat that started it calls it. */
  task?: string | undefined;
  /** Hears in which folder Claude was. */
  hear?: (cwd: string) => void;
}

export function addLine(tally: Tally, line: string, { session, task, hear }: About = {}): void {
  if (!/"type":"(user|assistant)"/.test(line)) return;
  const isAnswer = line.includes('"usage"') && line.includes('"assistant"');
  if (tally.isSorted && !isAnswer) return;
  const { type, message, timestamp, cwd, forkedFrom, sessionId } = parse(line);
  const at = Date.parse(String(timestamp));
  if ((type !== "user" && type !== "assistant") || !at) return;
  if (typeof cwd === "string") hear?.(cwd);
  if (!tally.isSorted) {
    const reviews = task === undefined ? undefined : reviewedIn(task, textOf(message));
    if (reviews) tally.reviews = reviews;
    tally.isSorted = true;
  }
  const { id, usage, model } = (message ?? {}) as { id?: string; usage?: Record<string, unknown>; model?: unknown };
  // A chat that began as a copy of another one has the lines and the helpers of that one too.
  const isCopy = forkedFrom || (session !== undefined && sessionId !== undefined && sessionId !== session);
  if (type !== "assistant" || !id || !usage || isCopy) return;
  const last = (tally.last ??= []);
  const add = (span: number, weight: number) => (tally.spans[span] = (tally.spans[span] ?? 0) + weight);
  const before = last.findIndex(([known]) => known === id);
  if (before >= 0) {
    const [, span, weight] = last.splice(before, 1)[0]!;
    add(span, -weight);
  }
  const [span, weight] = [Math.floor(at / SPAN_MS), weightOf(model, usage)];
  add(span, weight);
  last.push([id, span, weight]);
  if (last.length > FEW) last.shift();
}

/** Lets others have their turn now and then. */
export function turns(): () => Promise<void> | undefined {
  let since = Date.now();
  return () => (Date.now() - since < TURN_MS ? undefined : new Promise<void>(setImmediate).then(() => void (since = Date.now())));
}

/** Goes on where the tally ends. `parts` is the rest of the file. */
export async function readOn(tally: Tally, parts: AsyncIterable<Buffer>, about: About, pause: () => Promise<void> | undefined): Promise<void> {
  let rest: Buffer[] = [];
  for await (const part of parts) {
    const end = part.lastIndexOf(10) + 1;
    if (end) {
      const whole = Buffer.concat([...rest, part.subarray(0, end)]);
      for (const line of whole.toString("utf8").split("\n")) {
        addLine(tally, line, about);
        await pause();
      }
      tally.size += whole.length;
      rest = [];
    }
    rest.push(Buffer.from(part.subarray(end))); // half a line, and the other half may not be written yet
  }
}
