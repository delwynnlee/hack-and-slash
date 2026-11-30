/**
 * Journal data recording (SPEC §7.10: "Data is recorded from Inc 2; the screen ships in Inc 4"). Owner: stream C. Pure:
 * every function returns a new journal (the same object when nothing changed) and never mutates its input.
 *
 * What is recorded into `AccountDoc.journal` (account-wide, so a second hero shares it):
 *  - `bases[baseId] = 1` for every item the hero takes (bag pickups; the starter kit is not a find);
 *  - `affixBest[family]` = the best (lowest-numbered: T1 is the highest) affix tier seen on a taken item;
 *  - `named[namedId]` = how many of that named item were taken (Inc 3 content; recorded already);
 *  - `glyphs[glyphId] = 1` for every glyph picked up (Inc 4 content);
 *  - `bestiary[defId]` = kills of that enemy definition, folded from the world's kill counts
 *    (`ProfileWorldSource.kills`, cumulative per world) as deltas against marks the profile keeps ACROSS attaches, so a
 *    world's kills count once however often it is folded or re-attached; a count below its mark means a new world
 *    (the counts restarted) and its whole counts are added.
 * `verses` and `bosses` arrive with their content (Inc 3–4). Unknown ids are recorded as they are (the journal is
 * keyed by frozen content ids, tests/fixtures/content-ids.json). Recording is not exactly-once critical: it only grows,
 * and a lost account write loses at most the newest entries (re-found by play).
 */
import type { GlyphId, ItemInstance } from '../sim/items/types';
import type { AccountDoc } from './types';

export type Journal = AccountDoc['journal'];

/** The journal after the hero took `item` (bases, affix tiers, named). */
export function recordItemFound(j: Readonly<Journal>, item: Readonly<ItemInstance>): Journal {
  let out: Journal | null = null;
  const edit = (): Journal => (out ??= { ...j, bases: { ...j.bases }, affixBest: { ...j.affixBest }, named: { ...j.named } });
  if (item.baseId && j.bases[item.baseId] !== 1) edit().bases[item.baseId] = 1;
  for (const a of item.affixes) {
    if (!a.family || !Number.isFinite(a.tier)) continue;
    const prev = (out ?? j).affixBest[a.family];
    if (prev === undefined || a.tier < prev) edit().affixBest[a.family] = a.tier;
  }
  if (item.namedId) {
    const n = (out ?? j).named[item.namedId] ?? 0;
    edit().named[item.namedId] = n + 1;
  }
  return out ?? (j as Journal);
}

/** The journal after a glyph pickup. */
export function recordGlyphFound(j: Readonly<Journal>, id: GlyphId): Journal {
  if (j.glyphs[id] === 1) return j as Journal;
  return { ...j, glyphs: { ...j.glyphs, [id]: 1 } };
}

/** A kill count as folded (whole, ≥ 0), or null when it is not a finite number (ignored). */
const countOf = (n: unknown): number | null => (typeof n === 'number' && Number.isFinite(n) ? Math.max(0, Math.floor(n)) : null);

/**
 * Fold a world's cumulative kill counts into the bestiary: adds `kills − folded` per defId and returns the new journal
 * and the new marks (pass them back on every later fold: the same world again adds only what is new, never twice).
 * Counts only rise while a world lives, so a count BELOW its mark (or a marked defId missing) means the counts restarted
 * — a new world (ProfileWorldSource.kills rules): the marks restart at zero and the whole counts are added. A
 * non-finite count is ignored (it neither folds nor restarts). `{}` as the marks folds everything.
 */
export function foldBestiary(j: Readonly<Journal>, kills: Readonly<Record<string, number>>, folded: Readonly<Record<string, number>>): { journal: Journal; folded: Record<string, number> } {
  let restarted = false;
  for (const [id, mark] of Object.entries(folded)) {
    if (!(mark > 0)) continue;
    const raw = kills[id];
    const now = raw === undefined ? 0 : countOf(raw);
    if (now !== null && now < mark) { restarted = true; break; }
  }
  const base: Readonly<Record<string, number>> = restarted ? {} : folded;
  let bestiary: Record<string, number> | null = null;
  const marks: Record<string, number> = { ...base };
  for (const [id, n] of Object.entries(kills)) {
    const total = countOf(n);
    if (total === null) continue;
    const delta = total - (base[id] ?? 0);
    marks[id] = total;
    if (delta <= 0) continue;
    bestiary ??= { ...j.bestiary };
    bestiary[id] = (bestiary[id] ?? 0) + delta;
  }
  return { journal: bestiary ? { ...j, bestiary } : (j as Journal), folded: marks };
}
