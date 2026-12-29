// The paint on a sheep says which project its chat belongs to, the way farmers mark their flocks: one of four colours, on
// the rump, and for the projects after the first four on the shoulder.

export const PAINTS = 8;

/**
 * Which paint each of these projects has. One that had some keeps it, so that nobody has to learn the colours again when a
 * project comes or goes. A new one gets the first that is free, or the one that the fewest have.
 */
export function paintFor(roots: string[], known: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const root of roots) {
    const before = known[root];
    if (Number.isInteger(before) && before! >= 0 && before! < PAINTS) out[root] = before!;
  }
  for (const root of roots) {
    if (root in out) continue;
    const used = Object.values(out);
    const count = (paint: number) => used.filter((p) => p === paint).length;
    out[root] = Array.from({ length: PAINTS }, (_, paint) => paint).reduce((best, paint) => (count(paint) < count(best) ? paint : best), 0);
  }
  return out;
}
