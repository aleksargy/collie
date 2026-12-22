// Finding the claude command and asking it for the list.

import { execFile } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { parseAgents, type Agent } from "./agents.ts";

// VS Code opened from the Dock doesn't always see the PATH a terminal has.
const USUAL_DIRS = [
  path.join(os.homedir(), ".local", "bin"),
  path.join(os.homedir(), ".claude", "local"),
  "/opt/homebrew/bin",
  "/usr/local/bin",
];

export function searchPath(env = process.env): string {
  return [...(env.PATH ?? "").split(path.delimiter), ...USUAL_DIRS].filter(Boolean).join(path.delimiter);
}

/** `bundled` is the Claude Code extension's folder. It ships its own copy of claude. */
export function findClaude(configured: string, bundled?: string, dirs = searchPath()): string | undefined {
  if (configured) {
    const full = configured.replace(/^~(?=$|\/)/, os.homedir());
    return isProgram(full) ? full : undefined;
  }
  const exe = process.platform === "win32" ? "claude.exe" : "claude";
  const places = dirs.split(path.delimiter).filter(Boolean).map((d) => path.join(d, exe));
  if (bundled) places.push(path.join(bundled, "resources", "native-binary", exe));
  return places.find(isProgram);
}

/**
 * The newest Claude Code extension among the installed ones. In a dev container's window it runs inside
 * the container, so VS Code doesn't tell Collie about the copy on this computer.
 */
export function newestClaudeCode(extensions: string): string | undefined {
  const version = (name: string) => /^anthropic\.claude-code-(\d[\d.]*)/.exec(name)?.[1] ?? "";
  const found = fs.readdirSync(extensions).filter(version);
  const newest = found.sort((a, b) => version(a).localeCompare(version(b), "en", { numeric: true })).at(-1);
  return newest && path.join(extensions, newest);
}

export function isProgram(file: string): boolean {
  try {
    fs.accessSync(file, fs.constants.X_OK);
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

export function childEnv(): NodeJS.ProcessEnv {
  return { ...process.env, PATH: searchPath() };
}

export function listAgents(claude: string): Promise<Agent[]> {
  return new Promise((resolve, reject) => {
    execFile(
      claude,
      ["agents", "--json", "--all"],
      { cwd: os.homedir(), env: childEnv(), timeout: 20_000, maxBuffer: 16 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error) return reject(new Error(`${error.message}\n${stderr}`.trim()));
        try {
          resolve(parseAgents(stdout));
        } catch (e) {
          reject(new Error(`Unexpected answer from claude agents --json (${(e as Error).message}): ${stdout.slice(0, 300)}`));
        }
      },
    );
  });
}
