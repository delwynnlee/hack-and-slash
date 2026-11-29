/**
 * Inc 1 fixer regressions for item data edges (QA findings, M2 Inc 1 review):
 *  - sanitizeItem keeps a newer build's values: unknown rarity / condition / source are preserved (and restored by
 *    a build that knows them), unknown flags are kept (SPEC §8.3 forward safety);
 *  - a worn weapon of a base this build does not know counts as no weapon (the hero never swings for 0);
 *  - equipping clears the junk mark (worn items cannot be junk), so an unequipped item is not in "Junk all".
 */
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { equipItem, markJunk, unequipSlot } from '../src/meta/inventory';
import { newHeroDoc } from '../src/meta/profile';
import { sanitizeItem } from '../src/persist/items';
import { heroStatSheet } from '../src/sim/hero/sheet';
import { rollItem, starterWeapon } from '../src/sim/items/roll';

describe('sanitizeItem forward compatibility', () => {
  const base = rollItem(new Rng(1), { uid: 'fwd0000000001', rarity: 'rare', itemLevel: 4, source: 'kill', areaId: 'courtyard', areaLevel: 4, heroLevel: 4, playSec: 0, baseId: 'kettle_hat' });
  const newer = { ...base, futureField: 42, rarity: 'ancient', condition: 'cracked', flags: { ...base.flags, locked: true }, acquired: { ...base.acquired, source: 'trial' } } as unknown;

  it('an older build reads safe defaults but keeps every newer value for the next write', () => {
    const out = sanitizeItem(newer) as unknown as Record<string, any>;
    expect(out.futureField).toBe(42);
    expect(out.rarity).toBe('common');            // safe for this build's UI and stats
    expect(out.condition).toBe('sound');
    expect(out.acquired.source).toBe('debug');
    expect(out.flags.locked).toBe(true);          // unknown flag kept
    expect(out.preserved).toEqual({ rarity: 'ancient', condition: 'cracked', source: 'trial' });
    // a second round trip in the same (older) build keeps them
    const again = sanitizeItem(JSON.parse(JSON.stringify(out))) as unknown as Record<string, any>;
    expect(again.preserved).toEqual({ rarity: 'ancient', condition: 'cracked', source: 'trial' });
    expect(again.rarity).toBe('common');
  });

  it('a build that knows the preserved value restores it; known values stay untouched and nothing is added', () => {
    const downgraded = { ...base, rarity: 'common', preserved: { rarity: 'rare' } };
    const out = sanitizeItem(downgraded) as unknown as Record<string, any>;
    expect(out.rarity).toBe('rare');
    expect(out.preserved).toBeUndefined();
    const plain = sanitizeItem(base) as unknown as Record<string, any>;
    expect(plain.rarity).toBe('rare');
    expect(plain.preserved).toBeUndefined();
    expect(plain.flags).toEqual(base.flags);
  });
});

describe('a worn weapon of an unknown base', () => {
  it('counts as no weapon: the hero swings the base-sheet numbers, never 0', () => {
    const unknown = { ...starterWeapon('wpn00000000001'), baseId: 'great_axe_ii' };
    const s = heroStatSheet(3, { weapon: unknown });
    const none = heroStatSheet(3, {});
    expect(s.get('weaponMax')).toBeGreaterThan(0);
    expect(s.get('weaponMin')).toBe(none.get('weaponMin'));
    expect(s.get('weaponMax')).toBe(none.get('weaponMax'));
    const ok = heroStatSheet(3, { weapon: starterWeapon('wpn00000000002') });
    expect(ok.get('weaponMax')).toBeGreaterThan(0);
  });
});

describe('junk mark vs equip', () => {
  it('equipping clears junk; after unequip the item is back in the bag unmarked', () => {
    let h = newHeroDoc('hj', 1, 0);
    const helm = rollItem(new Rng(3), { uid: 'helm0000000001', rarity: 'magic', itemLevel: 2, source: 'kill', areaId: 'courtyard', areaLevel: 2, heroLevel: 1, playSec: 0, baseId: 'kettle_hat' });
    const bag = h.bag.slice(); bag[0] = helm; h = { ...h, bag };
    let r = markJunk(h, helm.uid, true);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    h = r.hero;
    r = equipItem(h, helm.uid, undefined, { areaLevel: 2 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    h = r.hero;
    expect(h.equipped.helm!.flags.junk).toBe(false);
    r = unequipSlot(h, 'helm');
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.hero.bag.find((c) => c?.uid === helm.uid)!.flags.junk).toBe(false);
  });
});
