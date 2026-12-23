// Which program runs a chat that isn't in VS Code. Claude Code keeps a file about each of its processes that says so.
// It doesn't document that file (looked up in 2.1.355 and 2.1.357). Where Collie finds nothing it knows, it does without.

import * as path from "node:path";
import type { Agent } from "./agents.ts";
import { defaultConfigDir } from "./projects.ts";
import { parse, readStart } from "./transcripts.ts";

export interface Host {
  /** The Claude app also runs the chats that someone started from claude.ai or from a phone. */
  kind: "claudeApp" | "terminal" | "other";
  /** Where the chat is on claude.ai, if it can be reached from there. */
  url?: string;
}

const KINDS: Record<string, Host["kind"]> = { "claude-desktop": "claudeApp", cli: "terminal" };

export function hostOf(agent: Agent, configDir = defaultConfigDir()): Host {
  const about = parse(readStart(path.join(configDir, "sessions", `${agent.pid}.json`), 64 * 1024));
  // The file of a process that is long gone, for example.
  if (!agent.sessionId || about.sessionId !== agent.sessionId) return { kind: "other" };
  const id = /^session_\w+$/.exec(String(about.bridgeSessionId))?.[0];
  return { kind: KINDS[String(about.entrypoint)] ?? "other", ...(id ? { url: `https://claude.ai/code/${id}` } : {}) };
}
