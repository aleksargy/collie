// Which pull requests were finished, and when. Git on this computer knows: each is one commit on the main branch.

import { execFile } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);

export interface Finished {
  pull: number;
  title: string;
  at: number;
  /** The address of whoever wrote it, in small letters. */
  by: string;
  /** Only known if it was merged with all its commits. */
  branch?: string;
}

export interface Repository {
  /** As at its origin, for example "shop-app". */
  name: string;
  /** Its page, for example "https://github.com/example/shop-app". Missing if the origin isn't on a site. */
  page?: string;
  finished: Finished[];
  /** The person's own address there. */
  me?: string;
  /** When git last asked the origin what is new. */
  fetchedAt?: number;
}

/** Those that a team merges into most often, for a clone that doesn't say which one it is. */
const USUAL = ["origin/main", "origin/master", "origin/dev", "origin/develop"];
const [FIELD, END] = ["\x1f", "\x1e"];

/** What was finished in it since `from`. Undefined if git can't say, for example because the folder only belongs to a repository that is gone. */
export async function repositoryIn(dir: string, from: number): Promise<Repository | undefined> {
  const git = async (...args: string[]) => (await run("git", ["-C", dir, ...args], { maxBuffer: 64 * 1024 * 1024 })).stdout.trim();
  const maybe = (...args: string[]) => git(...args).catch(() => "");
  const origin = await maybe("config", "--get", "remote.origin.url");
  if (!origin) return undefined;
  const branch = (await maybe("symbolic-ref", "--quiet", "--short", "refs/remotes/origin/HEAD")) || (await firstOf(USUAL, (b) => maybe("rev-parse", "--verify", "--quiet", b)));
  if (!branch) return undefined;
  const log = await maybe("log", branch, `--since=${new Date(from).toISOString()}`, `--format=${["%ct", "%ae", "%s", "%b"].join("%x1f")}%x1e`);
  const [me, asked] = [await maybe("config", "user.email"), await maybe("rev-parse", "--git-path", "FETCH_HEAD")];
  const fetchedAt = asked && fs.statSync(path.resolve(dir, asked), { throwIfNoEntry: false })?.mtimeMs;
  return { ...placeOf(origin), finished: finishedIn(log), ...(me ? { me: me.toLowerCase() } : {}), ...(fetchedAt ? { fetchedAt } : {}) };
}

async function firstOf(all: string[], isThere: (one: string) => Promise<unknown>): Promise<string | undefined> {
  for (const one of all) if (await isThere(one)) return one;
  return undefined;
}

/** From what git's log says. The newest comes first. */
export function finishedIn(log: string): Finished[] {
  return log.split(END).flatMap((entry): Finished[] => {
    const [at, by = "", subject = "", body = ""] = entry.trim().split(FIELD);
    const about = { at: Number(at) * 1000, by: by.toLowerCase() };
    // This is how GitHub calls it when all commits are put into one: https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/incorporating-changes-from-a-pull-request/about-pull-request-merges
    const squashed = /^(.*?)\s*\(#(\d+)\)$/.exec(subject);
    if (squashed) return [{ ...about, pull: Number(squashed[2]), title: squashed[1]! }];
    const merged = /^Merge pull request #(\d+) from [^/\s]+\/(\S+)$/.exec(subject);
    return merged ? [{ ...about, pull: Number(merged[1]), branch: merged[2]!, title: body.trim().split("\n")[0] || merged[2]! }] : [];
  });
}

/** The repository's name and page, from the address that git has. */
export function placeOf(origin: string): Pick<Repository, "name" | "page"> {
  const [, host, where] = /^(?:https?:\/\/|ssh:\/\/)(?:[^@/]*@)?([^/:]+)(?::\d+)?\/(.+)$/.exec(origin) ?? /^(?:[^@/]*@)([^:/]+):(.+)$/.exec(origin) ?? [];
  const short = (where ?? origin).replace(/\/+$/, "").replace(/\.git$/, "");
  return { name: short.split(/[/\\]/).at(-1)!, ...(host ? { page: `https://${host}/${short}` } : {}) };
}
