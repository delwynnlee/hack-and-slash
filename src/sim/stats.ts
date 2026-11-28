/**
 * Stat sheets: base values plus flat / increased / more modifiers, with cached, clamped finals.
 *
 * Two stat families share one sheet:
 *  - Scalar stats (life, armour, speeds, weapon damage …) resolve to
 *      final = (base + Σflat) × (1 + Σincreased) × Π(1 + more)
 *  - Pool stats are additive bonus pools read by the damage pipeline (resistances, crit chance,
 *    `damage`, `<type>Damage`, penetration, sustain …). `get()` returns base + Σflat + Σincreased.
 *    Their `more` modifiers are NOT folded into `get()`; damage.ts multiplies them separately via
 *    `moreMultiplier()` / `breakdown(stat).more`.
 *
 * Clamps are applied to the final value only, so `breakdown()` can show the uncapped number
 * (e.g. 90 % fire resistance is displayed even though damage caps it at 75 %).
 * Finals are cached per stat and invalidated when a base or modifier for that stat changes.
 */
import { STAT_IDS } from './types';
import type { StatBreakdown, StatId, StatModifier, StatSheet } from './types';

const STAT_COUNT = STAT_IDS.length;

/** Index of every stat in the internal typed arrays. */
const STAT_INDEX: Readonly<Record<StatId, number>> = (() => {
  const out = {} as Record<StatId, number>;
  STAT_IDS.forEach((id, i) => { out[id] = i; });
  return out;
})();

/** Additive bonus pools (see module doc). Every stat not listed here is a scalar stat. */
const POOL_STATS: ReadonlySet<StatId> = new Set<StatId>([
  'resFire', 'resCold', 'resLightning', 'resVoid', 'resPoison',
  'blockChance', 'critChance',
  'damage', 'physicalDamage', 'fireDamage', 'coldDamage', 'lightningDamage', 'voidDamage', 'poisonDamage', 'bloodDamage',
  'meleeDamage', 'aoeDamage', 'dotDamage', 'damageVsStaggered', 'areaOfEffect',
  'penPhysical', 'penElemental', 'cooldownRecovery',
  'lifeOnHit', 'lifeOnKill', 'lifeSteal', 'potionEffect', 'treasureFind', 'resourceGen',
  // M2 (SPEC §2.3, GAME_BALANCE §1). The other new ids are scalars: added* (flat damage per type),
  // thorns, potionCharges (integer), knockbackTaken (a multiplier, base 1).
  'damageVsElites', 'bleedChance', 'burnChance', 'poisonChance', 'chillChance', 'shockChance', 'statusDuration',
  'xpGain', 'summonDamage', 'summonLife', 'spellDamage', 'trapDamage', 'guardPierce', 'resourceCostReduction',
  'projectileSpeed',
]);

/** Base values used when a sheet does not specify one. Unlisted stats default to 0. */
export const STAT_DEFAULTS: Readonly<Partial<Record<StatId, number>>> = {
  attackSpeed: 1,
  castSpeed: 1,
  critChance: 0.05,
  critMulti: 1.5,
  moveSpeed: 5,
  dodgeRecharge: 1.6,
  staggerPower: 1,
  knockback: 1,
  damageTaken: 1,
  // M2: impulse multiplier on the defender (family #37 lowers it); every other new id defaults to 0.
  knockbackTaken: 1,
};

const IS_POOL = new Uint8Array(STAT_COUNT);
const DEFAULT_BASE = new Float64Array(STAT_COUNT);
for (let i = 0; i < STAT_COUNT; i++) {
  const id = STAT_IDS[i];
  IS_POOL[i] = POOL_STATS.has(id) ? 1 : 0;
  DEFAULT_BASE[i] = STAT_DEFAULTS[id] ?? 0;
}

/** True for additive bonus-pool stats (whose `more` modifiers are excluded from `get()`). */
export function isPoolStat(stat: StatId): boolean {
  return IS_POOL[indexOf(stat)] === 1;
}

function indexOf(stat: StatId): number {
  const i = STAT_INDEX[stat];
  if (i === undefined) throw new Error(`Unknown stat id: ${String(stat)}`);
  return i;
}

const finiteOr0 = (v: number): number => (Number.isNaN(v) ? 0 : v);

/**
 * Per-stat clamp of the final value. `baseFlat` is base + Σflat, used to keep immobile entities
 * (training dummy, moveSpeed base 0) at 0 instead of forcing the 0.5 movement floor on them.
 */
function clampFinal(stat: StatId, v: number, baseFlat: number): number {
  v = finiteOr0(v);
  switch (stat) {
    case 'attackSpeed':
    case 'castSpeed':
      return Math.max(0.2, v);
    case 'critChance':
      return v < 0 ? 0 : v > 1 ? 1 : v;
    case 'critMulti':
      return Math.max(1, v);
    case 'moveSpeed':
      return baseFlat <= 0 ? 0 : Math.max(0.5, v);
    case 'resFire':
    case 'resCold':
    case 'resLightning':
    case 'resVoid':
    case 'resPoison':
      return Math.max(-1, v);
    case 'blockChance':
      return v < 0 ? 0 : v > 0.75 ? 0.75 : v;
    case 'blockReduction':
      return v < 0 ? 0 : v > 1 ? 1 : v;
    case 'damageTaken':
      return Math.max(0.1, v);
    case 'dodgeRecharge':
      return Math.max(0.1, v);
    // M2 (SPEC §2.3): status chances are probabilities; the cost reduction is capped at 80 %; flask
    // charges from items are whole charges 0..3; knockbackTaken never goes negative.
    case 'bleedChance':
    case 'burnChance':
    case 'poisonChance':
    case 'chillChance':
    case 'shockChance':
      return v < 0 ? 0 : v > 1 ? 1 : v;
    case 'resourceCostReduction':
      return v < 0 ? 0 : v > 0.8 ? 0.8 : v;
    case 'potionCharges': {
      const n = Math.floor(v);
      return n < 0 ? 0 : n > 3 ? 3 : n;
    }
    case 'knockbackTaken':
      return Math.max(0, v);
    case 'maxLife':
    case 'armor':
    case 'maxPoise':
    case 'maxResource':
    case 'weaponMin':
    case 'weaponMax':
    case 'dodgeCharges':
    case 'staggerPower':
    case 'knockback':
      return Math.max(0, v);
    default:
      return v;
  }
}

/**
 * Concrete StatSheet. Modifiers are stored per stat; aggregated sums and the clamped final are
 * recomputed lazily on the first `get()` after a change, so hot-path reads are an array lookup.
 */
export class Stats implements StatSheet {
  private readonly base = new Float64Array(STAT_COUNT);
  private readonly mods: (StatModifier[] | null)[] = new Array<StatModifier[] | null>(STAT_COUNT).fill(null);
  private readonly flat = new Float64Array(STAT_COUNT);
  private readonly inc = new Float64Array(STAT_COUNT);
  private readonly more = new Float64Array(STAT_COUNT);
  private readonly uncapped = new Float64Array(STAT_COUNT);
  private readonly final = new Float64Array(STAT_COUNT);
  private readonly dirty = new Uint8Array(STAT_COUNT).fill(1);
  /** Incremented on every base/modifier change; lets consumers cheaply detect sheet changes. */
  version = 0;

  constructor(base: Partial<Record<StatId, number>> = {}) {
    this.base.set(DEFAULT_BASE);
    for (const key of Object.keys(base) as StatId[]) {
      const v = base[key];
      if (v !== undefined) this.base[indexOf(key)] = v;
    }
  }

  get(stat: StatId): number {
    const i = indexOf(stat);
    if (this.dirty[i]) this.recompute(i);
    return this.final[i];
  }

  setBase(stat: StatId, value: number): void {
    const i = indexOf(stat);
    if (this.base[i] === value) return;
    this.base[i] = value;
    this.touch(i);
  }

  getBase(stat: StatId): number {
    return this.base[indexOf(stat)];
  }

  addModifier(mod: StatModifier): void {
    const i = indexOf(mod.stat);
    let list = this.mods[i];
    if (!list) { list = []; this.mods[i] = list; }
    list.push(mod);
    this.touch(i);
  }

  removeBySource(source: string): void {
    for (let i = 0; i < STAT_COUNT; i++) {
      const list = this.mods[i];
      if (!list || list.length === 0) continue;
      let w = 0;
      for (let r = 0; r < list.length; r++) if (list[r].source !== source) list[w++] = list[r];
      if (w !== list.length) { list.length = w; this.touch(i); }
    }
  }

  /** True if any modifier with this source is present (e.g. to avoid re-adding an item's mods). */
  hasSource(source: string): boolean {
    for (const list of this.mods) if (list) for (const m of list) if (m.source === source) return true;
    return false;
  }

  /** Π(1 + more) for a stat, without allocating. For scalar stats this is already part of `get()`. */
  moreProduct(stat: StatId): number {
    const i = indexOf(stat);
    if (this.dirty[i]) this.recompute(i);
    return this.more[i];
  }

  breakdown(stat: StatId): StatBreakdown {
    const i = indexOf(stat);
    if (this.dirty[i]) this.recompute(i);
    const more: number[] = [];
    const list = this.mods[i];
    if (list) for (const m of list) if (m.kind === 'more') more.push(m.value);
    return { base: this.base[i], flat: this.flat[i], increased: this.inc[i], more, uncapped: this.uncapped[i], final: this.final[i] };
  }

  private touch(i: number): void {
    this.dirty[i] = 1;
    this.version++;
  }

  private recompute(i: number): void {
    let flat = 0, inc = 0, more = 1;
    const list = this.mods[i];
    if (list) {
      for (const m of list) {
        if (m.kind === 'flat') flat += m.value;
        else if (m.kind === 'increased') inc += m.value;
        else more *= 1 + m.value;
      }
    }
    const baseFlat = this.base[i] + flat;
    const uncapped = IS_POOL[i] ? baseFlat + inc : baseFlat * (1 + inc) * more;
    this.flat[i] = flat;
    this.inc[i] = inc;
    this.more[i] = more;
    this.uncapped[i] = uncapped;
    this.final[i] = clampFinal(STAT_IDS[i], uncapped, baseFlat);
    this.dirty[i] = 0;
  }
}

/** Convenience factory: a sheet with the given base values over the defaults. */
export function createStats(base: Partial<Record<StatId, number>> = {}): Stats {
  return new Stats(base);
}

/**
 * Π(1 + more) of a stat on any StatSheet. Uses the allocation-free fast path for `Stats`, otherwise
 * falls back to `breakdown().more`. Used by damage.ts for pool stats such as `damage`/`fireDamage`.
 */
export function moreMultiplier(sheet: StatSheet, stat: StatId): number {
  if (sheet instanceof Stats) return sheet.moreProduct(stat);
  let p = 1;
  for (const m of sheet.breakdown(stat).more) p *= 1 + m;
  return p;
}
