// All of what a chat asks, for the page on which someone reads it before they say yes.

import type { Ask } from "./asks.ts";

/** A piece of it. In `changes`, each line begins with "+" if it comes in, with "-" if it goes out, and else with a space. */
export interface Part {
  look: "code" | "changes" | "plan" | "words";
  text: string;
  /** What it is, unless that is clear from what is above it. */
  name?: string;
}

export interface WholeAsk {
  /** A sentence that leads to the parts. */
  lead: string;
  /** How Claude puts it. */
  about?: string;
  parts: Part[];
}

/** Nobody sees these, or they change the order of what is around them. */
const HIDDEN = /[\0-\x08\x0b-\x1f\x7f-\x9f\u00ad\u200b-\u200f\u2028-\u202e\u2060-\u2069\ufeff]/g;
const seen = (text: string) => text.replace(/\r\n/g, "\n").replace(HIDDEN, (c) => `\\u{${c.codePointAt(0)!.toString(16)}}`);
/** What isn't worth a line of its own: where Claude Code keeps the plan. */
const KNOWN = ["planFilePath"];

/** `file` is there if the one that Claude wants to write exists already. */
export function wholeOf({ tool, kind, verb, object, input, questions, helper }: Ask, isFileThere = false): WholeAsk {
  const who = helper === undefined ? "Claude" : "One of Claude's helpers";
  const text = (key: string) => (typeof input[key] === "string" ? (input[key] as string) : undefined);
  /** With all else that a yes would allow. */
  const whole = (lead: string, shown: string[], parts: Part[], about?: string): WholeAsk => {
    const rest = Object.entries(input).filter(([key]) => !shown.includes(key) && !KNOWN.includes(key));
    const more: Part[] = rest.length ? [{ look: "code", ...(parts.length ? { name: "With" } : {}), text: rest.map(([key, value]) => `${key}: ${valueOf(value)}`).join("\n") }] : [];
    return { lead: `${who} ${lead}`, ...(about ? { about } : {}), parts: [...parts, ...more].map((p) => ({ ...p, text: p.look === "plan" ? p.text : seen(p.text) })) };
  };
  if (kind === "question") {
    const parts = questions.map(({ question, choices }): Part => ({ look: "words", name: question, text: choices.map((c) => `• ${c.label}${c.description ? `: ${c.description}` : ""}`).join("\n") }));
    return whole("asks you something:", ["questions"], parts);
  }
  const [command, plan, before, after, content] = ["command", "plan", "old_string", "new_string", "content"].map(text);
  if (tool === "Bash" && command !== undefined) return whole("wants to run this command:", ["command", "description"], [{ look: "code", text: command }], text("description"));
  if (tool === "Edit" && before !== undefined && after !== undefined) return whole(`wants to change ${object}${input.replace_all === true ? ", in every place where it says this" : ""}:`, ["file_path", "old_string", "new_string", "replace_all"], [{ look: "changes", text: changesOf(before, after) }]);
  if (tool === "Write" && content !== undefined) return whole(isFileThere ? `wants to replace all that is in ${object} with this:` : `wants to write ${object}:`, ["file_path", "content"], [{ look: "code", text: content }]);
  if (kind === "plan") return plan ? whole("has a plan and wants to start with it:", ["plan"], [{ look: "plan", text: plan }]) : whole("wants to start with its plan, but didn't say what is in it.", [], []);
  const wants = `wants to ${verb.charAt(0).toLowerCase()}${verb.slice(1)}`;
  const [only, ...others] = Object.entries(input);
  if (!only) return whole(`${wants} nothing else.`, [], []);
  // With nothing else in it, it says itself what it is.
  return others.length ? whole(`${wants} this:`, [], []) : whole(`${wants} this:`, [only[0]], [{ look: "code", text: valueOf(only[1]) }]);
}

const valueOf = (value: unknown) => (typeof value === "string" ? value : JSON.stringify(value, null, 2));

/** The lines that go out and those that come in, between the ones that stay. */
function changesOf(before: string, after: string): string {
  const [old, now] = [before, after].map((t) => (t === "" ? [] : t.replace(/\r\n/g, "\n").split("\n"))) as [string[], string[]];
  const most = Math.min(old.length, now.length);
  let top = 0;
  while (top < most && old[top] === now[top]) top++;
  let end = 0;
  while (end < most - top && old.at(-1 - end) === now.at(-1 - end)) end++;
  const marked = (sign: string, lines: string[]) => lines.map((l) => `${sign} ${l}`);
  return [...marked(" ", old.slice(0, top)), ...marked("-", old.slice(top, old.length - end)), ...marked("+", now.slice(top, now.length - end)), ...marked(" ", old.slice(old.length - end))].join("\n");
}
