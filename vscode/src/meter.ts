// Keeps count of the tokens of all chats, and now and then asks Claude Code how much of the plan is used.

import * as path from "node:path";
import { DAY_MS } from "./kinds.ts";
import { askLimits, planLine, type Limits, type PlanLine } from "./limits.ts";
import type { Parts } from "./parts.ts";
import { sourcesIn, TokenBook, type Source, type Sums } from "./tokens.ts";

/** How often to look for new files. In those it knows, Collie sees at once if there is anything new. */
const SOURCES_MS = 10_000;
/** How often to ask Claude Code. It asks its server, and that doesn't need to know every few seconds. */
const LIMITS_MS = 5 * 60_000;
const SAVE_MS = 60_000;

export class Meter {
  private readonly collie: Parts;
  private readonly book: TokenBook;
  private sources: Source[] = [];
  private sourcesAt = 0;
  private sums: Sums = { bySession: new Map(), spans: new Map(), week: new Map() };
  private savedAt = 0;
  private limits: Limits | undefined;
  private limitsAt = 0;

  constructor(collie: Parts) {
    this.collie = collie;
    this.book = new TokenBook(path.join(collie.shared.dir, "tokens.json"));
  }

  /** Called every few seconds while someone can see Collie's pane. Draws again when it is through. */
  look(now = Date.now()): void {
    if (now - this.sourcesAt > SOURCES_MS) {
      const { one, projectList } = this.collie;
      this.sources = sourcesIn(projectList.roots.map((r) => one.chatsOf(r)), now - 8 * DAY_MS);
      this.sourcesAt = now;
    }
    void this.count().catch((e: Error) => this.collie.log.warn(`Tokens: ${e.message}`));
    if (now - this.limitsAt > LIMITS_MS && this.collie.settings.asksPlan) void this.askLimits(now);
  }

  private async count(): Promise<void> {
    if (!(await this.book.read(this.sources))) return;
    this.sums = this.book.sums(this.sources);
    if (Date.now() - this.savedAt > SAVE_MS) this.save();
    this.collie.draw();
  }

  save(): void {
    this.savedAt = Date.now();
    this.book.save();
  }

  private async askLimits(now: number): Promise<void> {
    this.limitsAt = now;
    const { claudeCode, one } = this.collie;
    const claude = claudeCode.bundled() ?? claudeCode.find();
    if (!claude) return;
    this.limits = await askLimits(claude, one.home);
    this.collie.draw();
  }

  /** `session` is Claude Code's id for the chat. */
  tokensOf(session: string | undefined): number {
    return (session && this.sums.bySession.get(session)) || 0;
  }

  /** How much of the plan is used. Undefined if nobody knows, or the person doesn't want to see it. */
  plan(now = Date.now()): PlanLine | undefined {
    return this.limits && this.collie.settings.asksPlan ? planLine(this.limits, now) : undefined;
  }
}
