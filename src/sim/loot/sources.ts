/**
 * Source rows → item counts and currency (SPEC §4.1). Owner: stream A. Pure.
 *
 * Every function takes a keyed stream (never world.rng). TF never changes a count (SPEC §4.4).
 */
import type { Rng } from '../../core/rng';
import { SOURCES } from '../../content/loot/sources';
import type { CurrencyRoll, RollingSource, SourceDef } from '../../content/loot/sources';
import type { CurrencyId, DropSourceKind } from '../items/types';

/** The source row of a drop kind, or null for kinds that never roll ('start', 'debug'). */
export function sourceDef(kind: DropSourceKind): SourceDef | null {
  return kind === 'start' || kind === 'debug' ? null : SOURCES[kind as RollingSource];
}

/** Number of item rolls of one source (before the Vigil's first-kill bonus). */
export function rollItemCount(rng: Rng, src: SourceDef): number {
  if (src.chance !== undefined) return rng.next() < src.chance ? 1 : 0;
  return src.fixed + (src.extraChance > 0 && rng.next() < src.extraChance ? 1 : 0);
}

/** One currency roll: amount or 0. */
export function rollCurrency(rng: Rng, c: CurrencyRoll, areaLevel: number, descent: number): number {
  if (c.chance < 1 && !(rng.next() < c.chance)) return 0;
  let min = c.min, max = c.max;
  if (c.perArea) max += Math.floor(areaLevel / c.perArea);
  if (c.perDescent) { const add = c.perDescent * Math.max(0, descent - 1); min += add; max += add; }
  if (c.halfDescent) { const add = Math.floor(Math.max(0, descent) / 2); min += add; max += add; }
  return max > min ? rng.int(min, max) : min;
}

/** All currency of one source, in table order (zero amounts omitted). */
export function rollSourceCurrency(rng: Rng, src: SourceDef, areaLevel: number, descent: number): { id: CurrencyId; amount: number }[] {
  const out: { id: CurrencyId; amount: number }[] = [];
  for (const c of src.currency) {
    const n = rollCurrency(rng, c, areaLevel, descent);
    if (n > 0) out.push({ id: c.id, amount: n });
  }
  return out;
}
