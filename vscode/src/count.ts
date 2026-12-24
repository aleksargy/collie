// How many lines a change added and removed, and how to write big numbers short.

export interface Count {
  added: number;
  removed: number;
}

/** More lines than this aren't worth comparing one by one: it would take too long, and a few more or less make no difference. */
const MOST = 3000;

export function countLines(before: string, after: string): Count {
  const [a, b] = [linesOf(before), linesOf(after)];
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  const [left, right] = [a.slice(start, a.length - end), b.slice(start, b.length - end)];
  const same = left.length > MOST || right.length > MOST ? sharedLines(left, right) : longestCommon(left, right);
  return { added: right.length - same, removed: left.length - same };
}

function linesOf(text: string): string[] {
  const lines = text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").split("\n");
  if (lines.at(-1) === "") lines.pop();
  return lines;
}

/** How many lines both have in the same order. */
function longestCommon(a: string[], b: string[]): number {
  let row = new Uint32Array(b.length + 1);
  for (const line of a) {
    const next = new Uint32Array(b.length + 1);
    for (let i = 0; i < b.length; i++) next[i + 1] = line === b[i] ? row[i]! + 1 : Math.max(row[i + 1]!, next[i]!);
    row = next;
  }
  return row[b.length]!;
}

/** How many lines both have, in any order. */
function sharedLines(a: string[], b: string[]): number {
  const left = new Map<string, number>();
  for (const line of a) left.set(line, (left.get(line) ?? 0) + 1);
  let same = 0;
  for (const line of b) {
    const n = left.get(line) ?? 0;
    if (n) same++;
    left.set(line, n - 1);
  }
  return same;
}

/** 412k, 1.4M. Undefined and 0 say nothing. */
export function short(n: number | undefined): string {
  if (!n) return "";
  if (n < 1000) return String(n);
  if (n < 999_500) return `${Math.round(n / 1000)}k`;
  const [unit, sign] = n < 999_500_000 ? [1e6, "M"] : [1e9, "B"];
  const value = n / unit;
  return `${value < 99.95 ? value.toFixed(1) : Math.round(value)}${sign}`;
}
