// What the person said to something that a chat asked, when they said it in the chat itself. Claude Code writes that down.

import { askOf } from "./asks.ts";
import { parse } from "./transcripts.ts";

export interface Said {
  isYes: boolean;
  /** For a question, what they chose or wrote. */
  answer?: string;
}

/** Prints the last lines of a chat, and of its helpers, that have a tool or what came of it. */
export const FIND_SAID = `
cd "\${CLAUDE_CONFIG_DIR:-$HOME/.claude}/projects" 2>/dev/null || exit 0
for f in $(ls -d ./*/"$1.jsonl" 2>/dev/null) $(find ./*/"$1"/subagents -name '*.jsonl' -mmin -720 2>/dev/null); do
  tail -c 2000000 "$f" | grep -E '"type":"(tool_use|tool_result|call-started)"' | grep -v '"type":"image"'
done
exit 0`;

/** Collie sees a question a few seconds after the chat asked it. */
const LATE_MS = 30_000;

/** `object` is what the chat asked about, as in an `Ask`, and `at` is when. Undefined if nothing is written about it yet. */
export function readSaid(lines: string[], object: string, at: number, root = ""): Said | undefined {
  let id: string | undefined;
  let said: Said | undefined;
  for (const line of lines) {
    const { type, timestamp, toolUseId, message, toolUseResult } = parse(line) as { type?: string; timestamp?: string; toolUseId?: string; message?: { content?: unknown }; toolUseResult?: { answers?: Record<string, unknown> } };
    if (id !== undefined && type === "call-started" && toolUseId === id) said ??= { isYes: true };
    for (const block of Array.isArray(message?.content) ? (message.content as Record<string, unknown>[]) : []) {
      if (block?.type === "tool_use" && Date.parse(String(timestamp)) <= at && Date.parse(String(timestamp)) > at - LATE_MS) {
        if (askOf("", String(block.name), (block.input ?? {}) as Record<string, unknown>, root).object !== object) continue;
        id = String(block.id);
        said = undefined;
      }
      if (block?.type !== "tool_result" || id === undefined || block.tool_use_id !== id) continue;
      const isNo = block.is_error === true && /^(The user doesn't want|Permission to use)/.test(textOf(block.content));
      const answer = Object.values(toolUseResult?.answers ?? {}).join(", ");
      said = { isYes: !isNo, ...(answer ? { answer } : {}) };
    }
  }
  return said;
}

const textOf = (content: unknown) => (typeof content === "string" ? content : Array.isArray(content) ? String(content[0]?.text ?? "") : "");
