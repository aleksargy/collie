import assert from "node:assert/strict";
import { test } from "node:test";
import { stepsToHalf, stepsToThird, zoomOf } from "../src/sizes.ts";

test("tells the zoom from how sharp the screen is", () => {
  const isRight = (screen: number, zoom: number) => assert.ok(Math.abs(zoomOf(screen * zoom) - zoom) < 0.001, `${zoom} on a screen of ${screen}: ${zoomOf(screen * zoom)}`);
  for (const level of [-3, -2, -1, 0, 1, 2, 3, 4]) for (const screen of [1, 2]) isRight(screen, 1.2 ** level);
  for (const screen of [1.25, 1.5]) isRight(screen, 1);
});

test("the files get half of the room, in steps of 60 pixels", () => {
  const files = (window: number, left: number) => 216 + 60 * stepsToHalf({ window, left });
  assert.equal(files(1440, 296), 576);
  assert.equal(files(1200, 296), 456);
  assert.equal(files(700, 296), 216);
});

test("Collie gets a third of the window, whichever way that is", () => {
  const collie = (window: number, left: number) => left + 60 * stepsToThird({ window, left });
  assert.equal(collie(1440, 296), 476);
  assert.equal(collie(1440, 476), 476);
  assert.equal(collie(1200, 600), 420);
});
