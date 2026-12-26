// Points that somebody found and nobody settled: notes of a review that never went back, what Claude said it leaves for
// later, TODOs, and tests that it turned off. They stay until they are settled, or until the person says why not.

import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import { findMark, type Mark } from "./marks.ts";

export type PointKind = "note" | "left" | Mark["kind"];

export interface Point {
  kind: PointKind;
  root: string;
  /** The chat that it is from, and that chat's title. */
  session: string;
  title: string;
  text: string;
  /** On this computer. */
  file?: string;
  line?: number;
  /** For one that is in the code: the line, to see whether it is still there. */
  source?: string;
  at: number;
  /** The chat that works on it now, and since when. */
  given?: { session: string; at: number };
  settled?: { at: number; how: "done" | "left"; why?: string };
}

/** The same point is found again each time that someone looks, and another chat can find it too. */
export function idOf({ root, kind, file, source, text }: Point): string {
  return createHash("sha1").update([root, kind, file ?? "", source ?? text].join("\n")).digest("hex").slice(0, 16);
}

/** Text files by name, read again only when they have changed. */
export class Texts {
  private readonly known = new Map<string, { mark: string; text: string }>();

  /** Undefined when there is no such file. */
  of(file: string): string | undefined {
    const { mtimeMs, size } = fs.statSync(file, { throwIfNoEntry: false }) ?? {};
    if (mtimeMs === undefined) return undefined;
    const mark = `${mtimeMs} ${size}`;
    const was = this.known.get(file);
    if (was?.mark === mark) return was.text;
    const text = fs.readFileSync(file, "utf8");
    this.known.set(file, { mark, text });
    return text;
  }
}

/** A chat that hasn't settled a point by then won't: maybe the person never sent it. */
const PATIENCE_MS = 24 * 60 * 60_000;

/** Those that are still open. One in the code is open for as long as its line is there, so it also comes back with an old branch. */
export function openOf(points: [string, Point][], textOf: (file: string) => string | undefined, now: number): [string, Point][] {
  return points.flatMap(([id, point]): [string, Point][] => {
    if (point.settled || (point.given && now - point.given.at < PATIENCE_MS)) return [];
    if (point.source === undefined || !point.file) return [[id, point]];
    const line = findMark({ source: point.source, line: point.line ?? 1 }, textOf(point.file) ?? "");
    return line === undefined ? [] : [[id, { ...point, line }]];
  }).sort(([, a], [, b]) => b.at - a.at);
}

/** What a chat has settled when it is done with the points it was given. Whether one in the code is gone, the code says. */
export function afterWork(point: Point, now: number): Point {
  const { given: _, ...rest } = point;
  return point.source === undefined ? { ...rest, settled: { at: now, how: "done" } } : rest;
}

/** What it is, as a sentence. */
export function sayPoint({ kind, text }: Pick<Point, "kind" | "text">): string {
  if (kind === "test") return text ? `The test “${text}” is turned off` : "A test is turned off";
  if (kind === "todo") return text ? text[0]!.toUpperCase() + text.slice(1) : "A TODO without words";
  return text;
}

/** Which chat it is from. */
export function sourceOf({ kind, title }: Pick<Point, "kind" | "title">): string {
  return `${{ note: "from the review of", left: "Claude left it in", todo: "a TODO from", test: "turned off in" }[kind]} “${title}”`;
}

/** As the project knows it. Empty if it isn't about one place. */
export function placeOf({ file, line, root }: Point): string {
  return file ? `${path.relative(root, file)}${line ? `:${line}` : ""}` : "";
}

export function settleText(point: Point): string {
  const { kind, text, source } = point;
  const place = placeOf(point);
  const own = `${place ? `${place}: ` : ""}${text}`;
  const what = {
    note: `A review of the work had this note, and nobody has dealt with it:\n\n${own}\n\nSettle that.`,
    left: `This was left open, and nobody has dealt with it:\n\n${own}\n\nSettle that.`,
    todo: `There is still a TODO in ${place}:\n\n${source ?? text}\n\nDo it, and take the TODO out.`,
    test: `A test is turned off in ${place}:\n\n${source ?? text}\n\nTurn it on again, and fix what makes it fail. Don't change what it checks just to make it pass.`,
  }[kind];
  return `${what} If the point is wrong or no longer true, change nothing, and say why in one line.`;
}
