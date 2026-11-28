/**
 * Elite enemies (spec "Elites", wave 6+): +150 % life, +60 % damage (a `more` modifier on the
 * `damage` pool, source 'elite'), +20 % move speed, a tint, a name prefix and exactly one modifier:
 *
 *  - Ironclad: +100 % armour, +100 % poise.
 *  - Frenzied: +35 % attack, cast and move speed (wind-ups still respect the fairness floors).
 *
 * All elite stat changes are StatModifiers with source 'elite' so they show in breakdowns and can be
 * removed as a unit.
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

/** Endless-wave scaling: × `scale` life and damage (source 'scale'). */
export function applyScale(stats: StatSheet, scale: number): void {
  if (!(scale > 0) || scale === 1) return;
  stats.addModifier({ stat: 'maxLife', kind: 'more', value: scale - 1, source: 'scale' });
  stats.addModifier({ stat: 'damage', kind: 'more', value: scale - 1, source: 'scale' });
}
