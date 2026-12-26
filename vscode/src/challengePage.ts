// Runs inside the tab of a challenge. It draws what Collie sends, and says what the person picks.

import { picked, type Finding, type Round } from "./challenge.ts";
import type { ChallengeClick, ChallengePage } from "./challenges.ts";

const vscode = acquireVsCodeApi();
let page: ChallengePage | undefined;
let drawn = "";
/** What the person typed and Collie hasn't confirmed yet, by the finding's number. */
const typed = new Map<number, string>();
let timer: ReturnType<typeof setTimeout> | undefined;

declare function acquireVsCodeApi(): { postMessage(message: ChallengeClick): void };

type Child = Node | string | false | undefined;

/** Text only ever goes in as text: all of it comes from a model or from files. */
function el(tag: string, props: Record<string, string | (() => void)> = {}, ...children: Child[]): HTMLElement {
  const e = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (typeof value === "function")
      e.addEventListener("click", (event) => {
        event.preventDefault();
        value();
      });
    else e.setAttribute(name, value);
  }
  e.append(...children.filter((c): c is Node | string => Boolean(c)));
  return e;
}

const send = (click: ChallengeClick) => vscode.postMessage(click);
const button = (look: string, label: string, run: () => void, isOff = false) => {
  const b = el("button", { class: look, click: run }, label) as HTMLButtonElement;
  b.disabled = isOff;
  return b;
};
const plural = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;
const time = (at: number) => new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

function header(p: ChallengePage): HTMLElement {
  const { title, file, project, author, waits, number, count, runningSince } = p;
  const facts = [project, number > 1 || runningSince === undefined ? `round ${number}` : "", count].filter(Boolean).join(" · ");
  const who = author
    ? [`Written by “${author}”. `, el("a", { href: "#", click: () => send({ do: "author" }) }, "Another chat")]
    : ["Collie doesn't know which chat wrote it. ", el("a", { href: "#", click: () => send({ do: "author" }) }, "Choose the chat")];
  const plan = waits && { this: "The chat waits with this plan for your answer.", new: "The chat waits with a new plan now. Challenge again to have that one read.", none: "The chat doesn't wait with this plan any more." }[waits];
  return el(
    "header",
    {},
    el("h1", {}, "Challenge of ", el("a", { href: "#", class: "spec", title: file ?? "Open the chat", click: () => send({ do: "openSpec" }) }, file ?? title)),
    el("p", {}, facts),
    el("p", {}, ...(file ? who : [plan ?? ""])),
  );
}

function running(since: number): HTMLElement {
  const seconds = Math.max(0, Math.round((Date.now() - since) / 1000));
  const took = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  return el(
    "section",
    { class: "running" },
    el("span", { class: "spin" }),
    el("p", {}, "A fresh Claude reads it and the code it is about. It knows nothing of the chat that wrote it, and can't change anything. That takes a minute or two."),
    el("span", { class: "quiet" }, took),
    button("plain", "Stop", () => send({ do: "stop" })),
  );
}

function finding(f: Finding, n: number, round: Round, isLocked: boolean): HTMLElement {
  const choice = round.picks[n];
  const pick = (to: "send" | "skip") => () => send({ do: "pick", n, choice: choice === to ? "" : to });
  const toggle = (to: "send" | "skip", label: string) => {
    const b = button(`toggle ${to}`, label, pick(to), isLocked);
    b.setAttribute("aria-pressed", String(choice === to));
    return b;
  };
  const evidence = f.evidence.map(({ file, line }) => el("a", { href: "#", click: () => send({ do: "openFile", file, ...(line ? { line } : {}) }) }, line ? `${file}:${line}` : file));
  const note = el("textarea", { rows: "2", placeholder: "Your note. It goes back with this finding.", "data-n": String(n) }) as HTMLTextAreaElement;
  note.value = typed.get(n) ?? round.notes[n] ?? "";
  note.disabled = isLocked;
  note.addEventListener("input", () => {
    typed.set(n, note.value);
    clearTimeout(timer);
    timer = setTimeout(flush, 400);
  });
  note.addEventListener("blur", flush);
  return el(
    "article",
    { class: `finding ${choice ?? "open"}`, "data-n": String(n) },
    el("div", { class: "top" }, el("span", { class: `severity ${f.severity}` }, f.severity), el("h2", {}, f.title), f.where && el("span", { class: "where" }, f.where)),
    f.quote && el("blockquote", {}, f.quote),
    el("p", {}, f.problem),
    evidence.length > 0 && el("p", { class: "evidence" }, "See ", ...evidence.flatMap((e, i) => (i ? [", ", e] : [e]))),
    f.suggestion && el("p", { class: "suggestion" }, el("b", {}, "Suggestion: "), f.suggestion),
    f.earlier !== undefined && el("p", { class: "quiet" }, `Still there from the round before (${f.earlier} then).`),
    el("div", { class: "choose" }, toggle("send", "Counts"), toggle("skip", "Leave out")),
    choice === "send" && note,
  );
}

function flush(): void {
  clearTimeout(timer);
  for (const [n, text] of typed) send({ do: "note", n, text });
}

function footer(p: ChallengePage, round: Round | undefined): HTMLElement {
  const isRunning = p.runningSince !== undefined;
  const chosen = round ? picked(round).length : 0;
  const who = p.author ? `“${p.author}”` : "the chat that wrote it";
  const sent = round?.sentAt !== undefined && el("span", { class: "quiet" }, `Sent to ${who} at ${time(round.sentAt)}.`);
  const canSend = !isRunning && round?.endedAt !== undefined && round.sentAt === undefined && chosen > 0;
  const label = chosen ? `Send ${plural(chosen, "finding")} to ${who}` : "Pick the findings that count";
  const left = round && round.findings.length - chosen - Object.values(round.picks).filter((c) => c === "skip").length;
  return el(
    "footer",
    {},
    round?.sentAt === undefined && round?.endedAt !== undefined && round.findings.length > 0 && button("primary", label, () => send({ do: "send" }), !canSend),
    sent,
    button("plain", "Challenge again", () => send({ do: "again" }), isRunning),
    round?.findings.length ? button("plain", "Copy", () => send({ do: "copy" })) : false,
    !isRunning && round?.sentAt === undefined && left !== undefined && left > 0 && el("span", { class: "quiet" }, `${plural(left, "finding")} not picked yet.`),
  );
}

function draw(): void {
  if (!page) return;
  const p = page;
  const { round, runningSince, fixed, hasChanged } = p;
  const isRunning = runningSince !== undefined;
  const isLocked = isRunning || round?.sentAt !== undefined;
  const findings = round?.findings ?? [];
  const body: Child[] = [
    header(p),
    isRunning && running(runningSince),
    round?.problem && el("p", { class: "problem" }, `This round has no findings. ${round.problem}`),
    fixed.length > 0 && el("section", { class: "fixed" }, el("h2", {}, `Dealt with since the round before`), el("ul", {}, ...fixed.map((t) => el("li", {}, t)))),
    hasChanged && !isRunning && round?.endedAt !== undefined && el("p", { class: "quiet" }, "It has changed since this round. Challenge again to have the new version read."),
    round?.endedAt !== undefined && !round.problem && !findings.length && el("p", { class: "empty" }, "Nothing found. The fresh Claude saw no gaps or wrong assumptions worth a word."),
    ...findings.map((f, i) => finding(f, i + 1, round!, isLocked)),
    footer(p, round),
  ];
  // Where the keyboard was, so that a new drawing doesn't take it away.
  const focused = document.activeElement as HTMLElement | null;
  const n = focused?.closest("article")?.getAttribute("data-n");
  const isNote = focused?.tagName === "TEXTAREA";
  const [start, end] = isNote ? [(focused as HTMLTextAreaElement).selectionStart, (focused as HTMLTextAreaElement).selectionEnd] : [0, 0];
  const y = window.scrollY;
  document.body.dataset.theme = p.theme;
  document.body.replaceChildren(...body.filter((c): c is Node | string => Boolean(c)));
  window.scrollTo(0, y);
  if (isNote && n) {
    const again = document.querySelector<HTMLTextAreaElement>(`textarea[data-n="${n}"]`);
    again?.focus();
    again?.setSelectionRange(start, end);
  }
}

window.addEventListener("message", ({ data }: MessageEvent<ChallengePage>) => {
  // What Collie knows now is what was typed.
  for (const [n, text] of typed) if (data.round?.notes[n] === text) typed.delete(n);
  page = data;
  const now = JSON.stringify(data);
  if (now === drawn && data.runningSince === undefined) return;
  drawn = now;
  draw();
});
// The time while it runs.
setInterval(() => page?.runningSince !== undefined && draw(), 1000);
window.addEventListener("blur", flush);
send({ do: "ready" });
