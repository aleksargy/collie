// Now and then asks Claude Code how much of the plan is used.

import { askLimits, planLine, type Limits, type PlanLine } from "./limits.ts";
import type { Parts } from "./parts.ts";

/** Claude Code asks its server, and that doesn't need to know every few seconds. */
const EVERY_MS = 5 * 60_000;

export class Meter {
  private readonly collie: Parts;
  private limits: Limits | undefined;
  private askedAt = 0;

  constructor(collie: Parts) {
    this.collie = collie;
  }

  /** Called every few seconds while someone can see Collie's pane. */
  look(now = Date.now()): void {
    if (now - this.askedAt > EVERY_MS && this.collie.settings.asksPlan) void this.ask(now);
  }

  private async ask(now: number): Promise<void> {
    this.askedAt = now;
    const { claudeCode, one } = this.collie;
    const claude = claudeCode.bundled() ?? claudeCode.find();
    if (!claude) return;
    this.limits = await askLimits(claude, one.home);
    this.collie.draw();
  }

  /** How much of the plan is used. Undefined if nobody knows, or the person doesn't want to see it. */
  plan(now = Date.now()): PlanLine | undefined {
    return this.limits && this.collie.settings.asksPlan ? planLine(this.limits, now) : undefined;
  }
}
