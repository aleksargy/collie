// Collie's own pixel drawings: the chats as sheep, their helpers as lambs, and Collie as the dog. Each one is a few rows of
// letters. A letter is a colour (page/figures.ts says which), and a dot is nothing. Nothing here knows of a page, so that the
// same drawings make the pane's figures and the files in media/ (art/make.ts).

/** The cell that a figure is drawn in. Its feet stand on the row GROUND. */
export const CELL = { width: 24, height: 22 };
const GROUND = 19;

export type Piece = string[];
export type Frame = string[][];

/** How a chat is doing. */
export type Pose = "stand" | "walk" | "graze" | "ask" | "wait" | "cast" | "pen" | "sleep";
/** The kind of work, as in course.ts. */
export type Hat = "spec" | "build" | "review" | "pr";

export interface Look {
  pose: Pose;
  hat?: Hat | undefined;
  /** The project's paint: 0 to 3 is the colour, and from 4 on the same colours are on the shoulder. */
  mark?: number | undefined;
}

const piece = (text: string): Piece => text.trim().split("\n").map((row) => row.trim());
const blank = (width: number, height: number): Frame => Array.from({ length: height }, () => Array.from({ length: width }, () => "."));

/** Draws `p` with its top left corner at x and y. `swap` gives letters another colour. */
function blit(frame: Frame, p: Piece, x: number, y: number, swap: Record<string, string> = {}): void {
  p.forEach((row, j) => {
    [...row].forEach((letter, i) => {
      const line = frame[y + j];
      if (letter !== "." && line && x + i >= 0 && x + i < line.length) line[x + i] = swap[letter] ?? letter;
    });
  });
}

const withPiece = (frame: Frame, p: Piece, x: number, y: number): Frame => {
  const copy = frame.map((row) => [...row]);
  blit(copy, p, x, y);
  return copy;
};

// The sheep

const BODY = piece(`
  ...WW.WWW...
  .WWWWWWWWWW.
  WWWWWWWWWWWW
  WWWWWWWWWWWW
  WWWWWWWWWWWW
  WWWWWWWWWWWW
  wWWWWWWWWWWw
  swWWWWWWWWws
  .sswwwwwwss.
  ...ssssss...`);
const HEAD_UP = piece(`
  ..WWW..
  .fWWWW.
  ffFFFFF
  .FFFeFF
  .FFFFFF
  ..FFFFn`);
const HEAD_DOWN = piece(`
  .fWW...
  ffFFFF.
  .FFFeFF
  .FFFFFF
  ..FFFFn`);
const HEAD_ASLEEP = piece(`
  .fWW...
  ffFFFF.
  .FFFFFF
  .FFnnFF
  ..FFFFn`);
const HEAD_FRONT = piece(`
  ..WWW..
  .WWWWW.
  fFFFFFf
  .eFFFe.
  .FFFFF.
  ..FFF..`);
const LEGS = {
  still: piece(`
    .LL....LL.
    .LL....LL.`),
  near: piece(`
    ..LL..LL..
    ..LL..LL..`),
  far: piece(`
    LL......LL
    LL......LL`),
};
const TAIL = piece(`
  W
  w`);
const PAINT = piece(`
  .PP
  PPP
  PP.`);
const FENCE = piece(`
  h.....h.....h.....h.....
  hhhhhhhhhhhhhhhhhhhhhhhh
  h.....h.....h.....h.....
  hhhhhhhhhhhhhhhhhhhhhhhh
  h.....h.....h.....h.....`);
const GRASS = piece(`
  g.g
  .g.`);
const FLAG = piece(`
  aAAA
  aAA.
  a...
  a...`);
const HATS: Record<Exclude<Hat, "pr">, Piece> = {
  build: piece(`
    ..YYY..
    .YYYYY.
    yyyyyyy`),
  review: piece(`
    .BBBB..
    BBBBBB.
    bbbbbbb`),
  spec: piece(`
    ...m...
    .MMMMM.
    MMMMMM.`),
};

// What stands beside a figure

const ASKS = piece(`
  .YYYYY.
  YYXXXYY
  YYYYXYY
  YYYXYYY
  YYYYYYY
  YYYXYYY
  .YYYYY.
  ..Y....`);
const STUCK = piece(`
  .RRRRR.
  RRRXRRR
  RRRXRRR
  RRRXRRR
  RRRRRRR
  RRRXRRR
  .RRRRR.
  ..R....`);
const TICK = piece(`
  .....GG
  ....GG.
  GG.GG..
  .GGG...
  ..G....`);
const DOTS = piece(`
  .zzzzz.
  zzzzzzz
  zXzXzXz
  zzzzzzz
  .zzzzz.
  ..z....`);
const SNORE = piece(`
  ....zzz
  .....z.
  zz..zzz
  .z.....
  zz.....`);

interface Sheep {
  head?: "up" | "down" | "front";
  legs?: keyof typeof LEGS;
  /** The head is that much lower. */
  nod?: number;
  hat?: Hat | undefined;
  mark?: number | undefined;
  lies?: boolean;
  isPenned?: boolean;
  eats?: boolean;
}

const swapOf = (mark: number) => ({ P: String(mark % 4) });

function sheep({ head = "up", legs = "still", nod = 0, hat, mark, lies = false, isPenned = false, eats = false }: Sheep): Frame {
  const frame = blank(CELL.width, CELL.height);
  const x = 3;
  const y = GROUND - 11 + (lies ? 2 : 0);
  if (!lies) blit(frame, LEGS[legs], x + 1, y + 10);
  blit(frame, TAIL, x - 1, y + 3);
  if (hat === "pr") blit(frame, FLAG, x + 3, y - 4);
  blit(frame, BODY, x, y);
  // On the rump, or on the shoulder for the projects that come after the first four.
  if (mark !== undefined) blit(frame, PAINT, x + (mark % 8 < 4 ? 2 : 6), y + 3, swapOf(mark));
  let at: [number, number];
  if (head === "up") {
    blit(frame, HEAD_UP, x + 9, y - 3 + nod);
    at = [x + 9, y - 5 + nod];
  } else if (head === "down") {
    const top = y + 6 + nod - (lies ? 2 : 0);
    blit(frame, lies ? HEAD_ASLEEP : HEAD_DOWN, x + 10, top);
    at = [x + 9, top - 2];
    if (eats) blit(frame, GRASS, x + 15, GROUND - 1);
  } else {
    blit(frame, HEAD_FRONT, x + 8, y - 3 + nod);
    at = [x + 8, y - 5 + nod];
  }
  if (hat && hat !== "pr") blit(frame, HATS[hat], ...at);
  if (isPenned) blit(frame, FENCE, 0, GROUND - 4);
  return frame;
}

/** Stuck on its back, with its legs in the air. */
function cast(mark: number | undefined, kicks: boolean): Frame {
  const standing = sheep({ legs: kicks ? "near" : "still", mark }).filter((row) => row.some((letter) => letter !== "."));
  const frame = blank(CELL.width, CELL.height);
  const top = GROUND - standing.length + 1;
  standing.toReversed().forEach((row, j) => (frame[top + j] = row));
  return frame;
}

/** One frame, or two that take turns. */
export function sheepFrames({ pose, hat, mark }: Look): Frame[] {
  const s = (more: Sheep = {}) => sheep({ hat, mark, ...more });
  switch (pose) {
    case "stand":
      return [s()];
    case "walk":
      return [s({ legs: "near" }), s({ legs: "far" })];
    case "graze":
      return [s({ head: "down", eats: true }), s({ head: "down", eats: true, nod: 1 })];
    case "ask": {
      // The hat is where the sign would be.
      const isBeside = hat !== undefined && hat !== "pr";
      const [x, y] = isBeside ? [3, 0] : [16, 1];
      return [withPiece(s({ head: "front" }), ASKS, x, y), withPiece(s({ head: "front", nod: -1 }), ASKS, x, isBeside ? y : y - 1)];
    }
    case "wait": {
      // The flag of a pull request is where the sign would be.
      const [x, y] = hat === "pr" ? [16, 1] : [3, 2];
      return [withPiece(s(), DOTS, x, y), withPiece(s(), DOTS, x, y - 1)];
    }
    case "cast":
      return [withPiece(cast(mark, false), STUCK, 16, 1), withPiece(cast(mark, true), STUCK, 16, 0)];
    case "pen":
      return [withPiece(s({ isPenned: true }), TICK, ...((hat === "pr" ? [14, 0] : [4, 1]) as [number, number]))];
    case "sleep":
      return [withPiece(sheep({ head: "down", lies: true, mark }), SNORE, 15, 4), withPiece(sheep({ head: "down", lies: true, mark }), SNORE, 16, 3)];
  }
}

/** A stretch of the pen with nobody in it. */
export const fenceFrame = (): Frame => {
  const frame = blank(CELL.width, CELL.height);
  blit(frame, FENCE, 0, GROUND - 4);
  return frame;
};

/** The post that the dog sits at, with its pennant. */
export const POST = { width: 6, frame: (): Frame => {
  const frame = blank(6, CELL.height);
  for (let y = GROUND - 15; y <= GROUND; y++) blit(frame, ["Hh"], 0, y);
  blit(frame, piece(`
    YYYY
    YYY.
    YY..`), 2, GROUND - 15);
  return frame;
} }; // prettier-ignore

/** A tuft of grass, for the meadow. */
export const TUFTS: Piece[] = [piece(`
  q.q
  .q.`), piece(`
  .q
  qq`), piece(`
  q
  q`)]; // prettier-ignore

export function tuftFrame(which: number): Frame {
  const tuft = TUFTS[which % TUFTS.length]!;
  const frame = blank(3, CELL.height);
  blit(frame, tuft, 0, GROUND - tuft.length + 1);
  return frame;
}

// The lamb: a helper

export const LAMB = { width: 12 };
const LAMB_BODY = piece(`
  .WWWW.
  WWWWWW
  WWWWWW
  wWWWWw
  .swws.`);
const LAMB_HEAD = piece(`
  .WW.
  fFFF
  .FeF
  .FFn`);
const LAMB_LEGS = [piece(`
  L...L
  L...L`), piece(`
  .L.L.
  .L.L.`)] as const; // prettier-ignore
const CAP = piece(`
  .PP.
  PPPP`);

function lamb(hops: boolean, mark: number | undefined): Frame {
  const frame = blank(LAMB.width, CELL.height);
  const y = GROUND - 6 - (hops ? 1 : 0);
  blit(frame, LAMB_LEGS[hops ? 1 : 0], 1, y + 5);
  blit(frame, LAMB_BODY, 1, y);
  blit(frame, LAMB_HEAD, 5, y - 2);
  // There is no room for paint on it, so its cap has the project's colour.
  if (mark !== undefined) blit(frame, CAP, 5, y - 3, swapOf(mark));
  return frame;
}

export const lambFrames = (mark?: number): Frame[] => [lamb(false, mark), lamb(true, mark)];

// The dog: Collie

const DOG_SITS = piece(`
  .dd.......dd.
  dDDD.....DDDd
  .DDDD...DDDD.
  .DDDDDCDDDDD.
  DDDDDDCDDDDDD
  DDDeDCCCDeDDD
  DDDDDCCCDDDDD
  .DDDCCCCCDDD.
  .DDCCCCCCCDD.
  ..DCCKKKCCD..
  ..CCCCKCCCC..
  ...CCCTTCC...
  ..DCCCTTCCD..
  .DDDCCCCCDDD.
  DDDDCCCCCDDDD
  DDDDDCCCDDDDD
  DDDDDCCCDDDDD
  DCCCDD.DDCCCD`);
const DOG_LIES = piece(`
  ....dd.......dd....
  ...dDDD.....DDDd...
  ....DDDD...DDDD....
  ....DDDDDCDDDDD....
  ...DDDDDDCDDDDDD...
  ...DDDeDCCCDeDDD...
  ..dDDDDDCCCDDDDDd..
  .ddDDDDCCCCCDDDDdd.
  dddDDDCCCCCCCDDDddd
  CCCdDDCCKKKCCDDdCCC
  CCC..DCCCKCCCD..CCC`);
const DOG_BLINKS = "...DDDdDCCCDdDDD...";
const TAIL_DOWN = piece(`
  .dC
  dd.
  d..`);
const TAIL_UP = piece(`
  ..C
  .dd
  dd.`);

function dog(sits: boolean, second: boolean): Frame {
  const frame = blank(CELL.width, CELL.height);
  if (sits) {
    blit(frame, second ? TAIL_UP : TAIL_DOWN, 17, GROUND - (second ? 3 : 2));
    blit(frame, DOG_SITS, 5, GROUND - DOG_SITS.length + 1);
  } else {
    blit(frame, DOG_LIES.map((row, j) => (second && j === 5 ? DOG_BLINKS : row)), 2, GROUND - DOG_LIES.length + 1);
  }
  return frame;
}

/** It sits up and wags its tail when somebody needs the person, and lies down when nobody does. */
export const dogFrames = (sits: boolean): Frame[] => [dog(sits, false), dog(sits, true)];

// The logo: the same dog, sitting

/** 15 by 18, for the big sizes. */
export function logoFrame(): Frame {
  const frame = blank(15, DOG_SITS.length);
  blit(frame, TAIL_DOWN, 12, DOG_SITS.length - 3);
  blit(frame, DOG_SITS, 0, 0);
  return frame;
}

/** 16 by 16, for where a logo is 16 pixels: the same dog with two rows less, so that each of its pixels is one of the screen's. */
export function smallLogoFrame(): Frame {
  const rows = DOG_SITS.filter((_, j) => j !== 6 && j !== 16);
  const frame = blank(16, 16);
  blit(frame, TAIL_DOWN, 12, rows.length - 3);
  blit(frame, rows, 0, 0);
  return frame;
}
