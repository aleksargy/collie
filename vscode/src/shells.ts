// What the terminal of a project in a dev container runs.

/**
 * It waits while the container starts. When the container stops, it says so and stays: VS Code would go to the terminal
 * of another project, and what someone types would end up there.
 */
const SCRIPT = `
name=$1 wait=$2 id=$3; shift 3
trap 'exit 0' INT
while :; do
  if [ -e "$wait" ]; then
    printf 'The dev container of %s is starting…\\n' "$name"
    while [ -e "$wait" ] && kill -0 "$(cat "$wait")" 2>/dev/null; do sleep 0.3; done
  fi
  "$@"
  [ "$("$1" inspect -f '{{.State.Running}}' "$id" 2>/dev/null)" = true ] && exit 0
  printf '\\nThe dev container of %s has stopped. Press Enter to try again.\\n' "$name"
  read -r _ || exit 0
done`;

/**
 * What comes after `/bin/sh`. While the file `wait` is there, the container isn't ready yet. `run` starts a shell in it.
 * VS Code shows an error with all of this in it if it ends with one, so it never does.
 */
export function inContainer(name: string, wait: string, id: string, run: string[]): string[] {
  return ["-c", SCRIPT, "sh", name, wait, id, ...run];
}

/** For when there is no way into the container. Collie opens another one once there is. */
export function outOfReach(name: string): string[] {
  return ["-c", `trap 'exit 0' INT; printf 'Waiting for the dev container of %s…\\n' "$1"; while read -r _; do :; done; exit 0`, "sh", name];
}
