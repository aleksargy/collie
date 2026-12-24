// Which of the theme's colours Collie takes for what is on show, at work or worth a click.

type Rgb = [red: number, green: number, blue: number];

/** Themes put their own colour in the number on an icon, more often than anywhere else. */
const BEST = ["activityBarBadge-background", "button-background", "textLink-foreground", "focusBorder"];
/** For a theme whose colour is red: in Collie, red is for what has failed. */
const INSTEAD = ["terminal-ansiCyan", "terminal-ansiBlue"];
/** Less than this against the background, and a thin line can hardly be seen. */
const ENOUGH = 2.5;

/** `colourOf` knows VS Code's name for a colour. Undefined where the theme has none that will do. */
export function accentOf(colourOf: (name: string) => string): { accent?: string; onAccent?: string } {
  const base = read(colourOf("sideBar-background")) ?? read(colourOf("editor-background"));
  if (!base) return {};
  const isSeen = (rgb: Rgb) => contrast(rgb, base) >= ENOUGH;
  const own = BEST.map(colourOf).find((c) => read(c) && isSeen(read(c)!));
  const isOwn = own !== undefined && !isRed(read(own)!);
  const accent = isOwn ? own : (INSTEAD.map(colourOf).find((c) => read(c) && isSeen(read(c)!)) ?? own);
  if (accent === undefined) return {};
  const rgb = read(accent)!;
  return { accent, onAccent: contrast(rgb, [255, 255, 255]) > contrast(rgb, [0, 0, 0]) ? "#ffffff" : "#000000" };
}

/** #rrggbb or rgb(…). Undefined for one that lets something through: that can't be told from here. */
export function read(colour: string): Rgb | undefined {
  const hex = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})(ff)?$/i.exec(colour);
  if (hex) return [hex[1], hex[2], hex[3]].map((h) => parseInt(h!, 16)) as Rgb;
  const rgb = /^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/.exec(colour);
  return rgb ? ([rgb[1], rgb[2], rgb[3]].map(Number) as Rgb) : undefined;
}

function isRed([r, g, b]: Rgb): boolean {
  const [most, least] = [Math.max(r, g, b), Math.min(r, g, b)];
  if (most !== r || most === least) return false;
  const light = (most + least) / 510;
  const strength = (most - least) / 255 / (1 - Math.abs(2 * light - 1));
  // From pink to orange, in parts of the circle of colours.
  const hue = (((g - b) / (most - least) / 6) + 1) % 1;
  return strength > 0.4 && (hue < 0.09 || hue > 0.93);
}

/** As https://www.w3.org/TR/WCAG21/#dfn-contrast-ratio has it: from 1 to 21. */
export function contrast(a: Rgb, b: Rgb): number {
  const [dark, light] = [a, b].map(luminance).sort((x, y) => x - y) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

function luminance(rgb: Rgb): number {
  const [r, g, b] = rgb.map((c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4)) as Rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
