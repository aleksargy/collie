// Challenging a spec or a plan before anything is built: a fresh Claude, which knows nothing of the chat that wrote it and
// can only read, looks for gaps and wrong assumptions. The person picks which of its findings count, and only those go
// back to the chat that wrote it. Then the person can have it challenged again. What Collie does with it is in challenges.ts.

export type Severity = "blocker" | "major" | "minor" | "question";

export const SEVERITIES: Severity[] = ["blocker", "major", "minor", "question"];

export interface Finding {
  severity: Severity;
  /** In a few words. */
  title: string;
  /** The heading or step that it is about. */
  where?: string;
  /** The spec's own words. */
  quote?: string;
  problem: string;
  /** Places in the code that show it. */
  evidence: { file: string; line?: number }[];
  suggestion?: string;
  /** Its number in the last round, if it was found then too. */
  earlier?: number;
}

/** What the person decided about a finding. Undefined: nothing yet. */
export type Choice = "send" | "skip";

export interface Round {
  /** When it began, and when its findings came. */
  at: number;
  endedAt?: number;
  findings: Finding[];
  /** The numbers of the last round's findings that are dealt with now. */
  fixed: number[];
  /** By the number of the finding, from 1. */
  picks: Record<string, Choice>;
  /** What the person adds to a finding, by its number. */
  notes: Record<string, string>;
  /** When the findings that count went back to the chat that wrote it. */
  sentAt?: number;
  /** Why it has no findings, if it went wrong. */
  problem?: string;
  /** Of the spec as the fresh Claude read it, to tell whether it changed since. */
  hash?: string;
}

/** What was challenged. */
export interface Spec {
  root: string;
  /** In the project, for a spec in a file. */
  file?: string;
  /** For a plan that a chat waits with: that chat's plan, as it was. */
  plan?: string;
  /** A name for it, such as the file's. */
  title: string;
  /** The chat that wrote it, if anybody knows. */
  author?: { session: string; title: string };
  rounds: Round[];
  /** The fresh Claude that is at it now, and the window that runs it. */
  running?: { session?: string; window: number };
}

/** Of a long plan, so much goes to the fresh Claude. */
const MOST_PLAN = 60_000;

/** What the fresh Claude is told. `last` is the round before, if there was one. */
export function challengeText(spec: Pick<Spec, "file" | "plan">, last?: Round): string {
  const what = spec.file
    ? `the spec in \`${spec.file}\`. Read it first, all of it.`
    : `a plan that another chat in this project wrote, and waits with until the person says yes:\n\n<plan>\n${(spec.plan ?? "").slice(0, MOST_PLAN)}\n</plan>`;
  return `Challenge ${what}

Nothing has been built from it yet. The chat that wrote it shares the blind spots of the conversation it came from, and you don't. Your job is to find what is wrong with it, not to agree with it. Read the code that it is about, so that you can tell where it doesn't fit.

Look for these, the worst first:
1. Contradictions within it, and between it and the code.
2. Gaps: cases, errors and states that it doesn't cover.
3. Steps that don't follow, or that need something that doesn't exist yet.
4. Risks: security, data that can be lost, cost, and what is hard to undo.
5. Requirements that are unclear or can't be tested.
6. Questions that only the person can answer.

For each finding, quote its words, and give the file and line for every claim about the code. Say only what you are sure of. To have no findings is a good answer too. Don't invent any to have something to say, and leave out matters of taste.

Severity: "blocker" if building it as written would go wrong, "major" for a real gap or a wrong assumption, "minor" for something small that is still worth fixing, "question" for what only the person can decide. Don't change anything.${last ? earlierText(last) : ""}`;
}

function earlierText({ findings, picks, notes }: Round): string {
  const lines = findings.map((f, i) => {
    const n = i + 1;
    const how = picks[n] === "send" ? "the person sent it back to be fixed" : picks[n] === "skip" ? "the person left it out: don't raise it again" : "the person didn't decide";
    const note = notes[n]?.trim();
    return `${n}. [${f.severity}] ${f.title}. ${how}${note ? `, and noted: “${note}”` : ""}`;
  });
  return `

It was challenged before, and it may have changed since. These were the findings then:
${lines.join("\n")}

Put the numbers of those that are dealt with now under "fixed". If one of them is still there, report it again with its number under "earlier".`;
}

/** The form of the fresh Claude's answer. */
export const FINDINGS_SCHEMA = JSON.stringify({
  type: "object",
  properties: {
    findings: {
      type: "array",
      items: {
        type: "object",
        properties: {
          severity: { type: "string", enum: SEVERITIES },
          title: { type: "string" },
          where: { type: "string" },
          quote: { type: "string" },
          problem: { type: "string" },
          evidence: { type: "array", items: { type: "object", properties: { file: { type: "string" }, line: { type: "integer" } }, required: ["file"] } },
          suggestion: { type: "string" },
          earlier: { type: "integer" },
        },
        required: ["severity", "title", "problem"],
      },
    },
    fixed: { type: "array", items: { type: "integer" } },
  },
  required: ["findings"],
});

const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** Undefined if the answer isn't in that form. The worst come first. */
export function readFindings(answer: unknown): { findings: Finding[]; fixed: number[] } | undefined {
  const { findings, fixed } = (answer ?? {}) as { findings?: unknown; fixed?: unknown };
  if (!Array.isArray(findings)) return undefined;
  const all = (findings as Record<string, unknown>[]).flatMap((f): Finding[] => {
    const [title, problem] = [text(f?.title), text(f?.problem)];
    if (!title && !problem) return [];
    const severity = SEVERITIES.includes(f.severity as Severity) ? (f.severity as Severity) : "minor";
    const evidence = (Array.isArray(f.evidence) ? (f.evidence as Record<string, unknown>[]) : []).flatMap((e) =>
      text(e?.file) ? [{ file: text(e.file), ...(Number.isInteger(e.line) && (e.line as number) > 0 ? { line: e.line as number } : {}) }] : [],
    );
    const more = Object.fromEntries((["where", "quote", "suggestion"] as const).map((k) => [k, text(f[k])]).filter(([, v]) => v));
    const earlier = Number.isInteger(f.earlier) && (f.earlier as number) > 0 ? { earlier: f.earlier as number } : {};
    return [{ severity, title: title || problem.split("\n")[0]!.slice(0, 80), problem: problem || title, evidence, ...more, ...earlier }];
  });
  const order = (f: Finding) => SEVERITIES.indexOf(f.severity);
  const sorted = all.map((f, i) => ({ f, i })).sort((a, b) => order(a.f) - order(b.f) || a.i - b.i).map(({ f }) => f);
  const numbers = Array.isArray(fixed) ? [...new Set((fixed as unknown[]).filter((n): n is number => Number.isInteger(n) && (n as number) > 0))] : [];
  return { findings: sorted, fixed: numbers };
}

/** How many of each, such as "1 blocker, 2 major". */
export function countOf(findings: Finding[]): string {
  if (!findings.length) return "no findings";
  const name = (s: Severity, n: number) => (s === "question" ? `${n} question${n === 1 ? "" : "s"}` : s === "blocker" ? `${n} blocker${n === 1 ? "" : "s"}` : `${n} ${s}`);
  return SEVERITIES.flatMap((s) => {
    const n = findings.filter((f) => f.severity === s).length;
    return n ? [name(s, n)] : [];
  }).join(", ");
}

/** The findings that the person picked, with their notes, by their number. */
export function picked({ findings, picks }: Round): { n: number; finding: Finding }[] {
  return findings.flatMap((finding, i) => (picks[i + 1] === "send" ? [{ n: i + 1, finding }] : []));
}

/** What goes back to the chat that wrote it. */
export function sendText(spec: Pick<Spec, "file" | "plan">, round: Round): string {
  const chosen = picked(round);
  const lines = chosen.map(({ n, finding: { severity, title, where, quote, problem, evidence, suggestion } }, i) => {
    const parts = [
      `${i + 1}. [${severity}] ${title}${where ? ` (${where})` : ""}`,
      quote && `   It says: “${quote}”`,
      `   ${problem}`,
      evidence.length && `   See ${evidence.map(({ file, line }) => (line ? `${file}:${line}` : file)).join(", ")}.`,
      suggestion && `   Suggestion: ${suggestion}`,
      round.notes[n]?.trim() && `   The person adds: ${round.notes[n]!.trim()}`,
    ];
    return parts.filter(Boolean).join("\n");
  });
  const which = spec.file ? `your spec \`${spec.file}\`` : "your plan";
  const what = chosen.length === 1 ? "this finding, which the person picked" : `these ${chosen.length} findings, which the person picked`;
  const left = round.findings.length - chosen.length;
  const rest = left ? ` It found ${left === 1 ? "one more, which doesn't count" : `${left} more, which don't count`}: leave ${left === 1 ? "it" : "them"} out.` : "";
  const then = spec.file ? "Change the spec for them. Don't start building yet." : "Change the plan for them, and show it again.";
  return `Before anything is built, a fresh Claude challenged ${which}. It has ${what}:

${lines.join("\n\n")}
${rest ? `\n${rest.trim()}\n` : ""}
${then} Where a finding is wrong, say why in one line.`;
}
