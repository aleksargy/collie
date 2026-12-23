// Runs inside the tab for reading a chat. It draws what Collie sends.

import type { Page } from "./reading.ts";

const vscode = acquireVsCodeApi();
let drawn = "";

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
  document.body.dataset.theme = data.theme;
  const link = el("a", "", "Write in it on claude.ai");
  if (data.url) link.setAttribute("href", data.url);
  document.body.replaceChildren(
    el("header", "", el("h1", "", data.title), el("p", "", data.where, " ", ...(data.url ? [link] : []))),
    ...data.said.map(entry),
    el("footer", "quiet", data.said.length ? data.state : `Nothing was said yet. ${data.state}`),
  );
  window.scrollTo(0, isAtEnd ? document.body.scrollHeight : scrollY);
});
vscode.postMessage("ready");
