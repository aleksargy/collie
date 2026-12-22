import assert from "node:assert/strict";
import * as fs from "node:fs";
import { test } from "node:test";
import { nextTheme, readTheme, THEMES, type Theme } from "../src/themes.ts";

const read = (file: string) => fs.readFileSync(file, "utf8");
const names = Object.keys(THEMES) as Theme[];

/** The colours a theme sets, for a dark or a light VS Code. */
function coloursOf(theme: Theme, light: boolean): Record<string, string> {
  const start = `body${light ? ".vscode-light" : ""}[data-theme="${theme}"] {`;
  const block = read("media/themes.css").split("\n" + start)[1]?.split("}")[0] ?? "";
  return Object.fromEntries([...block.matchAll(/--([\w-]+): (#[0-9a-f]{6});/g)].map((m) => [m[1]!, m[2]!]));
}

/** https://www.w3.org/TR/WCAG22/#dfn-contrast-ratio */
function contrast(a: string, b: string): number {
  const light = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  };
  const [dim, bright] = [light(a), light(b)].sort((x, y) => x - y);
  return (bright! + 0.05) / (dim! + 0.05);
}

test("the t key goes through all themes and starts again", () => {
  const seen: Theme[] = ["collie"];
  while (seen.length < names.length) seen.push(nextTheme(seen.at(-1)!));
  assert.deepEqual(seen, names);
  assert.equal(nextTheme(seen.at(-1)!), "collie");
});

test("a theme that doesn't exist is the first one", () => {
  assert.equal(readTheme("nord"), "nord");
  for (const wrong of ["pink", undefined, "toString"]) assert.equal(readTheme(wrong), "collie");
});

test("the setting offers the same themes under the same names", () => {
  const setting = JSON.parse(read("package.json")).contributes.configuration.properties["collie.theme"];
  assert.deepEqual(setting.enum, names);
  assert.deepEqual(setting.enumItemLabels, Object.values(THEMES));
});

test("all text can be read in every theme, dark and light", () => {
  const on: Record<string, string[]> = {
    base: ["text", "quiet", "accent", "yellow", "green", "red"],
    surface: ["text", "quiet"],
    bar: ["text", "yellow", "green", "key"],
    accent: ["on-accent"],
  };
  for (const theme of names.filter((n) => n !== "vscode")) {
    for (const light of [false, true]) {
      const colours = coloursOf(theme, light);
      for (const [back, texts] of Object.entries(on)) {
        for (const text of texts) {
          assert.ok(colours[text] && colours[back], `${theme}: ${text} or ${back} is missing`);
          assert.ok(contrast(colours[text], colours[back]) >= 4.5, `${theme}, ${light ? "light" : "dark"}: ${text} on ${back}`);
        }
      }
    }
  }
});
