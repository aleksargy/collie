// The kinds of tokens, and the stretches of time in which Collie counts them.

/** New input, answers, what went into the cache and what came out of it. */
export type Kinds = [input: number, output: number, written: number, read: number];

export const sumOf = (kinds: Kinds) => kinds[0] + kinds[1] + kinds[2] + kinds[3];

export const SPAN_MS = 10 * 60_000;
export const HOUR_MS = 60 * 60_000;
export const DAY_MS = 24 * HOUR_MS;
