// Runs inside Collie's pane. It draws what Collie sends, and sends back what was clicked. The pages are in page/.

import { accentOf } from "./accent.ts";
import { turnsOf } from "./inbox.ts";
import { box, openBox, updateBox } from "./page/box.ts";
import { drawField, field, redrawField } from "./page/field.ts";
import { logoFigure, repaint } from "./page/figures.ts";
import { focusFirst, focusItem, inboxPage, itemInUse, onInboxKey } from "./page/inbox.ts";
import { lessonsPage } from "./page/lessons.ts";
import { linesPage } from "./page/lines.ts";
import { notesPage } from "./page/notes.ts";
import { button, closeMenu, el, focus, span, type Child } from "./page/parts.ts";
import { planRow, projectsPage } from "./page/projects.ts";
import { settingsPage } from "./page/settings.ts";
import { keep, note, send, state } from "./page/state.ts";
import type { Drawing, Order, PageName, Pane } from "./pane.ts";
import { zoomOf, type Widths } from "./sizes.ts";

const PAGES: Record<PageName, (pane: Pane) => Child[]> = { Projects: projectsPage, Inbox: inboxPage, Lines: linesPage, Lessons: lessonsPage, Notes: notesPage, Settings: settingsPage };
/** Settings are behind the gear above. */
const TABS: PageName[] = ["Projects", "Inbox", "Lines", "Lessons", "Notes"];

// It can be a page from before an update, which isn't there any more.
if (!(state.kept.page in PAGES)) note({ page: "Projects" });

let drawn = "";
/** True from when a mouse button goes down until the click has come. */
let isPressed = false;

const nav = el("nav");
const main = el("main");
const foot = el("footer");
document.body.append(field, nav, main, foot, box);

state.draw = () => {
  const { drawing, kept } = state;
  if (!drawing) return;
  // Drawing again would close a menu that is open, and take away what is just being clicked.
  if (isPressed || document.activeElement?.matches("main select") || document.querySelector(".menu")) return;
  // The box draws itself.
  const now = JSON.stringify([drawing, kept.page, kept.turned, kept.notesOf, kept.lines]);
  if (now === drawn) return;
  drawn = now;
  const { pane, theme } = drawing;
  const { page } = kept;
  const isSame = main.dataset.page === page;
  const focused = document.activeElement?.getAttribute("data-id");
  const scrolled = isSame ? main.scrollTop : 0;
  const item = itemInUse();
  if (document.body.dataset.theme !== theme) repaint();
  document.body.dataset.theme = theme;
  colour();
  main.dataset.page = page;
  drawField(pane, show);
  // The dog in the field is Collie. Without the field, its logo stands beside the tabs.
  nav.replaceChildren(...TABS.map((t) => tab(t, pane)), ...(pane.hasFlock ? [] : [logoFigure()]));
  main.replaceChildren(...PAGES[page](pane).filter((c): c is Node | string => Boolean(c)));
  foot.replaceChildren(...[planRow(pane, page)].filter((e) => e !== undefined));
  updateBox(pane);
  main.scrollTop = scrolled;
  if (focused) focus(focused);
  // It is gone, because the person has just dealt with it. The next one is in its place.
  if (focused?.startsWith("item:") && document.activeElement === document.body) focusItem(item);
};

function tab(page: PageName, pane: Pane): HTMLElement {
  const { waiting, ready } = page === "Inbox" ? turnsOf(pane) : { waiting: [], ready: [] };
  const news = page === "Inbox" && pane.months.news ? 1 : 0;
  // What someone has opened is no longer news.
  const count = waiting.length + ready.filter((c) => !c.opened).length + news;
  const e = button(`page:${page}`, "", () => show(page), page, count > 0 && span("badge", String(count)));
  if (page === state.kept.page) e.setAttribute("aria-current", "page");
  return e;
}

function show(page: PageName): void {
  keep({ page });
  if (page === "Inbox") setTimeout(focusFirst);
}

// Colours

/** The theme's own accent can be one that means something else here, like red. CSS can't tell. */
function colour(): void {
  const style = getComputedStyle(document.documentElement);
  const { accent, onAccent } = document.body.dataset.theme === "vscode" ? accentOf((name) => style.getPropertyValue(`--vscode-${name}`).trim()) : {};
  for (const [name, value] of Object.entries({ "--accent": accent, "--on-accent": onAccent })) {
    if (value === undefined) document.body.style.removeProperty(name);
    else document.body.style.setProperty(name, value);
  }
}
// VS Code writes the colours of a new theme there, and says on the body whether it is a light one.
function onTheme(): void {
  colour();
  repaint();
  drawn = "";
  state.draw();
  redrawField();
}
new MutationObserver(onTheme).observe(document.documentElement, { attributes: true, attributeFilter: ["style"] });
new MutationObserver(onTheme).observe(document.body, { attributes: true, attributeFilter: ["class"] });

// Letting go of a menu's own list doesn't count as letting go here.
document.addEventListener("pointerdown", (e) => (isPressed = !(e.target instanceof HTMLSelectElement)), true);
document.addEventListener("pointerup", () => setTimeout(letGo), true);
document.addEventListener("pointercancel", letGo, true);
document.addEventListener("contextmenu", (e) => (e.target as Element).closest("textarea") || e.preventDefault());
document.addEventListener("pointerdown", (e) => (e.target as Element).closest(".menu") || closeMenu(), true);
document.addEventListener("scroll", closeMenu, true);
document.addEventListener("keydown", onInboxKey);
window.addEventListener("blur", letGo);
window.addEventListener("blur", closeMenu);

function letGo(): void {
  isPressed = false;
  state.draw();
}

window.addEventListener("message", ({ data }: MessageEvent<Drawing | Order>) => {
  if ("show" in data) return show(data.show);
  if ("write" in data) return openBox(data.root, data.text);
  state.drawing = data;
  state.draw();
  measure(); // the window can get wider or narrower without this page
});
let measured: Widths | undefined;

/** VS Code tells extensions nothing about sizes. This page is as wide as the left side. */
function measure(): void {
  // Only the outer width doesn't grow and shrink with the zoom.
  const now = { window: Math.round(window.outerWidth / zoomOf(window.devicePixelRatio)), left: window.innerWidth };
  if (JSON.stringify(now) === JSON.stringify(measured)) return;
  measured = now;
  send({ do: "size", ...now });
}
window.addEventListener("resize", measure);
measure();
send({ do: "ready" });
