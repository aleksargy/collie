// Draws Collie's figures (src/sprites.ts) in its pane: the chats as sheep, their helpers as lambs, and Collie as the dog.
// Their colours are in src/coat.ts.

import { COAT, PALE, THEMED } from "../coat.ts";
import { lookFor, sayLook, type Seen } from "../flock.ts";
import { CELL, dogFrames, fenceFrame, lambFrames, POST, sheepFrames, smallLogoFrame, tuftFrame, type Frame, type Look } from "../sprites.ts";
import { el } from "./dom.ts";

type Rgba = [number, number, number, number];

/** Around what is as light as the page it is on. */
const EDGE = "--faint";

/** How long one of a figure's two frames stays, as in pane.css. */
const STEP_MS = 550;

interface Sheet {
  canvas: HTMLCanvasElement;
  frames: number;
  width: number;
}

let paints: Map<string, Rgba> | undefined;
const sheets = new Map<string, Sheet>();
let coat = 0;

/** The theme has changed, and with it the colours of hats and signs. */
export function repaint(): void {
  paints = undefined;
  sheets.clear();
  coat++;
}

/** Another number after each change of the theme, for whoever keeps figures. */
export const coatNow = () => coat;

/** Whatever way the theme writes a colour, a canvas knows what it is. */
function paintsNow(): Map<string, Rgba> {
  const probe = document.body.appendChild(el("i", { hidden: "" }));
  const context = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true })!;
  const read = (colour: string): Rgba => {
    context.clearRect(0, 0, 1, 1);
    context.fillStyle = colour;
    context.fillRect(0, 0, 1, 1);
    return [...context.getImageData(0, 0, 1, 1).data] as Rgba;
  };
  const themed = (name: string, darker = 0): Rgba => {
    probe.style.color = `var(${name})`;
    const [r, g, b] = read(getComputedStyle(probe).color);
    return [r, g, b].map((v) => Math.round(v * (1 - darker))).concat(255) as Rgba;
  };
  const all = new Map<string, Rgba>(Object.entries(COAT).map(([letter, colour]) => [letter, read(colour)]));
  for (const [letter, [name, darker]] of Object.entries(THEMED)) all.set(letter, themed(name, darker));
  all.set("edge", themed(EDGE));
  probe.remove();
  return all;
}

function sheetOf(key: string, make: () => Frame[]): Sheet {
  const known = sheets.get(key);
  if (known) return known;
  paints ??= paintsNow();
  const frames = make();
  const [width, height] = [frames[0]![0]!.length, frames[0]!.length];
  const canvas = Object.assign(document.createElement("canvas"), { width: width * frames.length, height });
  const context = canvas.getContext("2d")!;
  const image = context.createImageData(canvas.width, height);
  const put = (x: number, y: number, colour: Rgba) => image.data.set(colour, (y * canvas.width + x) * 4);
  // On a light page, white wool would be gone without an edge.
  const isLight = document.body.classList.contains("vscode-light");
  frames.forEach((frame, n) => {
    const at = (x: number, y: number) => frame[y]?.[x] ?? ".";
    frame.forEach((row, y) => row.forEach((letter, x) => {
      if (letter !== ".") put(n * width + x, y, paints!.get(letter) ?? [255, 0, 255, 255]);
      else if (isLight && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => PALE.includes(at(x + a!, y + b!)))) put(n * width + x, y, paints!.get("edge")!);
    })); // prettier-ignore
  });
  context.putImageData(image, 0, 0);
  const sheet = { canvas, frames: frames.length, width };
  sheets.set(key, sheet);
  return sheet;
}

interface How {
  /** How many pixels of the screen one of the drawing's is. Always a whole number, or it gets blurred. */
  scale?: number;
  /** Whether its two frames take turns. */
  moves?: boolean;
  /** For whoever can't see it. Without one, it is only decoration for them. */
  label?: string;
  look?: string;
}

function figure(key: string, make: () => Frame[], { scale = 1, moves = false, label, look = "" }: How = {}): HTMLElement {
  const sheet = sheetOf(key, make);
  const canvas = Object.assign(document.createElement("canvas"), { width: sheet.canvas.width, height: sheet.canvas.height });
  canvas.getContext("2d")!.drawImage(sheet.canvas, 0, 0);
  const isMoving = moves && sheet.frames > 1;
  const e = el("span", { class: `fig ${look}${isMoving ? " moves" : ""}`, ...(label ? { role: "img", "aria-label": label } : { "aria-hidden": "true" }) }, canvas);
  e.style.setProperty("--u", String(scale));
  e.style.setProperty("--w", String(sheet.width));
  e.style.setProperty("--h", String(sheet.canvas.height));
  e.style.setProperty("--n", String(sheet.frames));
  // The page is drawn again and again, and a figure goes on where it was.
  if (isMoving) canvas.style.animationDelay = `-${Date.now() % (2 * STEP_MS)}ms`;
  return e;
}

/** Only one that eats or walks moves on the spot. Nothing bounces to be seen. */
export const sheepFigure = (look: Look, how: How = {}) =>
  figure(`sheep ${look.pose} ${look.hat} ${look.mark}`, () => sheepFrames(look), { moves: look.pose === "graze" || look.pose === "walk", ...how });

/** A chat as it is doing right now. */
export const chatFigure = (chat: Seen, scale = 1) => sheepFigure(lookFor(chat), { scale, label: sayLook(chat) });

export const lambFigure = (mark: number | undefined, how: How = {}) => figure(`lamb ${mark}`, () => lambFrames(mark), { moves: true, ...how });
export const dogFigure = (sits: boolean, how: How = {}) => figure(`dog ${sits}`, () => dogFrames(sits), { moves: true, look: sits ? "" : "dozes", ...how });
export const fenceFigure = (how: How = {}) => figure("fence", () => [fenceFrame()], how);
export const postFigure = (how: How = {}) => figure("post", () => [POST.frame()], how);
export const tuftFigure = (which: number, how: How = {}) => figure(`tuft ${which % 3}`, () => [tuftFrame(which)], how);
/** Collie's logo, as in media/logo.svg: the dog, sitting. */
export const logoFigure = () => figure("logo", () => [smallLogoFrame()], { look: "logo" });

export { CELL };
