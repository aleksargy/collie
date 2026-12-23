// Runs inside the tab for reading a chat. It draws what Collie sends.

import type { Page } from "./reading.ts";

const vscode = acquireVsCodeApi();
let drawn = "";
let said: string[] = [];

declare function acquireVsCodeApi(): { postMessage(message: unknown): void };

function el(tag: string, look: string, ...children: (Node | string)[]): HTMLElement {
  const e = document.createElement(tag);
  e.className = look;
  e.append(...children);
  return e;
}

function entry({ who, html, text, did }: Page["said"][number], i: number, all: Page["said"]): HTMLElement {
  const words = el("div", html === undefined ? "words plain" : "words", text ?? "");
  // The page's rules keep everything in it from running or loading, see reading.ts.
  if (html !== undefined) words.innerHTML = html;
  // VS Code puts its settings for diagrams first.
  for (const e of words.querySelectorAll(":scope > [aria-hidden]")) e.remove();
  // Claude often says several things in a row.
  const goesOn = html !== undefined && all[i - 1]?.html !== undefined;
  return el("article", html === undefined ? "person" : "", ...(goesOn ? [] : [el("h2", "", who)]), words, ...(did ? [el("p", "quiet", `Used ${did}`)] : []));
}

window.addEventListener("message", ({ data }: MessageEvent<Page>) => {
  const now = JSON.stringify(data);
  if (now === drawn) return;
  const { scrollY, innerHeight } = window;
  const isAtEnd = drawn === "" || scrollY + innerHeight > document.body.scrollHeight - 40;
  drawn = now;
  // Where the person reads. The first articles drop out as new ones come.
  const top = (e: Element | undefined) => e?.getBoundingClientRect().top ?? 0;
  const articles = [...document.querySelectorAll("article")];
  const inSight = articles.findIndex((e) => e.getBoundingClientRect().bottom > 0);
  const before = top(articles[inSight]);
  const all = data.said.map((s) => JSON.stringify(s));
  const dropped = Math.max(0, said.indexOf(all[0] ?? ""));
  said = all;
  document.body.dataset.theme = data.theme;
  const link = el("a", "", "Write in it on claude.ai");
  if (data.url) link.setAttribute("href", data.url);
  document.body.replaceChildren(
    el("header", "", el("h1", "", data.title), el("p", "", data.where, " ", ...(data.url ? [link] : []))),
    ...data.said.map(entry),
    el("footer", "quiet", data.said.length ? data.state : `Nothing was said yet. ${data.state}`),
  );
  const same = document.querySelectorAll("article")[inSight - dropped];
  if (isAtEnd) window.scrollTo(0, document.body.scrollHeight);
  else if (same) window.scrollBy(0, top(same) - before);
});
// A form in what was said would leave the page.
document.addEventListener("submit", (e) => e.preventDefault());
vscode.postMessage("ready");
