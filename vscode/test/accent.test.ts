import assert from "node:assert/strict";
import { test } from "node:test";
import { accentOf } from "../src/accent.ts";

const theme = (colours: Record<string, string>) => accentOf((name) => ({ "sideBar-background": "#192227", "terminal-ansiCyan": "#89ddff", ...colours })[name] ?? "");

test("takes the theme's own colour", () => {
  assert.deepEqual(theme({ "activityBarBadge-background": "#80cbc4" }), { accent: "#80cbc4", onAccent: "#000000" });
  assert.deepEqual(theme({ "activityBarBadge-background": "rgb(0, 90, 170)", "sideBar-background": "#ffffff" }), { accent: "rgb(0, 90, 170)", onAccent: "#ffffff" });
});

test("skips one that can hardly be seen, or lets something through", () => {
  assert.equal(theme({ "activityBarBadge-background": "#263238", "button-background": "#80cbc42a", "textLink-foreground": "#c792ea" }).accent, "#c792ea");
});

test("red is for what has failed", () => {
  for (const red of ["#fe4450", "#ff7a5c", "#ff0033"]) assert.equal(theme({ "activityBarBadge-background": red }).accent, "#89ddff");
  assert.equal(theme({ "activityBarBadge-background": "#ffb454" }).accent, "#ffb454", "orange isn't");
  assert.equal(theme({ "activityBarBadge-background": "#fe4450", "terminal-ansiCyan": "" }).accent, "#fe4450");
  assert.deepEqual(accentOf(() => ""), {});
});
