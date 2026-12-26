// What a change leaves behind in the code for later: a TODO, or a test that is turned off.

export interface Mark {
  kind: "todo" | "test";
  /** The TODO's own words, or the test's name. Empty if it has none. */
  text: string;
  line: number;
  /** The whole line, to find it again after the lines above it have changed. */
  source: string;
}

const TODO = /(?:\/\/|#|\/\*|<!--|--|;|%|^\s*\*)\s*(?:TODO|FIXME|HACK|XXX)\b(?:\([^)]*\))?[:\s-]*(.*?)\s*(?:\*\/|-->)?\s*$/;
const OFF = [
  /\b(?:it|test|describe|context|suite)(?:\.\w+)*\.(?:skip|todo)\b/,
  /\bx(?:it|describe|test|context)\s*\(/,
  /@pytest\.mark\.(?:skip|xfail)\b/,
  /\bpytest\.skip\(/,
  /@(?:unittest\.)?skip\b/,
  /\bt\.Skip\w*\(/,
  /^\s*#\[ignore\b/,
  /^\s*@(?:Disabled|Ignore)\b/,
];
const CALL = /\(\s*(["'`])(.+?)\1/;
const FUNCTION = /\b(?:def|func|fn|fun|void)\s+(\w+)/;
/** The test is at most so many lines away from a sign like @skip. */
const NEAR = 4;

/** In these, a TODO is part of the text. */
const isText = (file: string) => /\.(md|mdx|txt|rst|adoc|html?|json|ya?ml|toml|lock|csv|svg|ipynb)$/i.test(file);
const isTest = (file: string) => /(^|[/_.-])(tests?|specs?|__tests__|e2e|cypress)([/_.-]|$)/i.test(file);

/** Only what is new counts: what was there before is not this chat's doing. */
export function marksIn(file: string, before: string, after: string): Mark[] {
  if (isText(file)) return [];
  const known = new Map<string, number>();
  for (const line of before.split("\n")) known.set(line.trim(), (known.get(line.trim()) ?? 0) + 1);
  const lines = after.split("\n");
  return lines.flatMap((raw, i): Mark[] => {
    const source = raw.trim();
    const n = known.get(source) ?? 0;
    if (n) known.set(source, n - 1);
    if (n || !source || source.length > 500) return [];
    const todo = TODO.exec(source)?.[1];
    if (todo !== undefined) return [{ kind: "todo", text: todo, line: i + 1, source }];
    if (!isTest(file) || !OFF.some((o) => o.test(source))) return [];
    return [{ kind: "test", text: nameOf(lines, i), line: i + 1, source }];
  });
}

/** Some of these signs stand before the test, some in it, and some are its own first line. */
function nameOf(lines: string[], at: number): string {
  const own = lines[at]!;
  const functionIn = (some: string[]) => some.flatMap((l) => FUNCTION.exec(l)?.[1] ?? [])[0] ?? "";
  if (/^\s*[@#]/.test(own)) return functionIn(lines.slice(at + 1, at + 1 + NEAR));
  if (/\bpytest\.skip\(|\bt\.Skip/.test(own)) return functionIn(lines.slice(Math.max(0, at - NEAR), at).reverse());
  return CALL.exec(own)?.[2] ?? "";
}

/** Where the line is now. Undefined once it is gone. */
export function findMark({ source, line }: Pick<Mark, "source" | "line">, text: string): number | undefined {
  const at = text.split("\n").flatMap((l, i) => (l.trim() === source ? [i + 1] : []));
  return at.sort((a, b) => Math.abs(a - line) - Math.abs(b - line))[0];
}
