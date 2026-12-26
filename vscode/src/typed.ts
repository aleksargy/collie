// What someone types to start a chat: "@shop-app fix the login bug" is for the project shop-app. Without a project, it is for
// the one on show. The task goes to Claude word for word.

/** A title with more characters than this wouldn't fit anywhere. */
const LONGEST = 80;

export interface Named {
  root: string;
  name: string;
}

export interface Typed {
  /** The project that was named, or else the one on show. Missing if there is none, or none with that name. */
  root?: string;
  /** What was typed after the @, if no project has that name. */
  unknown?: string;
  task: string;
}

/** What to call a chat that begins with this. */
export function titleFrom(task: string): string {
  const [line = ""] = task.trim().split("\n");
  return line.length > LONGEST ? `${line.slice(0, LONGEST).trim()}…` : line;
}

export function readLine(text: string, projects: Named[], here: string | undefined): Typed {
  const line = text.trim();
  const own = here === undefined ? {} : { root: here };
  if (!line.startsWith("@")) return { ...own, task: line };
  const rest = line.slice(1);
  const named = namedIn(rest, projects);
  if (named) return { root: named.project.root, task: rest.slice(named.length).trim() };
  const word = /^\S*/.exec(rest)![0];
  // Claude knows files by an @ too, like @src/index.ts.
  if (/[/.\\]/.test(word)) return { ...own, task: line };
  return { unknown: word, task: rest.slice(word.length).trim() };
}

/** A name can have spaces in it, so the longest one that fits counts. The beginning of a name will do if only one has it. */
function namedIn(text: string, projects: Named[]): { project: Named; length: number } | undefined {
  const lower = text.toLowerCase();
  const isWhole = (length: number) => length === text.length || /\s/.test(text[length]!);
  const whole = projects.filter(({ name }) => lower.startsWith(name.toLowerCase()) && isWhole(name.length)).sort((a, b) => b.name.length - a.name.length)[0];
  if (whole) return { project: whole, length: whole.name.length };
  const word = /^\S*/.exec(lower)![0];
  const begun = word ? projects.filter(({ name }) => name.toLowerCase().startsWith(word)) : [];
  return begun.length === 1 ? { project: begun[0]!, length: word.length } : undefined;
}

/** For a box that says itself which project it is for: the one that the text begins with, and how long that is with its @ and the space. */
export function nameAtStart(text: string, projects: Named[]): { root: string; length: number } | undefined {
  if (!text.startsWith("@")) return undefined;
  const rest = text.slice(1);
  // After "@shop " there can still come " app".
  const isUnfinished = projects.some(({ name }) => name.length > rest.length && name.toLowerCase().startsWith(rest.toLowerCase()));
  const named = isUnfinished ? undefined : namedIn(rest, projects);
  return named && /\s/.test(rest[named.length] ?? "") ? { root: named.project.root, length: named.length + 2 } : undefined;
}

/** The projects to offer while someone types the name of one. Undefined when they are past that. */
export function offered<T extends Named>(text: string, projects: T[]): T[] | undefined {
  const typed = /^\s*@([^\n]*)$/.exec(text)?.[1]?.toLowerCase();
  if (typed === undefined) return undefined;
  const begins = projects.filter(({ name }) => name.toLowerCase().startsWith(typed));
  const has = projects.filter(({ name }) => !begins.some((b) => b.name === name) && name.toLowerCase().includes(typed));
  const found = [...begins, ...(typed ? has : [])];
  return found.length ? found : undefined;
}
