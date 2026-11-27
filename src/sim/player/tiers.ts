/**
 * Laboratory power tiers (Hollow / Risen / Ascendant): presentation data, the stat package each
 * tier adds on top of the Revenant base sheet, and the equipment visuals that make gear visibly
 * change. Packages are applied as modifiers with source `tier:<id>` so stat breakdowns show exactly
 * what the tier contributes (docs/M1_COMBAT_SPEC.md, "Power tiers").
 */
import { Stats } from '../stats';
import type { EquipmentVisuals, PowerTierId, StatModifier, StatSheet } from '../types';
import { REVENANT_BASE_STATS } from './constants';

export interface PowerTierDef { id: PowerTierId; name: string; level: number; blurb: string }

/** Ordered weakest → strongest. Names, levels and blurbs match the title screen (src/ui/tiers.ts). */
export const POWER_TIERS: PowerTierDef[] = [
  { id: 'hollow', name: 'The Hollow', level: 1, blurb: 'Rusted steel. Every husk is a duel.' },
  { id: 'risen', name: 'The Risen', level: 15, blurb: 'Tempered steel. Packs fall; knights endure.' },
  { id: 'ascendant', name: 'The Ascendant', level: 40, blurb: 'A walking cataclysm. Whole waves break.' },
];

/**
 * Tier stat packages, expressed as the difference from the Hollow base sheet:
 *
 * | Tier      | Weapon  | Life | Armor | AtkSpd | Crit | CritMulti | Other                                   |
 * |-----------|---------|------|-------|--------|------|-----------|-----------------------------------------|
 * | Hollow    | 9–15    | 120  | 20    | +0 %   | 5 %  | 1.5       | —                                       |
 * | Risen     | 20–32   | 160  | 30    | +20 %  | 12 % | 1.8       | CDR 15 %, area +15 %, rageOnHit 8, lifeOnHit 5 |
 * | Ascendant | 80–125  | 1300 | 700   | +55 %  | 25 % | 2.4       | CDR 35 %, area +40 %, lifeOnHit 6, move +12 % |
 */
export const TIER_PACKAGES: Readonly<Record<PowerTierId, readonly Omit<StatModifier, 'source'>[]>> = {
  hollow: [],
  // Polish round 2: Risen became a real fight (reactive bot loses 10–25 % per wave in waves 4–8):
  // weapon 28–44 → 20–32, life 420 → 160, armour 220 → 30, attack speed +25 % → +20 %, lifeOnHit 5.
  risen: [
    { stat: 'weaponMin', kind: 'flat', value: 11 },
    { stat: 'weaponMax', kind: 'flat', value: 17 },
    { stat: 'maxLife', kind: 'flat', value: 40 },
    { stat: 'armor', kind: 'flat', value: 10 },
    { stat: 'attackSpeed', kind: 'increased', value: 0.2 },
    { stat: 'critChance', kind: 'flat', value: 0.07 },
    { stat: 'critMulti', kind: 'flat', value: 0.3 },
    { stat: 'cooldownRecovery', kind: 'flat', value: 0.15 },
    { stat: 'areaOfEffect', kind: 'flat', value: 0.15 },
    { stat: 'rageOnHit', kind: 'flat', value: 2 },
    { stat: 'lifeOnHit', kind: 'flat', value: 5 },
  ],
  ascendant: [
    { stat: 'weaponMin', kind: 'flat', value: 71 },
    { stat: 'weaponMax', kind: 'flat', value: 110 },
    { stat: 'maxLife', kind: 'flat', value: 1180 },
    { stat: 'armor', kind: 'flat', value: 680 },
    { stat: 'attackSpeed', kind: 'increased', value: 0.55 },
    { stat: 'critChance', kind: 'flat', value: 0.2 },
    { stat: 'critMulti', kind: 'flat', value: 0.9 },
    { stat: 'cooldownRecovery', kind: 'flat', value: 0.35 },
    { stat: 'areaOfEffect', kind: 'flat', value: 0.4 },
    { stat: 'lifeOnHit', kind: 'flat', value: 6 },
    { stat: 'moveSpeed', kind: 'increased', value: 0.12 },
  ],
};

/** Visible gear per tier (weapon / helm / chest part textures and the Ascendant aura). */
const TIER_EQUIPMENT: Readonly<Record<PowerTierId, Readonly<EquipmentVisuals>>> = {
  hollow: { weapon: 'rusted_greatsword', chest: 'rags' },
  risen: { weapon: 'risen_greatsword', helm: 'risen_helm', chest: 'risen_plate' },
  ascendant: { weapon: 'ascendant_greatsword', helm: 'ascendant_crown', chest: 'ascendant_plate', aura: 'ascendant' },
};

/** Modifier source used for a tier's stat package. */
export function tierSource(id: PowerTierId): string {
  return `tier:${id}`;
}

/** Tier definition by id (falls back to Hollow for unknown ids). */
export function tierDef(id: PowerTierId): PowerTierDef {
  for (const t of POWER_TIERS) if (t.id === id) return t;
  return POWER_TIERS[0];
}

/** A fresh copy of the tier's equipment visuals. */
export function tierEquipment(id: PowerTierId): EquipmentVisuals {
  return { ...(TIER_EQUIPMENT[id] ?? TIER_EQUIPMENT.hollow) };
}

/** Replace any tier package on `stats` with the package of `id`. */
export function applyTierPackage(stats: StatSheet, id: PowerTierId): void {
  for (const t of POWER_TIERS) stats.removeBySource(tierSource(t.id));
  const source = tierSource(id);
  for (const m of TIER_PACKAGES[id] ?? []) stats.addModifier({ stat: m.stat, kind: m.kind, value: m.value, source });
}

/** The Revenant stat sheet for a tier: base values plus the tier package. */
export function createRevenantStats(id: PowerTierId): Stats {
  const stats = new Stats(REVENANT_BASE_STATS);
  applyTierPackage(stats, id);
  return stats;
}
