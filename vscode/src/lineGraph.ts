// Draws who handed what to whom, like the lines of a git history. This only says where everything goes, and the page draws it.

export type Look = "working" | "needs" | "done" | "failed" | "quiet" | "past";
/** Which of the page's colours a line has. */
export type Colour = 0 | 1 | 2 | 3;

export interface GraphRow {
  height: number;
  /** Which line it is on, from the left. */
  lane: number;
  look: Look;
  colour: Colour;
}

export interface Dot extends Omit<GraphRow, "height" | "lane"> {
  x: number;
  y: number;
}

export interface Path {
  colour: Colour;
  d: string;
  /** For a line that has no beginning in sight: from where to where it fades. */
  fades?: [from: number, to: number];
}

export interface Graph {
  width: number;
  height: number;
  dots: Dot[];
  paths: Path[];
  /** Between two chats that change the same file. */
  bridges: { x1: number; x2: number; y: number }[];
}

/** What a chat shows, the newest thing first. */
export interface GraphChat {
  look: Look;
  /** What was done before, the newest first. A fresh chat did those that are `aside`. */
  past: { isAside: boolean }[];
  /** Whether a fresh chat is at it right now. */
  isAside: boolean;
  /** Whether a bar is under it that says when it worked. */
  hasBar?: boolean;
}

export const HEAD = 42;
export const BAR = 9;
export const PAST = 24;
export const BRIDGE = 26;
const LEFT = 13;
/** How far the lines are apart, and how wide they can all be together. */
const GAP = 15;
const WIDEST = 62;

/** `overlaps` are pairs of places in the list of chats. */
export function graphOf(chats: GraphChat[], overlaps: [number, number][] = []): Graph {
  const colourOf = (lane: number) => (lane % 4) as Colour;
  // A chat with a review has a second line to its right.
  let next = 0;
  const lanes = chats.map((chat) => {
    const lane = next;
    next += chat.isAside || chat.past.some((p) => p.isAside) ? 2 : 1;
    return lane;
  });
  const gap = next > 1 ? Math.min(GAP, WIDEST / (next - 1)) : GAP;
  const x = (lane: number) => LEFT + lane * gap;
  const dots: Dot[] = [];
  const paths: Path[] = [];
  const all = chats.reduce((n, { past, hasBar }) => n + HEAD + (hasBar ? BAR : 0) + past.length * PAST, 0) + overlaps.length * BRIDGE;
  let y = 0;
  chats.forEach((chat, i) => {
    const lane = lanes[i]!;
    const own = [{ isAside: chat.isAside, look: chat.look, at: y + 13 }];
    y += HEAD + (chat.hasBar ? BAR : 0);
    for (const { isAside } of chat.past) {
      own.push({ isAside, look: "past", at: y + PAST / 2 });
      y += PAST;
    }
    const place = (o: { isAside: boolean }) => (o.isAside ? lane + 1 : lane);
    if (!chat.past.length) paths.push({ colour: colourOf(place(own[0]!)), d: `M${x(place(own[0]!))} ${own[0]!.at}V${all}`, fades: [own[0]!.at, all] });
    // From each to the one before it. The line of the chat itself goes on beside the review.
    own.slice(0, -1).forEach((o, n) => {
      const before = own[n + 1]!;
      const [x1, x2] = [x(place(o)), x(place(before))];
      const middle = (o.at + before.at) / 2;
      const isStraight = x1 === x2;
      paths.push({ colour: colourOf(o.isAside || before.isAside ? lane + 1 : lane), d: isStraight ? `M${x1} ${o.at}V${before.at}` : `M${x1} ${o.at}C${x1} ${middle} ${x2} ${middle} ${x2} ${before.at}` });
    });
    const straight = own.filter((o) => !o.isAside);
    if (own.some((o) => o.isAside) && straight.length > 1) paths.unshift({ colour: colourOf(lane), d: `M${x(lane)} ${straight[0]!.at}V${straight.at(-1)!.at}` });
    for (const o of own) dots.push({ x: x(place(o)), y: o.at, look: o.look, colour: colourOf(place(o)) });
  });
  const bridges = overlaps.map(([a, b]) => {
    y += BRIDGE;
    return { x1: x(lanes[a]!), x2: x(lanes[b]!), y: y - BRIDGE / 2 };
  });
  return { width: Math.round(x(Math.max(0, next - 1)) + LEFT), height: y, dots, paths, bridges };
}
