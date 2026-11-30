/**
 * No inert item stat ships (lead ruling after the Inc 2 W0 pool flip; SPEC §3.2 "stats with no Revenant consumer",
 * §3.6). Every stat an item line can carry — base implicits and drawbacks, affix targets (local targets folded into
 * the weapon / armour numbers, allEleRes and deepFlask through their mapped stats) — must either be listed in
 * INERT_FOR_REVENANT (the tooltip says "(no effect for the Revenant)") or be READ by a gameplay module: its id appears
 * as a string literal in src/sim outside the stat machinery (types.ts, stats.ts) and the item model (items/**, whose
 * estimator and tooltip read every stat). The behaviour of each Inc 2 consumer is tested in its own suite (listed).
 */
import { describe, expect, it } from 'vitest';
import { AFFIXES } from '../src/content/items/affixes';
import { BASES } from '../src/content/items/bases';
import { INERT_FOR_REVENANT } from '../src/content/items/rules';
import { ALL_ELE_RES } from '../src/sim/items/stats';
import type { AffixTarget } from '../src/sim/items/types';
import type { StatId } from '../src/sim/types';

const SOURCES = import.meta.glob('../src/sim/**/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

/** Gameplay sources: src/sim without the stat machinery and the item model. */
const GAMEPLAY = Object.entries(SOURCES).filter(([f]) => !/\/sim\/(types|stats)\.ts$/.test(f) && !f.includes('/sim/items/'));

const LOCAL: Partial<Record<AffixTarget, readonly StatId[]>> = {
  weaponPct: ['weaponMin', 'weaponMax'], weaponFlat: ['weaponMin', 'weaponMax'], attackSpeedLocal: ['attackSpeed'],
  armorFlatLocal: ['armor'], armorPctLocal: ['armor'], allEleRes: ALL_ELE_RES, deepFlask: ['potionCharges'],
};

function itemStats(): Set<StatId> {
  const out = new Set<StatId>();
  for (const b of BASES) for (const l of [...b.implicit, ...b.drawback]) out.add(l.stat);
  for (const a of AFFIXES) for (const s of LOCAL[a.target] ?? [a.target as StatId]) out.add(s);
  for (const b of BASES) { if (b.weapon) { out.add('weaponMin'); out.add('weaponMax'); out.add('attackSpeed'); } if (b.armor !== undefined) out.add('armor'); if (b.block) { out.add('blockChance'); out.add('blockReduction'); } }
  return out;
}

/** Where the Inc 2 stats are consumed and which suite pins the behaviour. */
const INC2_CONSUMERS: Readonly<Partial<Record<StatId, string>>> = {
  addedFire: 'abilities/revenant/shared.ts applyAddedDamage · hit-added-damage',
  addedCold: 'abilities/revenant/shared.ts applyAddedDamage · hit-added-damage',
  addedLightning: 'abilities/revenant/shared.ts applyAddedDamage · hit-added-damage',
  addedVoid: 'abilities/revenant/shared.ts applyAddedDamage · hit-added-damage',
  addedPoison: 'abilities/revenant/shared.ts applyAddedDamage · hit-added-damage',
  addedBlood: 'abilities/revenant/shared.ts applyAddedDamage · hit-added-damage',
  damageVsElites: 'damage.ts attackerMultiplier · guard-pierce',
  bleedChance: 'combat.ts rollItemStatuses · hit-status-chance',
  poisonChance: 'combat.ts rollItemStatuses · hit-status-chance',
  thorns: 'combat.ts dealDamage (defender side) · thorns',
  resourceCostReduction: 'abilities/cost.ts effectiveCost ← player/slots.ts · cost-reduction',
  potionCharges: 'hero/derive.ts refreshDerived (potionMax) · potion-charges',
  guardPierce: 'damage.ts guard step · guard-pierce',
  knockbackTaken: 'combat.ts knockback · guard-pierce',
};

describe('every item stat has a consumer or is labelled inert (no inert stat ships)', () => {
  const stats = [...itemStats()].sort();

  it('the item content carries the Inc 2 stats', () => {
    for (const s of Object.keys(INC2_CONSUMERS)) expect(stats, s).toContain(s);
  });

  for (const stat of stats) {
    it(stat, () => {
      if ((INERT_FOR_REVENANT as readonly string[]).includes(stat)) return;
      const readers = GAMEPLAY.filter(([, src]) => src.includes(`'${stat}'`)).map(([f]) => f.replace(/^.*\/src\/sim\//, ''));
      expect(readers.length, `${stat}: no gameplay module reads it (${INC2_CONSUMERS[stat] ?? 'M1 stat'})`).toBeGreaterThan(0);
    });
  }
});
