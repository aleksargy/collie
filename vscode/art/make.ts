// Makes Collie's logo in all its forms from the drawing of the dog in src/sprites.ts: npm run art. The files go to media/,
// and are part of the repository, so that building Collie doesn't need this.

import * as fs from "node:fs";
import * as path from "node:path";
import { COAT } from "../src/coat.ts";
import { logoFrame, smallLogoFrame, type Frame } from "../src/sprites.ts";
import { icns, png, type Rgba } from "./png.ts";

/** `npm run art` starts in the folder of the extension. */
const media = path.join(process.cwd(), "media");
if (!fs.existsSync(path.join(media, "pane.css"))) throw new Error("Run this in the folder vscode/: npm run art");

/** The dog's own colours. Hats and signs take theirs from the theme, and the dog has neither. */
const COLOURS = COAT;
/** The tile behind it, where it has one: as dark as the pane it sits in. */
const TILE = "#192227";
const rgba = (hex: string, alpha = 255): Rgba => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16), alpha];

/** The dog on a tile with round corners, `size` pixels wide. Each pixel of the drawing is a whole number of pixels here. */
function tile(size: number): Buffer {
  const isSmall = size < 64;
  const frame = isSmall ? smallLogoFrame() : logoFrame();
  const scale = isSmall ? size / 16 : Math.floor((size * 12) / 256);
  // The dog's body in the middle. Its tail is on top of that.
  const left = Math.floor((size - 13 * scale) / 2);
  const top = Math.floor((size - frame.length * scale) / 2);
  const radius = size * 0.22;
  const pixels = Array.from({ length: size }, (_, y) => Array.from({ length: size }, (_, x) => rgba(TILE, Math.round(255 * inCorner(x, y, size, radius)))));
  frame.forEach((row, j) => row.forEach((letter, i) => {
    if (letter === ".") return;
    for (let a = 0; a < scale; a++) for (let b = 0; b < scale; b++) pixels[top + j * scale + a]![left + i * scale + b] = rgba(COLOURS[letter]!);
  })); // prettier-ignore
  return png(pixels);
}

/** How much of this pixel is inside a square with round corners: 1, 0, or something between at the edge of a corner. */
function inCorner(x: number, y: number, size: number, radius: number): number {
  const near = (v: number) => (v < radius ? radius - v : v > size - radius ? v - (size - radius) : 0);
  let inside = 0;
  for (let a = 0; a < 4; a++) for (let b = 0; b < 4; b++) inside += Math.hypot(near(x + (a + 0.5) / 4), near(y + (b + 0.5) / 4)) <= radius ? 1 : 0;
  return inside / 16;
}

/** Rows of the same colour as one rectangle each. */
function rects(frame: Frame, left: number, top: number, fill: (letter: string, x: number, y: number) => string | undefined): string {
  const out: string[] = [];
  frame.forEach((row, y) => {
    for (let x = 0; x < row.length; ) {
      const colour = fill(row[x]!, x, y);
      let end = x + 1;
      while (end < row.length && fill(row[end]!, end, y) === colour) end++;
      if (colour) out.push(`<rect x="${left + x}" y="${top + y}" width="${end - x}" height="1"${colour === "currentColor" ? "" : ` fill="${colour}"`}/>`);
      x = end;
    }
  });
  return out.join("");
}

/** For tabs and small places: 16 by 16, with nothing behind it. */
function logoSvg(): string {
  const frame = smallLogoFrame();
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" shape-rendering="crispEdges">${rects(frame, 1, 0, (l) => (l === "." ? undefined : COLOURS[l]))}</svg>\n`;
}

/**
 * For VS Code's bar on the far left, which wants one colour: the dark of its coat is filled, and the white of it is only
 * its edge. https://code.visualstudio.com/api/references/contribution-points#Icon-specifications
 */
function barSvg(): string {
  const frame = logoFrame();
  const isEdge = (x: number, y: number) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => (frame[y + b!]?.[x + a!] ?? ".") === "."); // prettier-ignore
  const fill = (l: string, x: number, y: number) => ("DdK".includes(l) || (l === "C" && isEdge(x, y)) ? "currentColor" : undefined);
  return `<svg width="24" height="24" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" shape-rendering="crispEdges" fill="currentColor">${rects(frame, 5, 3, fill)}</svg>\n`;
}

fs.writeFileSync(path.join(media, "icon.png"), tile(256));
fs.writeFileSync(path.join(media, "logo.svg"), logoSvg());
fs.writeFileSync(path.join(media, "collie.svg"), barSvg());
// The Mac's notifications show this one. https://en.wikipedia.org/wiki/Apple_Icon_Image_format
fs.writeFileSync(path.join(media, "collie.icns"), icns({ ic11: tile(32), ic12: tile(64), ic07: tile(128), ic13: tile(256), ic08: tile(256), ic14: tile(512), ic09: tile(512) }));
