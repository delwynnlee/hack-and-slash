/**
 * Elite enemies (spec "Elites", wave 6+): +150 % life, +60 % damage (a `more` modifier on the
 * `damage` pool, source 'elite'), +20 % move speed, a tint, a name prefix and exactly one modifier:
 *
 *  - Ironclad: +100 % armour, +100 % poise.
 *  - Frenzied: +35 % attack, cast and move speed (wind-ups still respect the fairness floors).
 *
 * All elite stat changes are StatModifiers with source 'elite' so they show in breakdowns and can be
 * removed as a unit.
 *
 * M2 (SPEC §5.5): `applyAreaLevel` scales dungeon enemies by area level (source 'area'); elites keep the M1
 * package on top of it.
 */
import type { Rng } from '../../core/rng';
import type { StatSheet } from '../types';

export type EliteModifierId = 'ironclad' | 'frenzied';

export interface EliteModifierDef {
  id: EliteModifierId;
  /** Name prefix ("Ironclad Grave Knight"). */
  name: string;
  /** One-line, exact description for the announce banner and target frame. */
  description: string;
  /** Multiplicative tint for the rig. */
  tint: number;
}

export const ELITE_SOURCE = 'elite';
/** The elite package numbers read by applyElite (the balance harness may patch them: SIM_PATCH 'elite.*'). */
export const ELITE_TUNING = { lifeIncrease: 1.5, damageMore: 0.6, speedMore: 0.2 };
export const ELITE_LIFE_INCREASE = ELITE_TUNING.lifeIncrease;
export const ELITE_DAMAGE_MORE = ELITE_TUNING.damageMore;
export const ELITE_SPEED_MORE = ELITE_TUNING.speedMore;
/** Elite XP multiplier (GAME_BALANCE §7, M2 W0: 3 → 4). The lab never reads XP. */
export const ELITE_XP_MULT = 4;
export const ELITE_SCALE = 1.15;

export const ELITE_MODIFIERS: Readonly<Record<EliteModifierId, EliteModifierDef>> = {
  ironclad: {
    id: 'ironclad',
    name: 'Ironclad',
    description: 'Ironclad: +100% armour and poise',
    tint: 0xa8b8d8,
  },
  frenzied: {
    id: 'frenzied',
    name: 'Frenzied',
    description: 'Frenzied: +35% attack and move speed',
    tint: 0xff8f70,
  },
};

const MODIFIER_IDS: readonly EliteModifierId[] = ['ironclad', 'frenzied'];

/** Pick a modifier with the world's seeded RNG. */
export function rollEliteModifier(rng: Rng): EliteModifierId {
  return rng.pick(MODIFIER_IDS);
}

/** Apply the elite package and the chosen modifier to an enemy stat sheet. */
export function applyElite(stats: StatSheet, modifier: EliteModifierId): void {
  const source = ELITE_SOURCE;
  stats.addModifier({ stat: 'maxLife', kind: 'increased', value: ELITE_TUNING.lifeIncrease, source });
  stats.addModifier({ stat: 'damage', kind: 'more', value: ELITE_TUNING.damageMore, source });
  stats.addModifier({ stat: 'moveSpeed', kind: 'more', value: ELITE_TUNING.speedMore, source });
  if (modifier === 'ironclad') {
    stats.addModifier({ stat: 'armor', kind: 'more', value: 1, source });
    stats.addModifier({ stat: 'maxPoise', kind: 'more', value: 1, source });
  } else {
    stats.addModifier({ stat: 'attackSpeed', kind: 'more', value: 0.35, source });
    stats.addModifier({ stat: 'castSpeed', kind: 'more', value: 0.35, source });
    stats.addModifier({ stat: 'moveSpeed', kind: 'more', value: 0.35, source });
  }
}

/** Modifier source of area-level scaling (SPEC §5.5). */
export const AREA_SOURCE = 'area';
/**
 * Area-level scaling per level above 1 (SPEC §5.5, GAME_BALANCE §7): life, damage and armour are `more`
 * modifiers of `perLevel × (a − 1)`; every resistance gains ⌊a / 3⌋ × 1 % (flat), the bonus capped at 25 %.
 */
export const AREA_TUNING = { life: 0.15, damage: 0.18, armour: 0.10, resistPer3: 0.01, resistMax: 0.25 } as const;
const AREA_RESISTS = ['resFire', 'resCold', 'resLightning', 'resVoid', 'resPoison'] as const;

/** The life / damage / armour multipliers and the resistance bonus at area level `a` (a ≤ 1: none). */
export function areaFactors(a: number): { life: number; damage: number; armour: number; resist: number } {
  const lv = Math.max(1, Math.floor(a));
  return {
    life: 1 + AREA_TUNING.life * (lv - 1),
    damage: 1 + AREA_TUNING.damage * (lv - 1),
    armour: 1 + AREA_TUNING.armour * (lv - 1),
    resist: Math.min(AREA_TUNING.resistMax, Math.floor(lv / 3) * AREA_TUNING.resistPer3),
  };
}

/**
 * Area-level scaling of an enemy stat sheet (SPEC §5.5; source 'area'). Replaces `applyScale` in dungeon
 * worlds; the lab never calls it. `createEnemy` runs it (EnemySpawnOptions.areaLevel) BEFORE the elite package
 * and before `maxLife` is copied into `health`. Area 1 (the M1 stats) adds nothing. Draws no RNG.
 */
export function applyAreaLevel(stats: StatSheet, a: number): void {
  const f = areaFactors(a);
  const source = AREA_SOURCE;
  if (f.life !== 1) stats.addModifier({ stat: 'maxLife', kind: 'more', value: f.life - 1, source });
  if (f.damage !== 1) stats.addModifier({ stat: 'damage', kind: 'more', value: f.damage - 1, source });
  if (f.armour !== 1) stats.addModifier({ stat: 'armor', kind: 'more', value: f.armour - 1, source });
  if (f.resist > 0) for (const r of AREA_RESISTS) stats.addModifier({ stat: r, kind: 'flat', value: f.resist, source });
}

/** Endless-wave scaling: × `scale` life and damage (source 'scale'). */
export function applyScale(stats: StatSheet, scale: number): void {
  if (!(scale > 0) || scale === 1) return;
  stats.addModifier({ stat: 'maxLife', kind: 'more', value: scale - 1, source: 'scale' });
  stats.addModifier({ stat: 'damage', kind: 'more', value: scale - 1, source: 'scale' });
}
