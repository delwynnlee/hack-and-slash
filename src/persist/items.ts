/**
 * Item repair for the M2 stores (SPEC §8.3; C). Shared by persist/hero.ts (and the stash / run stores later).
 *
 * `sanitizeItem(raw)` keeps an item whenever it can be identified (a non-empty `uid` and `baseId`) and repairs
 * every field the game reads (numbers clamped, enums defaulted, flags booleans). Fields it does not know are
 * KEPT (a newer build's extra data survives a round trip), and an unknown base, family or named id is preserved
 * raw — the UI shows it as "Unrecognised relic" with no stats — never deleted. Only an unidentifiable value (not
 * an object, no uid or base) is dropped, and the caller counts it.
 *
 * Values this build does not know in a field the game reads (a rarity, condition or acquisition source of a newer
 * build, read by a rolled-back build or a stale service worker) are replaced by a safe default in memory AND kept
 * in `item.preserved` (`{ rarity?, condition?, source? }`), so the next write stores them and a build that knows
 * them restores them (here too: a preserved value this build knows wins over the default). Unknown flags are kept
 * beside the three known ones. Nothing from a newer build is lost by a round trip (Inc 1 fixer, QA finding).
 *
 * persist may import only `src/meta/types.ts` (types and numeric constants) and types of `src/sim/items/types.ts`
 * (tests/arch-boundaries.test.ts), so this file is self-contained.
 */
import type { ItemInstance, Rarity } from '../sim/items/types';

const RARITIES: readonly Rarity[] = ['common', 'magic', 'rare', 'legendary', 'set', 'mythic'];
const SOURCES: readonly string[] = ['kill', 'elite', 'chest', 'urn', 'secret', 'boss', 'start', 'debug'];
const CONDITIONS: readonly string[] = ['sound'];

/** Enum values a newer build wrote that this one does not know (see module doc). */
export interface PreservedValues { rarity?: string; condition?: string; source?: string }

/**
 * A known value wins; a known preserved value (written by an older build that downgraded it) is restored; an
 * unknown value is preserved and the default used. Returns [value, preserved raw or undefined].
 */
function enumField(raw: unknown, kept: unknown, known: readonly string[], d: string): [string, string | undefined] {
  const k = typeof kept === 'string' && kept.length > 0 ? kept : undefined;
  const rawKnown = typeof raw === 'string' && known.includes(raw);
  // Restore a value an older build downgraded to the default, once a build knows it.
  if (k !== undefined && known.includes(k) && (!rawKnown || raw === d)) return [k, undefined];
  const keepUnknown = k !== undefined && !known.includes(k) ? k : undefined;
  if (rawKnown) return [raw as string, keepUnknown];
  if (typeof raw === 'string' && raw.length > 0) return [d, raw];
  return [d, keepUnknown];
}

export const obj = (v: unknown): Record<string, unknown> | null => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
export const num = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);
export const int = (v: unknown, d: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, Math.floor(num(v, d))));
export const bool = (v: unknown, d: boolean): boolean => (typeof v === 'boolean' ? v : d);
export const str = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null);

/** A repaired item, or null when it cannot be identified (see module doc). */
export function sanitizeItem(raw: unknown): ItemInstance | null {
  const o = obj(raw);
  if (!o) return null;
  const uid = str(o.uid);
  const baseId = str(o.baseId);
  if (!uid || !baseId) return null;
  const affixes = Array.isArray(o.affixes)
    ? o.affixes.map(obj).filter((a): a is Record<string, unknown> => !!a && !!str(a.family))
      .map((a) => ({ ...a, family: a.family as string, tier: int(a.tier, 1, 1, 99), value: num(a.value, 0) }))
    : [];
  const so = obj(o.sockets) ?? {};
  const glyphs = Array.isArray(so.glyphs) ? so.glyphs.map((g) => (typeof g === 'string' ? g : null)) : [];
  const ac = obj(o.acquired) ?? {};
  const fl = obj(o.flags) ?? {};
  const mk = obj(o.marks) ?? {};
  const tier = int(o.baseTier, 1, 1, 3) as ItemInstance['baseTier'];
  const pv = obj(o.preserved) ?? {};
  const [rarity, rarityRaw] = enumField(o.rarity, pv.rarity, RARITIES, 'common');
  const [condition, conditionRaw] = enumField(o.condition, pv.condition, CONDITIONS, 'sound');
  const [source, sourceRaw] = enumField(ac.source, pv.source, SOURCES, 'debug');
  const preserved: PreservedValues = {};
  if (rarityRaw !== undefined) preserved.rarity = rarityRaw;
  if (conditionRaw !== undefined) preserved.condition = conditionRaw;
  if (sourceRaw !== undefined) preserved.source = sourceRaw;
  const item = {
    ...o,
    uid, defVersion: int(o.defVersion, 1, 0, 1e6), baseId, baseTier: tier,
    rarity: rarity as Rarity,
    itemLevel: int(o.itemLevel, 1, 1, 100), requiredLevel: int(o.requiredLevel, 1, 1, 100),
    affixes,
    sockets: { ...so, max: int(so.max, 0, 0, 6), glyphs, bored: bool(so.bored, false) },
    enhance: int(o.enhance, 0, 0, 10),
    marks: { ...mk, left: int(mk.left, 0, 0, 99), max: int(mk.max, 0, 0, 99) },
    condition,
    veiled: bool(o.veiled, false),
    acquired: {
      ...ac,
      at: num(ac.at, 0), playSec: num(ac.playSec, 0),
      source,
      areaId: typeof ac.areaId === 'string' ? ac.areaId : 'courtyard',
      areaLevel: int(ac.areaLevel, 1, 1, 100), heroLevel: int(ac.heroLevel, 1, 1, 100),
    },
    flags: { ...fl, favourite: bool(fl.favourite, false), junk: bool(fl.junk, false), seen: bool(fl.seen, true) },
  } as unknown as ItemInstance;
  if (o.namedId !== undefined && !str(o.namedId)) delete (item as { namedId?: string }).namedId;
  // Inc 3: a named item's power rolls (`powerRolls`, read by its power's install as `ctx.rolls`, SPEC §3.8): finite
  // numbers only, by key (a key this build does not know is kept); a value that is not an object is dropped, as if the
  // item had no rolls. Valid rolls round-trip unchanged.
  if (o.powerRolls !== undefined) {
    const pr = obj(o.powerRolls);
    if (!pr) delete (item as { powerRolls?: Record<string, number> }).powerRolls;
    else {
      const rolls: Record<string, number> = {};
      for (const [k, v] of Object.entries(pr)) if (typeof v === 'number' && Number.isFinite(v)) rolls[k] = v;
      (item as { powerRolls?: Record<string, number> }).powerRolls = rolls;
    }
  }
  const rec = item as unknown as { preserved?: PreservedValues };
  if (Object.keys(preserved).length > 0) rec.preserved = preserved;
  else delete rec.preserved;
  return item;
}
