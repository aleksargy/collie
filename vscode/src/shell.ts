// Runs small shell scripts where an agent runs: on this computer, or in its dev container.

import { execFile } from "node:child_process";
import { childEnv } from "./claude.ts";
import { findDocker, inside, type Container } from "./containers.ts";

/** `args` reach the script as $1, $2 and so on, never as part of its text. */
export function run(c: Container | undefined, script: string, args: string[], input?: string | Buffer): Promise<Buffer> {
  const command = ["-c", script, "sh", ...args];
  const docker = c && findDocker();
  const stdin = input === undefined ? [] : ["-i"];
  const [program, all] = c ? [docker, ["exec", ...stdin, ...inside(c), "sh", ...command]] : ["/bin/sh", command];
  return new Promise((resolve, reject) => {
    if (!program) return reject(new Error("docker is gone"));
    const options = { env: childEnv(), encoding: "buffer" as const, timeout: 20_000, maxBuffer: 256 * 1024 * 1024 };
    const child = execFile(program, all, options, (error, stdout, stderr) => {
      if (error) reject(new Error(stderr.toString().trim() || error.message));
      else resolve(stdout);
    });
    child.stdin?.on("error", () => {}); // the script ended early, and the callback above says why
    child.stdin?.end(input ?? "");
  });
}

/** Makes one word of it for a shell. */
export function quote(word: string): string {
  return `'${word.replaceAll("'", "'\\''")}'`;
}
