// Which projects "Choose Projects" offers.

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { projectOf } from "./projects.ts";

/**
 * First those on the list, just as they are there, also when their folder isn't there right now: what isn't offered would
 * go off the list. Then the `known` ones, and the repositories next to any of them.
 */
export function candidates(listed: string[], known: string[]): string[] {
  const isUsual = (dir: string) => dir !== os.homedir() && fs.existsSync(dir);
  const projectsOf = (dirs: string[]) => dirs.map((d) => projectOf(d).root).filter(isUsual);
  const first = [...listed, ...projectsOf(known)];
  const nextToThem = [...new Set(first.map((r) => path.dirname(r)))].filter(isUsual).flatMap(repositoriesNextTo);
  const others = projectsOf([...known, ...nextToThem]).sort((a, b) => path.basename(a).localeCompare(path.basename(b)));
  return [...new Set([...listed, ...others])];
}

function repositoriesNextTo(dir: string): string[] {
  try {
    return fs
      .readdirSync(dir)
      .map((f) => path.join(dir, f))
      .filter((d) => fs.existsSync(path.join(d, ".git")));
  } catch {
    return [];
  }
}
