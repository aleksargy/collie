// Now and then asks Claude Code how much of the plan is used.

import * as path from "node:path";
import { askLimits, planLine, type Limits, type PlanLine } from "./limits.ts";
import type { Parts } from "./parts.ts";
import type { Window } from "./share.ts";
import { SharedMap } from "./sharedMap.ts";

/** Claude Code asks its server, and that doesn't need to know every few seconds. */
const EVERY_MS = 5 * 60_000;
const MINUTE_MS = 60_000;
/** So long the page about a month can tell what a test took. */
const KEEP_MS = 60 * 24 * 60 * 60_000;

export class Meter {
  private readonly collie: Parts;
  private readonly fiveHours: SharedMap<Window>;
  private limits: Limits | undefined;
  private askedAt = 0;

  constructor(collie: Parts) {
    this.collie = collie;
    this.fiveHours = new SharedMap(path.join(collie.shared.dir, "fiveHours.json"), ({ endsAt }, now) => now - endsAt > KEEP_MS);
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
    const { endsAt, percent } = this.limits?.fiveHours ?? {};
    // What it says is off by a second now and then.
    if (endsAt && percent !== undefined) this.fiveHours.set(String(Math.round(endsAt / MINUTE_MS)), { endsAt, percent, at: now });
    this.collie.draw();
  }

  /** The five hours that Claude Code has told about so far. */
  get windows(): Window[] {
    return [...this.fiveHours.all.values()];
  }

  /** How much of the plan is used. Undefined if nobody knows, or the person doesn't want to see it. */
  plan(now = Date.now()): PlanLine | undefined {
    return this.limits && this.collie.settings.asksPlan ? planLine(this.limits, now) : undefined;
  }
}
