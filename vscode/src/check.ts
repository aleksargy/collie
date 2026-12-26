// Whether a chat did all that it was asked to, and what it came across and left. That takes someone who understands it, so
// a fresh chat reads what was said and looks at the code. It can only read, like the one that reviews.

/** Something that the person asked for. */
export interface Asked {
  what: string;
  isThere: boolean;
}

/** Something that Claude said it had found, and did nothing about. */
export interface Left {
  text: string;
  file?: string;
}

export interface Checked {
  asked: Asked[];
  left: Left[];
  /** Which of the points that were open before are settled now, by their place in the list. */
  settled: number[];
}

const MOST_ASKED = 8000;
const MOST_SAID = 16_000;

export function checkText({ asked, said, files, open }: { asked: string[]; said: string[]; files: string[]; open: string[] }): string {
  return `Another chat in this project says that it is done. Find out two things about it. Don't change anything.

What the person said to it, one message after the other:
<asked>
${endOf(asked, MOST_ASKED)}
</asked>

What Claude said in that chat since the person's last message:
<said>
${endOf(said, MOST_SAID)}
</said>

It changed these files:
${files.map((f) => `- ${f}`).join("\n") || "- none"}
${open.length ? `\nThese points were still open before:\n${open.map((o, i) => `${i + 1}. ${o}`).join("\n")}\n` : ""}
First: is all there that the person asked for? List each separate thing that they wanted done, in a few words and in their language, and look in the code whether it is there. Don't take Claude's word for it. A later message can change or take back an earlier one. Questions, remarks, and wishes about how Claude should answer are not things to do, so leave them out. Say that something isn't there only when you are sure.

Second: what did Claude come across and leave? List each problem or gap that Claude itself names in what it said, and that it says it hasn't dealt with: out of scope, not handled, not tested, turned off, left for later. One short sentence each, so that someone who hasn't read the chat understands it. Leave out ideas for improvements, questions to the person, and what is part of the plan. An empty list is a good answer.${open.length ? "\n\nThird: which of the points that were open before are settled now? Give their numbers." : ""}`;
}

/** The end counts most. */
function endOf(texts: string[], most: number): string {
  const all = texts.join("\n\n");
  return all.length > most ? `…${all.slice(-most)}` : all;
}

/** The form of the answer. */
export const CHECK_SCHEMA = JSON.stringify({
  type: "object",
  properties: {
    asked: { type: "array", items: { type: "object", properties: { what: { type: "string" }, isThere: { type: "boolean" } }, required: ["what", "isThere"] } },
    left: { type: "array", items: { type: "object", properties: { text: { type: "string" }, file: { type: "string" } }, required: ["text"] } },
    settled: { type: "array", items: { type: "integer" } },
  },
  required: ["asked", "left"],
});

/** Undefined if the answer isn't in that form. */
export function readChecked(answer: unknown): Checked | undefined {
  const { asked, left, settled = [] } = (answer ?? {}) as Record<string, unknown>;
  if (!Array.isArray(asked) || !Array.isArray(left)) return undefined;
  const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");
  return {
    asked: (asked as Record<string, unknown>[]).flatMap((a) => (text(a?.what) && typeof a.isThere === "boolean" ? [{ what: text(a.what), isThere: a.isThere }] : [])),
    left: (left as Record<string, unknown>[]).flatMap((l) => (text(l?.text) ? [{ text: text(l.text), ...(text(l.file) ? { file: text(l.file) } : {}) }] : [])),
    settled: Array.isArray(settled) ? settled.filter((n): n is number => Number.isInteger(n)).map((n) => n - 1) : [],
  };
}

export const NOT_DONE = "You are not done yet.";

export function missingText(missing: string[]): string {
  const some = missing.length === 1 ? `this is missing:\n\n${missing[0]}` : `these are missing:\n\n${missing.map((m, i) => `${i + 1}. ${m}`).join("\n")}`;
  return `${NOT_DONE} Of what I asked for, ${some}\n\nDo that too. If you left it out on purpose, say why in one line.`;
}

const SHORT = 16;

/** Claude's own words about it: the first sentence that says something, so not only "Done." */
export function firstSentence(text: string, most = 110): string {
  const lines = text.split("\n").filter((l) => !/^\s*(#|\||```)/.test(l)).map((l) => l.replace(/^[\s>*-]+|\*\*|__|`/g, "").trim());
  const line = lines.find(Boolean) ?? "";
  let said = "";
  for (const sentence of line.split(/(?<=[.!?])\s+/)) {
    said = `${said} ${sentence}`.trim();
    if (said.length > SHORT) break;
  }
  return said.length > most ? `${said.slice(0, most - 1).trimEnd()}…` : said;
}
