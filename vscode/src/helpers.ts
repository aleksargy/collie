// The helpers that a chat has at work right now: what Claude Code calls subagents, also the ones that they start themselves.
// Each has a small file beside what it writes, and that file says "finished" once it is done, and no longer does when the
// chat sends it on. Claude Code doesn't document that (looked up in 2.1.305 to 2.1.358), so what doesn't fit is left out.

import type { Agent } from "./agents.ts";
import { lateness } from "./containers.ts";
import { run } from "./shell.ts";
import { MOST_MS, type Task } from "./tasks.ts";
import { parse } from "./transcripts.ts";

// For each one that isn't finished: its id, when it began, the last that it wrote, and what the small file says.
const FIND = `
cd "\${CLAUDE_CONFIG_DIR:-$HOME/.claude}/projects" 2>/dev/null || exit 0
echo "now $(date +%s)"
find ./*/"$1"/subagents -name 'agent-*.meta.json' -exec grep -LE '"finished": *true' {} + 2>/dev/null | while read -r about; do
  wrote="\${about%.meta.json}.jsonl"
  printf '%s\\t%s\\t%s\\t%s\\n' "$(basename "$about" .meta.json)" \\
    "$(head -n 1 "$wrote" | LC_ALL=C grep -oE '"timestamp":"[^"]+"' | tail -n 1)" \\
    "$(tail -n 8 "$wrote" | LC_ALL=C grep -oE '"text":"\\[Request interrupted|"timestamp":"[^"]+"' | tail -n 2 | tr '\\n' ' ')" \\
    "$(tr -d '\\n' <"$about")"
done 2>/dev/null
exit 0`;

const timeIn = (text: string) => Date.parse(/"timestamp":"([^"]+)"[^"]*$/.exec(text)?.[1] ?? "");

/** Goes through what FIND prints, for a chat that runs since `startedAt`. A container's clock can be `late`. */
export function readHelpers(lines: string[], startedAt: number, now: number, late = 0): Task[] {
  // Through a link, the same chat can be in two folders.
  const found = new Map<string, Task>();
  for (const line of lines) {
    const [id = "", began = "", wrote = "", ...about] = line.split("\t");
    const at = timeIn(began) + late;
    const wroteAt = timeIn(wrote) + late;
    const { description, toolUseId } = parse(about.join("\t"));
    // Claude Code has helpers for its own needs too, and nobody gave those a name.
    if (!at || !wroteAt || !(description || toolUseId)) continue;
    // What someone has stopped doesn't get to say that it is finished, and neither does what ended with VS Code.
    if (/^"text":/.test(wrote) || wroteAt < startedAt || now - wroteAt > MOST_MS) continue;
    found.set(id, { id, says: String(description || "a helper").split("\n")[0]!, at });
  }
  return [...found.values()].sort((a, b) => a.at - b.at || (a.id < b.id ? -1 : 1));
}

/** Whoever works for this chat right now, the first one first. */
export async function helpersOf({ container, sessionId = "", startedAt }: Agent, now = Date.now()): Promise<Task[]> {
  if (!/^[\w-]+$/.test(sessionId)) return [];
  const [clock = "", ...lines] = (await run(container, FIND, [sessionId])).toString("utf8").split("\n");
  return readHelpers(lines, startedAt, now, container && lateness(clock, now));
}
