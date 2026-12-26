// How wide the parts of the window are. VS Code tells extensions nothing about it, but Collie's pane is a page, and can measure.

/** VS Code changes the size of its panes only by this many pixels at a time. */
const STEP = 60;
/** How wide the files are right after they come back, before Collie gives them more. */
const NARROW = 216;

/** In pixels: the whole window, and its left side. */
export interface Widths {
  window: number;
  left: number;
}

/** How many times to make the files wider, so that they have half of what is right of the left side. */
export function stepsToHalf({ window, left }: Widths): number {
  return Math.max(0, Math.round(((window - left) / 2 - NARROW) / STEP));
}

/** How many times to make the left side wider, so that it has a third of the window. Less than 0 to make it narrower. */
export function stepsToThird({ window, left }: Widths): number {
  return Math.round((window / 3 - left) / STEP);
}

/**
 * How much larger than usual someone has made VS Code, with Cmd+Plus. `ratio` is what the page knows about it, but that
 * also has how sharp the screen is: 2 on most Macs. A step of the zoom is 1.2, so take the screen that leaves whole steps,
 * and few of them.
 */
export function zoomOf(ratio: number): number {
  const isUnlikely = (screen: number) => {
    const level = Math.log(ratio / screen) / Math.log(1.2);
    return Math.abs(level - Math.round(level)) + Math.abs(level) / 100;
  };
  const [screen] = [1, 1.25, 1.5, 2].sort((a, b) => isUnlikely(a) - isUnlikely(b));
  return ratio / screen!;
}
