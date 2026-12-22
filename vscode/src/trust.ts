// A project's settings for Claude Code can run programs, so Claude Code only works in a project that the person
// said they trust. Its extension asks once for the first folder of a window, which in Collie's window is always
// the same one. So Collie asks for each project, and Claude Code keeps the answer. None of this is documented
// (looked up in 2.1.355).

import { execFile } from "node:child_process";
import { childEnv } from "./claude.ts";

export interface Trust {
  trusted: boolean;
  /** The folder by the name it has where Claude Code runs. */
  directory: string;
}

/** `command` starts Claude Code in the folder. Undefined if it is too old to have the question. */
export async function readTrust(command: string[], cwd: string): Promise<Trust | undefined> {
  try {
    const { trusted, directory } = JSON.parse(await run(command, cwd, ["workspace-trust", "--json"])) as Partial<Trust>;
    return typeof trusted === "boolean" && typeof directory === "string" ? { trusted, directory } : undefined;
  } catch {
    return undefined;
  }
}

/** Only for a folder that the person said they trust. */
export async function recordTrust(command: string[], cwd: string, { directory }: Trust): Promise<void> {
  const request = { subtype: "initialize", workspaceTrust: { accepted: true, directory } };
  const input = `${JSON.stringify({ type: "control_request", request_id: "collie", request })}\n`;
  await run(command, cwd, ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose"], input);
  if (!(await readTrust(command, cwd))?.trusted) throw new Error("Claude Code didn't keep your answer. Run claude in a terminal in this project, and answer its question there.");
}

function run([program, ...before]: string[], cwd: string, args: string[], input = ""): Promise<string> {
  return new Promise((resolve, reject) => {
    const all = [...before, "--setting-sources", "user", ...args];
    const child = execFile(program!, all, { cwd, env: childEnv(), timeout: 20_000 }, (error, stdout) => (error ? reject(error) : resolve(stdout)));
    child.stdin?.on("error", () => {}); // it ended early, and the callback above says why
    child.stdin?.end(input);
  });
}
