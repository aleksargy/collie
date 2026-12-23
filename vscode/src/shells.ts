// What the terminal of a project in a dev container runs.

import * as fs from "node:fs";
import * as path from "node:path";

/**
 * It waits while the container starts. When the container stops, it says so and stays: VS Code would go to the terminal
 * of another project, and what someone types would end up there. It leaves a file then, and goes on once Collie has
 * taken that away. What someone types meanwhile was for a shell that is gone, so it doesn't get to the next one.
 */
const SCRIPT = `
name=$1 wait=$2 stopped=$3 id=$4; shift 4
mark=$stopped/$$
trap 'exit 0' INT
trap 'rm -f "$mark"' EXIT
exec 3<&0
while :; do
  if [ -e "$wait" ]; then
    printf 'The dev container of %s is starting…\\n' "$name"
    while [ -e "$wait" ] && kill -0 "$(cat "$wait")" 2>/dev/null; do sleep 0.3; done
    said=
  fi
  since=$(date +%s)
  "$@"
  [ "$("$1" inspect -f '{{.State.Running}}' "$id" 2>/dev/null)" = true ] && exit 0
  # Not again and again while it can't start.
  [ "$said" ] && [ $(($(date +%s) - since)) -lt 5 ] || printf '\\nThe dev container of %s has stopped. To start it again, click the project in Collie.\\n' "$name"
  said=yes
  mkdir -p "$stopped" && : >"$mark" || exit 0
  cat <&3 >/dev/null &
  while [ -e "$mark" ]; do sleep 0.5; done
  kill $! 2>/dev/null
done`;

/**
 * What comes after `/bin/sh`. While the file `wait` is there, the container isn't ready yet. `stopped` is the folder for
 * the files of terminals that wait for the container, and `run` starts a shell in it.
 * VS Code shows an error with all of this in it if it ends with one, so it never does.
 */
export function inContainer(name: string, { wait, stopped }: { wait: string; stopped: string }, id: string, run: string[]): string[] {
  return ["-c", SCRIPT, "sh", name, wait, stopped, id, ...run];
}

/** Lets the terminals go on that wait for the container. */
export function goOn(stopped: string): void {
  for (const mark of fs.existsSync(stopped) ? fs.readdirSync(stopped) : []) fs.rmSync(path.join(stopped, mark), { force: true });
}

/** Which of a project's terminals to show when VS Code has gone to that of another project. `isNew`: the last one was only just opened. */
export function backTo<T>(own: T[], last: T | undefined, isNew: boolean): T | undefined {
  const at = last === undefined ? -1 : own.indexOf(last);
  // Otherwise someone is going from one to the next, and would never get past those of the other projects.
  return at >= 0 && isNew ? last : own[(at + 1) % own.length];
}

/** For when there is no way into the container. Collie opens another one once there is. */
export function outOfReach(name: string): string[] {
  return ["-c", `trap 'exit 0' INT; printf 'Waiting for the dev container of %s…\\n' "$1"; while read -r _; do :; done; exit 0`, "sh", name];
}
