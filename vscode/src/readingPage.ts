// Runs inside the tab for reading a chat. It draws what Collie sends.

import { el } from "./page/dom.ts";
import { icon } from "./page/icons.ts";
import type { Asked, Do, Page } from "./reading.ts";

const vscode = acquireVsCodeApi();
let drawn = "";
let said: string[] = [];
let visits = 0;
let asked = 0;

declare function acquireVsCodeApi(): { postMessage(message: Do): void };

const button = (label: string, what: Do, look = "") => el("button", { class: look, "data-id": what.do, click: () => vscode.postMessage(what) }, label);

/** The page's rules keep everything in it from running or loading, see webPage.ts. */
function words(html: string): HTMLElement {
  const e = el("div", { class: "words" });
  e.innerHTML = html;
  // VS Code puts its settings for diagrams first.
  for (const extra of e.querySelectorAll(":scope > [aria-hidden]")) extra.remove();
  for (const folded of e.querySelectorAll("details")) folded.open = true;
  return e;
}

/** What the person wrote. What they answer to is in lines that start with ">". */
function own(text: string): HTMLElement {
  const parts: { isQuote: boolean; lines: string[] }[] = [];
  for (const line of text.split("\n")) {
    const isQuote = line.startsWith(">");
    if (parts.at(-1)?.isQuote !== isQuote) parts.push({ isQuote, lines: [] });
    parts.at(-1)!.lines.push(isQuote ? line.replace(/^> ?/, "") : line);
  }
  const said = parts.map(({ isQuote, lines }) => ({ isQuote, text: lines.join("\n").trim() })).filter((p) => p.text);
  return el("div", { class: "words plain" }, ...said.map((p) => el(p.isQuote ? "blockquote" : "div", {}, p.text)));
}

function entry({ who, html, text = "", did }: Page["said"][number], i: number, all: Page["said"]): HTMLElement {
  // Claude often says several things in a row.
  const goesOn = html !== undefined && all[i - 1]?.html !== undefined;
  return el(
    "article",
    html === undefined ? { class: "person" } : {},
    !goesOn && el("h2", {}, who),
    html === undefined ? own(text) : words(html),
    did !== "" && el("p", { class: "quiet" }, `Used ${did}`),
  );
}

const LOOKS: Record<string, string> = { "+": "in", "-": "out" };

function part({ look, name, text, html }: Asked["parts"][number]): HTMLElement {
  const what = html !== undefined ? words(html) : look === "words" ? el("div", { class: "plain" }, text) : el("pre", {}, ...(look === "changes" ? text.split("\n").map((l) => el("div", { class: LOOKS[l.charAt(0)] ?? "" }, l)) : [text]));
  return el("div", { class: `part ${look}` }, name !== undefined && el("h3", {}, name), what);
}

/** All of it, and the buttons under it: whoever gets to them has seen what they say yes to. */
function question({ id, lead, about, parts, isQuestion, next }: Asked): HTMLElement {
  const buttons = isQuestion ? [button("Answer…", { do: "choose", id }, "first")] : [button("Allow", { do: "allow", id }, "first"), button("Deny", { do: "deny", id })];
  return el(
    "section",
    { class: "asks", tabindex: "-1", "data-id": "asks" },
    next !== undefined && el("p", { class: "next" }, icon("check"), `${next} This is the next question.`),
    el("h2", {}, lead),
    about !== undefined && el("p", { class: "quiet" }, `In Claude's words: ${about}`),
    ...parts.map(part),
    el("div", { class: "buttons" }, ...buttons, !isQuestion && el("span", { class: "quiet" }, "If you deny it, Claude stops, and you can say what to do instead.")),
  );
}

window.addEventListener("message", ({ data }: MessageEvent<Page>) => {
  const now = JSON.stringify(data);
  if (now === drawn) return;
  const { scrollY, innerHeight } = window;
  const isAtEnd = drawn === "" || scrollY + innerHeight > document.body.scrollHeight - 40;
  drawn = now;
  // Where the person reads. The first articles drop out as new ones come.
  const top = (e: Element | undefined | null) => e?.getBoundingClientRect().top ?? 0;
  const articles = [...document.querySelectorAll("article")];
  const inSight = articles.findIndex((e) => e.getBoundingClientRect().bottom > 0);
  const before = top(articles[inSight]);
  const held = document.activeElement?.getAttribute("data-id");
  const all = data.said.map((s) => JSON.stringify(s));
  const dropped = Math.max(0, said.indexOf(all[0] ?? ""));
  said = all;
  document.body.dataset.theme = data.theme;
  const { title, where, url, state, asks, canOpen } = data;
  const header = el("header", {}, el("h1", {}, title), el("p", {}, where, " ", url !== undefined && el("a", { href: url }, "Write in it on claude.ai")));
  document.body.replaceChildren(
    header,
    ...data.said.map(entry),
    asks ? question(asks) : el("footer", { class: "quiet" }, data.said.length ? state : `Nothing was said yet. ${state}`, canOpen === true && button("Open it on the right", { do: "open" })),
  );
  const [isNew, isVisit] = [asks?.id !== asked, visits !== data.visits];
  [asked, visits] = [asks?.id ?? 0, data.visits];
  const its = document.querySelector<HTMLElement>(".asks");
  const same = document.querySelectorAll("article")[inSight - dropped];
  // Without the keyboard on Allow: that should take a look at the question first.
  if (its && isVisit) its.focus({ preventScroll: true });
  else if (held && !(isNew && held !== "asks")) document.querySelector<HTMLElement>(`[data-id="${held}"]`)?.focus({ preventScroll: true });
  if (its && (isVisit || (isNew && isAtEnd))) {
    const isLong = its.offsetHeight > innerHeight - header.offsetHeight;
    window.scrollTo(0, isLong ? window.scrollY + top(its) - header.offsetHeight : document.body.scrollHeight);
  } else if (isAtEnd && !its) window.scrollTo(0, document.body.scrollHeight);
  else if (same) window.scrollBy(0, top(same) - before);
});
// A form in what was said would leave the page.
document.addEventListener("submit", (e) => e.preventDefault());
vscode.postMessage({ do: "ready" });
