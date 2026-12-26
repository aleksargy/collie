// Has Collie count once a day what all chats took, and tells the page about a month what part of that went into reviewing.

import * as path from "node:path";
import { pullsIn, type Source } from "./month.ts";
import type { Parts } from "./parts.ts";
import { partOfPlan, splitOf, type Whose, type WorkIn } from "./share.ts";
import { Tallies } from "./tallies.ts";

/** Often enough that no chat is gone before Collie has counted it. */
const EVERY_MS = 20 * 60 * 60_000;
/** For whoever looks at the page, it can be newer than that. */
const FRESH_MS = 10 * 60_000;

export class Counting {
  private readonly collie: Parts;
  private readonly tallies: Tallies;
  private triedAt = 0;

  constructor(collie: Parts) {
    this.collie = collie;
    this.tallies = new Tallies(path.join(collie.shared.dir, "tallies.json"), (session) => collie.runs.get(session)?.reviews !== undefined);
  }

  /** Called every few seconds. */
  look(now = Date.now()): void {
    if (this.isOlder(EVERY_MS, now)) void this.count(now);
  }

  /** Counts what is new, unless that was just done. */
  async refresh(now = Date.now()): Promise<boolean> {
    if (!this.isOlder(FRESH_MS, now)) return false;
    await this.count(now);
    return true;
  }

  private isOlder(ms: number, now: number): boolean {
    return now - Math.max(this.tallies.readAt, this.triedAt) > ms;
  }

  private async count(now: number): Promise<void> {
    const { containers, log } = this.collie;
    this.triedAt = now;
    try {
      const docker = this.collie.docker();
      await this.tallies.read(docker, docker ? await containers.open(docker, now) : [], (problem) => log.warn(problem), now);
    } catch (e) {
      log.error(e as Error);
    }
  }

  /** What the page needs to know. `sources` tell whose pull requests were reviewed. */
  effort(sources: Source[]) {
    const { meter, one, projectList } = this.collie;
    const took = this.tallies.all();
    const whose = whoseIn(sources);
    const since = new Map(projectList.roots.map((root) => [root, this.tallies.sinceFor(root, one.isInContainer(root))]));
    const uncounted = [...since].filter(([, at]) => at === undefined).map(([root]) => root);
    const listed = took.filter((t) => since.get(t.root) !== undefined);
    const work: WorkIn = (from, to, root) => {
      const begins = root === undefined ? [...since.values()].filter((at) => at !== undefined) : [since.get(root) ?? Infinity];
      return begins.length && begins.every((at) => at <= from) ? splitOf(listed, whose, from, to, root) : undefined;
    };
    return { work, uncounted: this.tallies.readAt ? uncounted : [], partOfPlan: (session: string) => partOfPlan(session, took, meter.windows) };
  }
}

/** Those that the person has finished or that are in the record are their own. */
export function whoseIn(sources: Source[]): Whose {
  const known = new Map<string, "own" | "others">();
  for (const source of sources) {
    const { root, book, repositories } = source;
    for (const { pull } of repositories.flatMap((r) => r.finished)) known.set(`${root} ${pull}`, "others");
    for (const { number } of pullsIn(source, 0, Infinity)) known.set(`${root} ${number}`, "own");
    for (const { pull } of [...book.starts, ...book.findings, ...book.remarks]) if (pull) known.set(`${root} ${pull}`, "own");
  }
  return (root, pull) => known.get(`${root} ${pull}`);
}
