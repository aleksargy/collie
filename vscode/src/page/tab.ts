// Runs inside a tab of Collie's own in the middle of the window. It draws what Collie sends, whenever that has changed.

import type { TabDrawing } from "../editorTab.ts";
import type { Child } from "./dom.ts";

declare function acquireVsCodeApi(): { postMessage(message: unknown): void };

/** `make` makes what is on the page. The person keeps their place, and the button that they are on if it has a data-id. */
export function drawTab<Page, Do>(make: (page: Page, send: (what: Do) => void) => Child[]): void {
  const vscode = acquireVsCodeApi();
  let drawn = "";
  window.addEventListener("message", ({ data }: MessageEvent<TabDrawing<Page>>) => {
    const now = JSON.stringify(data);
    if (now === drawn) return;
    drawn = now;
    const { theme, page } = data;
    document.body.dataset.theme = theme;
    if (!page) return;
    const held = document.activeElement?.getAttribute("data-id");
    const { scrollY } = window;
    document.body.replaceChildren(...make(page, (what) => vscode.postMessage(what)).filter((c): c is Node | string => Boolean(c)));
    if (held) document.querySelector<HTMLElement>(`[data-id="${CSS.escape(held)}"]`)?.focus();
    window.scrollTo(0, scrollY);
  });
  vscode.postMessage("ready");
}
