// The field above the tabs: the whole flock at a glance. Whoever is at work grazes in the meadow on the left, whoever needs
// the person stands at the post beside the dog, and whoever is done is in the pen on the right. When a chat goes from one
// to the other, its sheep walks there once. The figures stay from one drawing to the next for that.

import { lambsThatFit, lookFor, MOST_LAMBS, sayLook } from "../flock.ts";
import { turnsOf } from "../inbox.ts";
import type { Chat, PageName, Pane } from "../pane.ts";
import { LAMB, POST } from "../sprites.ts";
import { el } from "./dom.ts";
import { CELL, coatNow, dogFigure, fenceFigure, lambFigure, postFigure, sheepFigure, tuftFigure } from "./figures.ts";
import { plural, runsFor } from "./parts.ts";
import { send } from "./state.ts";

/** From this width on, a pixel of a figure is two of the screen's. */
const WIDE = 400;
/** How fast a sheep walks, in pixels of its drawing each second. */
const SPEED = 26;
/** So much of a sheep stays in sight when the flock stands close together. */
const CLOSE = 10;
/** Closer than this, in the meadow and at the post, and the whole field is drawn at the smaller size instead. */
const LOOSE = { meadow: 15, post: 19 };
/** So much of the width is the pen's at most. */
const PEN_SHARE = 0.34;

const ground = el("div", { class: "ground" });
const said = el("div", { class: "said", "aria-hidden": "true" });
export const field = el("header", { class: "field", hidden: "" }, ground, said);

/** Where a chat stands says whose turn it is. */
type Place = "meadow" | "post" | "pen";

interface Standing {
  e: HTMLElement;
  x: number;
  place: Place;
  /** What it looks like, so that it is only drawn again when that changes. */
  look: string;
  arrives?: ReturnType<typeof setTimeout>;
}

const flock = new Map<string, Standing>();
let last: { pane: Pane; show: (page: PageName) => void } | undefined;
let scenery = "";
/** How many pixels of the screen one of a drawing is right now. */
let size = 1;

/** Whoever asked the computer or VS Code for less motion gets none: a sheep is at its new place at once. */
const isStill = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches || document.body.classList.contains("vscode-reduce-motion");

/** Places for `count` figures between `from` and `to`, as many as there is room for. They stand closer together before one is left out. */
function spread(count: number, from: number, to: number, cell: number, close: number): number[] {
  if (count < 1 || to - from < cell) return [];
  const most = Math.floor((to - from - cell) / close) + 1;
  const shown = Math.min(count, most);
  const step = shown > 1 ? Math.min(cell, (to - from - cell) / (shown - 1)) : 0;
  return Array.from({ length: shown }, (_, i) => Math.round(from + i * step));
}

export function drawField(pane: Pane, show: (page: PageName) => void): void {
  last = { pane, show };
  field.hidden = !pane.hasFlock;
  const width = ground.clientWidth;
  if (!pane.hasFlock || !width) return;
  const turns = turnsOf(pane);
  const { working } = turns;
  // What someone has opened is no longer news, as with the number on the Inbox.
  const news = turns.ready.filter((c) => !c.opened);
  const fresh = news.filter((c) => c.state !== "failed");
  // One that failed can't get up alone either. It lies with those that wait, behind them.
  const waiting = [...turns.waiting, ...news.filter((c) => c.state === "failed")];
  const inPen = (size: number) => Math.min(Math.max(fresh.length, 1), Math.max(1, Math.floor((width * PEN_SHARE) / (CELL.width * size))));
  const row = (count: number, step: number) => (count ? CELL.width + (count - 1) * step : 0);
  // Lambs need room between the sheep, and small ones are better than none.
  const beside = working.reduce((sum, c) => sum + Math.min(runsFor(c).length, MOST_LAMBS), 0) * (LAMB.width - 2);
  const meadow = beside ? working.length * CELL.width + beside : row(working.length, LOOSE.meadow);
  const fits = (size: number) => (meadow + row(waiting.length, LOOSE.post) + CELL.width + POST.width + inPen(size) * CELL.width) * size <= width;
  // Twice the size where the side bar is wide, as long as the flock has room like that.
  const u = width >= WIDE && fits(2) ? 2 : 1;
  const cell = CELL.width * u;
  field.style.setProperty("--u", String(u));
  size = u;
  const penned = fresh.slice(0, inPen(u));
  const penAt = width - Math.max(penned.length, 1) * cell;
  const dogAt = penAt - cell;
  const postAt = dogAt - 3 * u;
  // Those who need the person come first, but the meadow keeps room for one that works.
  const room = postAt + 2 * u;
  const near = cell - 4 * u;
  const least = working.length ? Math.min(cell + 6 * u, room) : 0;
  const most = Math.max(0, Math.floor((room - least - cell) / (CLOSE * u)) + 1);
  const shown = Math.min(waiting.length, most);
  const step = shown > 1 ? Math.min(near, (room - least - cell) / (shown - 1)) : 0;
  // The one that waits longest stands next to the dog.
  const asking = Array.from({ length: shown }, (_, i) => Math.round(room - cell - i * step));
  const meadowTo = (asking.at(-1) ?? room) - 2 * u;
  // Every sheep has as many of its lambs beside it as there is room for, the same number at most for each.
  const lamb = (LAMB.width - 2) * u;
  const mostLambs = lambsThatFit(working.map((c) => runsFor(c).length), Math.floor((meadowTo - working.length * cell) / lamb));
  const lambsOf = (c: Chat) => runsFor(c).slice(0, mostLambs);
  const isLoose = working.length * cell <= meadowTo;
  const grazing = isLoose ? working.reduce<number[]>((xs, c, i) => [...xs, i ? xs[i - 1]! + cell + lambsOf(working[i - 1]!).length * lamb : 0], []) : spread(working.length, 0, meadowTo, cell, CLOSE * u);

  const places = new Map<string, { chat: Chat; x: number; place: Place }>();
  asking.forEach((x, i) => places.set(waiting[i]!.name, { chat: waiting[i]!, x, place: "post" }));
  grazing.forEach((x, i) => places.set(working[i]!.name, { chat: working[i]!, x, place: "meadow" }));
  penned.forEach((chat, i) => places.set(chat.name, { chat, x: penAt + i * cell, place: "pen" }));

  // What doesn't walk is drawn anew when it changes: grass, post, pen, dog and lambs.
  const lambs = working.flatMap((c, i) => lambsOf(c).map((says, n) => ({ x: grazing[i]! + cell - 4 * u + n * lamb, mark: c.mark, says })));
  const sits = waiting.length > 0;
  const now = JSON.stringify([width, u, penAt, penned.length, dogAt, sits, lambs, waiting.map((c) => c.name), fresh.length, coatNow()]);
  if (now !== scenery) {
    scenery = now;
    for (const e of [...ground.querySelectorAll(":scope > :not(.sheep)")]) e.remove();
    const put = (e: HTMLElement, x: number, look: string) => {
      e.classList.add(...look.split(" "));
      e.style.left = `${x}px`;
      ground.append(e);
      return e;
    };
    for (let x = 5 * u, i = 0; x < postAt - 5 * u; x += (17 + ((i * 7) % 11)) * u, i++) put(tuftFigure(i, { scale: u }), x, "back");
    put(postFigure({ scale: u }), postAt, "back");
    if (!penned.length) put(fenceFigure({ scale: u }), penAt, "back");
    for (const { x, mark, says } of lambs) put(lambFigure(mark, { scale: u }), x, "lamb").title = says;
    put(dogButton(dogFigure(sits, { scale: u }), waiting, fresh.length, show), dogAt, "dog");
  }

  for (const [name, standing] of flock) {
    if (places.has(name)) continue;
    clearTimeout(standing.arrives);
    standing.e.remove();
    flock.delete(name);
  }
  for (const [name, { chat, x, place }] of places) {
    const look = JSON.stringify([lookFor(chat), u, chat.title, chat.doing, coatNow()]);
    const before = flock.get(name);
    if (!before) {
      const e = el("button", { class: "sheep", "data-id": `field:${name}`, click: () => send({ do: "open", root: chat.root, name }) });
      e.style.left = `${x}px`;
      ground.append(e);
      flock.set(name, { e, x, place, look: "" });
      settle(name, chat, look);
    } else if (before.place !== place && before.x !== x && !isStill()) {
      // Only whose turn has changed walks. The others make room without a step.
      before.place = place;
      walk(before, name, chat, x, look);
    } else if (before.arrives !== undefined) {
      // It is still on its way. Where it is going may have moved a little, and it looks like this once it is there.
      before.look = look;
      before.place = place;
      if (before.x !== x) before.e.style.left = `${(before.x = x)}px`;
    } else if (before.look !== look || before.x !== x) {
      before.place = place;
      before.e.style.left = `${(before.x = x)}px`;
      settle(name, chat, look);
    }
    // In the meadow they look to the right, so the one on the left is in front, or nobody would see its head and its hat.
    flock.get(name)!.e.style.zIndex = String(chat.state === "working" ? 300 - Math.round(x / u / 4) : 10 + Math.round(x / u / 4));
  }

  const count = (n: number, one: string, many: string) => (n ? `${n} ${n === 1 ? one : many}` : "");
  const all = [count(working.length, "working", "working"), count(waiting.length, "needs you", "need you"), count(fresh.length, "ready to review", "ready to review")];
  field.setAttribute("aria-label", `The flock: ${all.filter(Boolean).join(", ") || "nobody needs you"}`);
  said.replaceChildren(...(all.some(Boolean) ? all : ["Nobody needs you.", "", ""]).map((text) => el("span", {}, text)));
}

/** The figure as the chat is doing now, and what it is about for whoever points at it. */
function settle(name: string, chat: Chat, look: string): void {
  const standing = flock.get(name);
  if (!standing) return;
  standing.look = look;
  standing.arrives = undefined;
  standing.e.classList.remove("walks", "back-again");
  standing.e.replaceChildren(sheepFigure(lookFor(chat), { scale: size }));
  standing.e.title = [chat.title, `${chat.project} · ${sayLook(chat)}`, chat.doing].filter(Boolean).join("\n");
  standing.e.setAttribute("aria-label", `${chat.title}: ${sayLook(chat)}`);
}

/** It walks to its new place once, and only then stands as it is doing now. */
function walk(standing: Standing, name: string, chat: Chat, x: number, look: string): void {
  const { hat, mark } = lookFor(chat);
  const seconds = Math.min(4, Math.max(0.5, Math.abs(x - standing.x) / (SPEED * size)));
  clearTimeout(standing.arrives);
  standing.e.replaceChildren(sheepFigure({ pose: "walk", hat, mark }, { scale: size }));
  // The drawing looks to the right.
  standing.e.classList.toggle("back-again", x < standing.x);
  standing.e.classList.add("walks");
  standing.e.style.transitionDuration = `${seconds}s`;
  standing.e.style.left = `${x}px`;
  standing.x = x;
  standing.look = look;
  // If it looks different by then, the next drawing after that sees it.
  standing.arrives = setTimeout(() => last && settle(name, chatNow(name) ?? chat, look), seconds * 1000);
}

/** The chat as the last drawing had it. */
function chatNow(name: string): Chat | undefined {
  const { waiting, ready, working } = turnsOf(last!.pane);
  return [...waiting, ...ready, ...working].find((c) => c.name === name);
}

/** The theme has changed: everything is drawn in its colours. */
export const redrawField = () => last && drawField(last.pane, last.show);

/** The dog takes the person to whoever waits longest, and to the Inbox when work is only ready. */
function dogButton(figure: HTMLElement, waiting: Chat[], ready: number, show: (page: PageName) => void): HTMLElement {
  const [first] = waiting;
  const text = first ? `${plural(waiting.length, "chat")} ${waiting.length === 1 ? "needs" : "need"} you. Collie takes you to “${first.title}”${waiting.length > 1 ? ", which has waited longest" : ""}.` : ready ? `Nobody needs you. ${plural(ready, "chat")} ${ready === 1 ? "is" : "are"} ready to review.` : "Nobody needs you.";
  const go = () => (first ? send({ do: "open", root: first.root, name: first.name }) : ready ? show("Inbox") : undefined);
  const e = el("button", { class: "collie", "data-id": "field:dog", title: text, "aria-label": text, click: go }, figure);
  return e;
}

// The page gets wider and narrower with the side bar.
new ResizeObserver(redrawField).observe(field);
