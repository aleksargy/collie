// What Collie writes into a new chat's box when the person wants to try a change, test it or drop it. They read it and send it.

import type { Pull } from "./month.ts";
import { KIND_IS, RECORD } from "./record.ts";
import { LEFT_OPEN, REVIEWING, USING_THE_APP, type Change } from "./trials.ts";

const TRY = "Change how we work:";
const DROP = "Put things back to how they were before this change:";
const TEST = "Test a change to how we work on old pull requests:";
const TEST_ONE = "Would our old way of working have found this?";
/** How each of them begins. Nobody typed that. */
export const FROM_TRIALS = [TRY, DROP, TEST, TEST_ONE];

/** Where the files go as they were before. Git ignores it, like the record. */
const copiesOf = (id: string) => `.claude/audit/before/${id}/`;

const named = (p: Pull) => `${p.repo} #${p.number}`;

/** The page tells by it how much of the plan the test took. Claude Code gives every command the id of its chat. */
const CHAT = { chat: "<what echo $CLAUDE_CODE_SESSION_ID says>" };

const lineText = (line: object) => `Then add one line at the end of ${RECORD} in this project, and never change one that is there:\n\n${JSON.stringify({ at: "<now, in UTC>", ...line })}`;

/** What should get better, as the end of a sentence. */
export function sayBetter(better: string | undefined): string {
  if (better === LEFT_OPEN) return "nothing that Claude knew about is left open";
  if (better === REVIEWING) return "reviewing takes less of the work";
  if (better === USING_THE_APP) return "nobody has to find by using the app what Claude could have seen there";
  if (better && better in KIND_IS) return `Claude's review misses less about ${better}`;
  return better ?? "";
}

export interface Wish {
  id: string;
  says: string;
  better?: string | undefined;
  /** What shows that it is needed, one line for each point. Missing if it is the person's own idea. */
  why?: { month: string; about: string; points: string[] };
  /** Folders of the projects that it is for, if there are more than the one with the chat. */
  others: string[];
  /** Until when a big one is on trial, for example "1 January". */
  until: string;
  /** What is on trial now. */
  busy?: { what: string; until: string } | undefined;
}

export function tryText({ id, says, better, why, others, until, busy }: Wish): string {
  const reason = why ? [`Why: ${why.about} That was in ${why.month}.`, ...why.points.map((p) => `- ${p}`)].join("\n") : "It is my own idea.";
  const goal = better ? `\nWhat should get better: ${sayBetter(better)}.` : "";
  const line = { line: "change", id, what: "<what is different now, in at most 15 plain words>", size: "<small or big>", ...(better ? { better } : {}), old: copiesOf(id), ...(others.length ? { everywhere: true } : {}), became: "made" };
  return `${TRY} ${says}.

${reason}${goal}${others.length ? `\nIt is for these projects too:\n${others.map((o) => `- ${o}`).join("\n")}` : ""}

1. Look where it belongs: in the skill that does this step, in this project's own rules for that skill, or in CLAUDE.md. Change as little as you can, and don't say the same thing in two places. If you can't change the skill from here, say so, and put it into the project's own rules for it.
2. Tell me first whether it is a small or a big change. Small is a few added lines, or one more question for the review. Big is another number of reviewers, a step more or less, another order, another model, or a skill written anew. ${busy ? `If it is a big one, don't make it yet: “${busy.what}” is on trial until ${busy.until}, and with two at once nobody can tell which one helped. Then write "waits" instead of "made" below, and stop.` : `A big one is on trial until ${until}.`}
3. Before you change a file, copy it to ${copiesOf(id)}, under the path that it has. Then make the change, and show me what is different. Commit nothing.

${lineText(line)}`;
}

/** It waited until the one before was decided. */
export const itsTurnText = (change: Change, others: string[], until: string) =>
  tryText({ id: change.id, says: change.what, better: change.better, others, until }).replace("It is my own idea.", "It is a big change that waited until another one was decided. Now it is its turn.");

export function dropText({ id, what, root, records, old = copiesOf(id) }: Change): string {
  const others = records.map((r) => r.root).filter((r) => r !== root);
  return `${DROP} ${what}.

We tried it, and we drop it. The files as they were are in ${old}, under the path that each one has. Compare them with the ones that are there now, and take back only what belongs to this change. Something else may have changed in the same files since then, and that stays. Show me what is different, and commit nothing.${others.length ? `\n\nThese projects have it in their record too, with files of their own from before. Take it back there as well, and add the line below to their records too:\n${others.map((o) => `- ${o}`).join("\n")}` : ""}

${lineText({ line: "change", id, became: "undone" })}`;
}

const HOW_TO_COMPARE = "a fresh helper that gets the code, the change, its description and the files of that way, and nothing else. It doesn't get this message or anything that is known about the pull request, and it only reads.";

/** `folder` has old pull requests with their known mistakes. Without it, the record says where something slipped through. */
export function testText(change: Change, { folder, cases }: { folder?: string | undefined; cases: Pull[] }): string {
  const { id, what, old = copiesOf(id) } = change;
  const which = folder
    ? `Take two or three from ${folder} that show whether this change helps. In it, cases/<name>/ has the code as it was and the change, and answers/<name>.md says what is known to be wrong. Nothing of that leaves this computer.`
    : cases.length
      ? `Take these, in which something slipped through: ${cases.map(named).join(", ")}. What it was is in ${RECORD}, in the lines with "line":"point". Look at the code as it was before anybody commented, in a folder outside the project.`
      : `Take two or three finished ones that show whether this change helps, and for which you can find out what others found in them. Look at the code as it was before anybody commented, in a folder outside the project.`;
  return `${TEST} ${what}.

The new way is how the files are now. The old way is in ${old}, under the path that each file has. Both look at the same pull requests, whose problems are known.

1. ${which}
2. For each of them, each way does its review once, one after the other: ${HOW_TO_COMPARE} That makes six reviews at most.
3. Compare what each one found with what is known. What does only the new way find, and what only the old one? What nobody knew about doesn't count for either.
4. Tell me in two sentences which one found more, and what the other one lost. Change nothing.

${lineText({ line: "test", ...CHAT, id: `${id}/<today>`, change: id, found_more: "<old, new or same>", what: "<what the one found and the other didn't, in at most 15 plain words>" })}`;
}

/** Only about what slipped through in one pull request during the trial. */
export function testOneText({ id, what, old = copiesOf(id) }: Change, pull: Pull, points: string[]): string {
  return `${TEST_ONE}

We changed how we work: ${what}. After that, ${points.length === 1 ? "one point" : `${points.length} points`} slipped through in ${named(pull)}:
${points.map((p) => `- ${p}`).join("\n")}

The old way is in ${old}, under the path that each file has. Let it review that pull request once, with the code as it was before anybody commented, in a folder outside the project: ${HOW_TO_COMPARE} Then look whether it found what slipped through. Tell me in one sentence, and change nothing.

${lineText({ line: "test", ...CHAT, id: `${id}/${pull.repo}-${pull.number}`, change: id, repo: pull.repo, pull_request: pull.number, found_more: "<old if it found it, same if not>" })}`;
}
