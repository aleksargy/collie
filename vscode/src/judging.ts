// The exam of a skill: what Collie asks of the chat that reviews an old pull request, and of those that compare what came of
// it with the mistakes people know of. Whatever they answer, Collie checks as far as it can.

import { WEIGHTS, type Case, type Known, type Weight } from "./examSet.ts";

/** What a review reported. */
export interface Finding {
  what: string;
  where: string;
  weight: Weight;
}

export type Mark = "found" | "partly" | "missed";

// The review

export const REVIEW_SCHEMA = JSON.stringify({
  type: "object",
  properties: {
    findings: {
      type: "array",
      items: { type: "object", properties: { what: { type: "string" }, where: { type: "string" }, weight: { type: "string", enum: WEIGHTS } }, required: ["what", "where", "weight"] },
    },
  },
  required: ["findings"],
});

const ONLY_HERE = "Work only in this folder, and open nothing else on this computer. The code before the change is in base/. Don't use gh or the history of git, and don't look for what became of the change.";

/** `skill` is the name of its folder. The answers aren't mentioned, so that nobody looks for them. */
export function examText(skill: string): string {
  return `Review a change with a skill. The skill is in .claude/skills/${skill}: read SKILL.md there, and do what it says. The change isn't a pull request that you can fetch, so some things are different:

- Everything is in this folder. head/ is the code to review, base/ is the code before the change, change.patch is the change, pr-body.md is its description, and ci.md is what the checks said. Skip what the skill says about finding, fetching or checking out a pull request.
- Where the skill or one of its prompts means the project's folder, that is head/. The skill's own files are in .claude/skills.
- ${ONLY_HERE}
- Put the point above into the prompt of every helper that you start, word for word.
- Programs can't run here, not even the skill's own scripts. Do by hand what they would do, as far as it is needed.
- Nobody can answer a question, so decide yourself. Post nothing, and save the review nowhere but in this folder.

When the review is done, give everything that it reports, also the details: what is wrong, where (the file and the line), and how much it weighs. "big" has to be fixed before the change is merged, "small" is worth fixing, "nit" is a detail, and "question" is one for the author.`;
}

/** Undefined if the answer isn't in the right form. */
export function readFindings(answer: unknown): Finding[] | undefined {
  const { findings } = (answer ?? {}) as { findings?: unknown };
  if (!Array.isArray(findings)) return undefined;
  return (findings as Record<string, unknown>[]).flatMap((f) => {
    const what = text(f?.what);
    return what ? [{ what, where: text(f.where), weight: WEIGHTS.find((w) => w === f.weight) ?? "small" }] : [];
  });
}

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

// What it found

export const MARKS_SCHEMA = JSON.stringify({
  type: "object",
  properties: {
    marks: {
      type: "array",
      items: { type: "object", properties: { known: { type: "string" }, mark: { type: "string", enum: ["found", "partly", "missed"] }, by: { type: "array", items: { type: "integer" } } }, required: ["known", "mark", "by"] },
    },
  },
  required: ["marks"],
});

const knownLine = ({ n, weight, what, where }: Known) => `${n}. [${weight}] ${what}${where ? ` (${where})` : ""}`;

export function marksText({ known, hints }: Pick<Case, "known" | "hints">, findings: Finding[]): string {
  return `Someone reviewed a change, and people already know what is wrong with it. Compare the two. Everything you need is here. Don't look at any files.

What is known to be wrong:
<known>
${known.map(knownLine).join("\n")}
</known>
${hints ? `\nNotes on that list. Go by what they say about "partly", and ignore how earlier reviews did:\n<notes>\n${hints}\n</notes>\n` : ""}
What the review reported:
<reported>
${findings.map(({ what, where, weight }, i) => `${i + 1}. [${weight}] ${what}${where ? ` (${where})` : ""}`).join("\n") || "Nothing."}
</reported>

For each known mistake, give its number, one of these marks, and the numbers of the reports that you go by:
- found: a report names this mistake and a place where it shows. How much it weighs there doesn't matter, and neither do the words.
- partly: a report is about the right place but doesn't name the mistake, or it has only half of it, or mentions it in passing.
- missed: everything else.
Being near isn't enough. If you aren't sure, take the lower mark.`;
}

/** What a review found: a mark for each known mistake, and the numbers (from 0) of the reports that aren't about any of them. */
export interface Marks {
  marks: Record<string, Mark>;
  others: number[];
}

/** Undefined if the answer isn't in the right form. A mark without a report to go by doesn't count. */
export function readMarks(answer: unknown, known: Known[], findings: Finding[]): Marks | undefined {
  const { marks } = (answer ?? {}) as { marks?: unknown };
  if (!Array.isArray(marks)) return undefined;
  const used = new Set<number>();
  const own = known.map(({ n }): [string, Mark] => {
    const given = (marks as Record<string, unknown>[]).find((m) => String(m?.known).replace(/\.$/, "") === n);
    const by = (Array.isArray(given?.by) ? (given.by as number[]) : []).filter((i) => findings[i - 1]);
    if (!by.length || (given!.mark !== "found" && given!.mark !== "partly")) return [n, "missed"];
    for (const i of by) used.add(i - 1);
    return [n, given!.mark];
  });
  return { marks: Object.fromEntries(own), others: findings.flatMap((_, i) => (used.has(i) ? [] : [i])) };
}

// Why

export const WHY_SCHEMA = JSON.stringify({
  type: "object",
  properties: {
    told: { type: "array", items: { type: "object", properties: { mistake: { type: "string" }, line: { type: "string" } }, required: ["mistake", "line"] } },
    lost: { type: "array", items: { type: "object", properties: { mistake: { type: "string" }, why: { type: "string" }, line: { type: "string" } }, required: ["mistake", "why", "line"] } },
  },
  required: ["told", "lost"],
});

/** A known mistake with the name of its case, for example "shop-118/3". */
export interface Named extends Known {
  id: string;
}

const LONGEST_SKILL = 150_000;

/** `lost` are those that the old skill finds and the new one doesn't. */
export function whyText(oldText: string, newText: string, known: Named[], lost: Named[]): string {
  const list = (some: Named[]) => some.map((k) => `- ${k.id}: ${k.what}${k.where ? ` (${k.where})` : ""}`).join("\n");
  return `Two skills for the same work were tried on old pull requests with mistakes that people know of. Compare what the skills say. Everything you need is here. Don't look at any files.

The old skill:
<old>
${oldText.slice(0, LONGEST_SKILL)}
</old>

The new skill:
<new>
${newText.slice(0, LONGEST_SKILL)}
</new>

The known mistakes:
<known>
${list(known)}
</known>

told: those that the new skill describes so closely that one only has to look for what it says, for example because it was written after that very mistake. Give the mistake, and the line of the new skill that does it, copied word for word. A general question that also leads to the mistake doesn't count.

lost: ${lost.length ? `for each of these, which the old skill found and the new one didn't, say why:\n${list(lost)}\n\nGive the mistake; why, as one short sentence for the person who wrote the skill, about what the new skill doesn't ask or do any more; and the line of the old skill that leads to the mistake, copied word for word. If nothing in the skills explains it, leave the line empty, and say that it can be luck.` : "an empty list."}`;
}

/** Why the new skill lost a mistake. `line` is what the old skill says about it, if that explains it. */
export interface Why {
  why: string;
  line?: string;
}

export interface Reasons {
  /** The mistakes that the new skill names itself. */
  told: string[];
  lost: Record<string, Why>;
}

/** Undefined if the answer isn't in the right form. Lines that aren't in the skill don't count. */
export function readReasons(answer: unknown, oldText: string, newText: string, known: Named[], lost: Named[]): Reasons | undefined {
  const { told, lost: found } = (answer ?? {}) as { told?: unknown; lost?: unknown };
  if (!Array.isArray(told) || !Array.isArray(found)) return undefined;
  const isIn = (line: string, all: string) => line.length > 0 && plain(all).includes(plain(line));
  const why = (found as Record<string, unknown>[]).flatMap((l): [string, Why][] => {
    const line = text(l?.line);
    return lost.some((k) => k.id === l?.mistake) && text(l.why) ? [[String(l.mistake), { why: text(l.why), ...(isIn(line, oldText) ? { line } : {}) }]] : [];
  });
  return {
    told: known.filter(({ id }) => (told as Record<string, unknown>[]).some((t) => t?.mistake === id && isIn(text(t.line), newText))).map((k) => k.id),
    lost: Object.fromEntries(why),
  };
}

const plain = (words: string) => words.replace(/[\s*_`>#-]+/g, " ").trim().toLowerCase();

// What becomes of the new skill

/** For the chat that changes a copy of the skill. */
export function putBackText(lines: string[]): string {
  return `The skill in this folder is a new one, and it has to find what the old one found. It lost ${lines.length === 1 ? "this" : "these"}, which the old one still had:

${lines.map((l) => `- ${l}`).join("\n")}

Put ${lines.length === 1 ? "it" : "them"} back where it fits, in the form and the tone that the new skill has there. Read all of its files first. Change nothing else, and add no example: the skill should find such things because it asks for them. When you are done, say in one short sentence what you added and to which file.`;
}

/** Collie writes this for the person, so it is nothing that they keep saying. */
export const TAKES_PLACE = "A new skill takes the place of an old one in this project";

/** Where the new skill is: in this folder, there for all projects, or in the project itself. */
export type Place = "elsewhere" | "everywhere" | "here";

/** For a chat in a project that puts the new skill in the place of the old one, of which there is a copy. */
export function replaceText({ from, name, old, copy, place }: { from: string; name: string; old: string; copy: string; place: Place }): string {
  const out = name === old && place !== "everywhere" ? "" : `Take .claude/skills/${old} out of this project.`;
  const steps = [
    {
      elsewhere: name === old ? `Copy its folder, ${from}, to .claude/skills/${name}, in place of the one that is there.` : `Copy its folder, ${from}, to .claude/skills/${name}. ${out}`,
      everywhere: `The new skill is there for all projects already, so don't copy it. ${out}`,
      here: `The new skill is in .claude/skills/${name} already. ${out}`,
    }[place],
    "Look for every place that names the old skill or its files: CLAUDE.md, the rules, the other skills, the hooks and their settings, and the docs. Change them so that they fit the new one.",
    "If the old skill has something that belongs to this project only, and neither the new one nor the project's rules have it, tell me what it is. Don't add it yourself.",
  ];
  return `${TAKES_PLACE}: “${name}” instead of “${old}”. Both were tried on old pull requests, and I decided for the new one.

${steps.map((s, i) => `${i + 1}. ${s}`).join("\n")}

There is a copy of the old one in ${copy}. Don't commit anything. Tell me in a few lines what you changed.`;
}

/** A chat in the review's folder can read and write there, and nowhere else. `hidden` is the folder with the answers. */
export const examArgs = (hidden: string, settings: object) => [
  "--permission-mode=dontAsk",
  "--allowedTools", "Edit(./**)",
  "--disallowedTools", `Read(/${hidden}/**)`,
  // Neither the person's own rules, skills and servers nor what Claude has noted of earlier times.
  "--setting-sources=project",
  "--strict-mcp-config",
  "--settings", JSON.stringify({ ...settings, autoMemoryEnabled: false }),
  "--json-schema", REVIEW_SCHEMA,
]; // prettier-ignore

/** Without it, the chat would be done before its helpers are: https://code.claude.com/docs/en/env-vars */
export const EXAM_ENV = { CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: "1" };
