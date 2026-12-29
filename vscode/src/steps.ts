// The way of a task from one chat to the next: one builds, a fresh one reviews, and the first one fixes what that found.

import { NOT_DONE } from "./check.ts";
import { BUILD_IT, CARRY_ON, DRAFT_PR } from "./course.ts";
import type { Bucket } from "./ledger.ts";
import { NO_TEST } from "./proof.ts";
import type { Done } from "./work.ts";

export type Stage = "build" | "review" | "fix" | "done";

/** Something that was done, for the Lines tab. */
export interface Past {
  what: "built" | "reviewed" | "fixed";
  at: number;
  /** How many notes the review had, or how many were fixed. */
  notes?: number;
  done?: Done;
}

export interface Handoff {
  root: string;
  now: Stage;
  /** When that began. */
  since: number;
  /** Whether a fresh chat should look at it as soon as it is built. */
  wantsReview: boolean;
  /** The chat that reviews it, and the window that runs that chat. */
  reviewer?: { session?: string; window: number };
  /** What the review found. As long as this is here, the chat that built it doesn't know. */
  notes?: Note[];
  past: Past[];
}

export interface Note {
  file?: string;
  line?: number;
  text: string;
}

/** What to do now. `chat` is how the one that builds it is doing, and `done` what it has changed. */
export function nextStage(handoff: Handoff, chat: { bucket: Bucket; since?: number }, done: Done | undefined): "review" | "done" | undefined {
  // What it finished before that was something else.
  if (chat.bucket !== "finished" || !(chat.since! >= handoff.since)) return undefined;
  // There is nothing to review when nothing was changed.
  if (handoff.now === "build" && handoff.wantsReview) return done ? "review" : "done";
  return handoff.now === "fix" && !handoff.notes ? "done" : undefined;
}

/** How far it is: 1 to 3 for the three steps, 4 when all is done. Undefined for a chat that nobody wanted a review of. */
export function stepOf(handoff: Handoff | undefined): number | undefined {
  if (!handoff || (!handoff.past.length && (!handoff.wantsReview || handoff.now === "done"))) return undefined;
  return { build: 1, review: 2, fix: 3, done: 4 }[handoff.now];
}

const MOST_WORDS = 6000;

export function reviewText(task: string[], files: { file: string; done?: { added: number; removed: number } | undefined }[]): string {
  const said = task.join("\n\n");
  return `Another chat in this project has just finished a task. Look at its work with fresh eyes.

What the person asked for:
<task>
${said.length > MOST_WORDS ? `${said.slice(0, MOST_WORDS)}…` : said}
</task>

It changed these files:
${files.map(({ file, done }) => `- ${file}${done ? ` (${done.added} lines added, ${done.removed} removed)` : ""}`).join("\n")}

Read these changes and the code around them. \`git diff\` shows what isn't committed yet. Other chats may have changed other files, so leave those out. Look for mistakes, for cases that were forgotten, and for what was asked for and is missing. Don't change anything. Note only what matters and what you are sure of, not matters of taste. To have no notes is a good answer too.`;
}

/** The form of the reviewer's answer. */
export const NOTES_SCHEMA = JSON.stringify({
  type: "object",
  properties: {
    notes: {
      type: "array",
      items: { type: "object", properties: { file: { type: "string" }, line: { type: "integer" }, text: { type: "string" } }, required: ["text"] },
    },
  },
  required: ["notes"],
});

/** Undefined if the answer isn't in that form. */
export function readNotes(answer: unknown): Note[] | undefined {
  const { notes } = (answer ?? {}) as { notes?: unknown };
  if (!Array.isArray(notes)) return undefined;
  return (notes as Record<string, unknown>[]).flatMap((n): Note[] => {
    if (typeof n?.text !== "string" || !n.text.trim()) return [];
    return [{ text: n.text.trim(), ...(typeof n.file === "string" ? { file: n.file } : {}), ...(typeof n.line === "number" ? { line: n.line } : {}) }];
  });
}

const REVIEWED = "A fresh chat reviewed your changes";

/** Collie writes to chats too, and that isn't something the person asked for. */
export const isFromCollie = (text: string) => [REVIEWED, NOT_DONE, NO_TEST, BUILD_IT, DRAFT_PR, CARRY_ON].some((start) => text.startsWith(start));

export function fixText(notes: Note[]): string {
  const lines = notes.map(({ file, line, text }, i) => `${i + 1}. ${file ? `${file}${line ? `:${line}` : ""}: ` : ""}${text}`);
  return `${REVIEWED} and has ${notes.length === 1 ? "a note" : `${notes.length} notes`}:

${lines.join("\n")}

Fix what is right. Where a note is wrong, leave the code as it is, and say why in one line.`;
}
