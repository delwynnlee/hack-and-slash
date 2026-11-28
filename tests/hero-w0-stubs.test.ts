/**
 * W0 stub expectations of stream C (M2_PLAN §2.4; SPEC §2.9, §5): the hero (create, carry, feel, xp), the hero
 * sheet (`heroSheet`, `estimate`, `isInterestingRare`), the in-memory ProfileService stub, and the shape of the
 * shared fixture tests/fixtures/profileView.ts. Seeded by the lead at W0; OWNER: stream C. When a stub becomes
 * real, replace its expectation with the real suite (`hero-parity`, `xp-curve`, `estimate`, `interesting`, …).
 */
import { describe, expect, it } from 'vitest';
import { createStubProfileService } from '../src/app/profile/stubProfile';
import { createArenaMap } from '../src/sim/arena';
import { createHero, heroCarry } from '../src/sim/hero/create';
import { GREATSWORD_FEEL, weaponFeelOf } from '../src/sim/hero/feel';
import { grantXp, xpToNext } from '../src/sim/hero/xp';
import { estimate, heroSheet } from '../src/sim/items/estimate';
import { isInterestingRare } from '../src/sim/items/interesting';
import { createPlayer } from '../src/sim/player';
import { World } from '../src/sim/world';
import { sampleItem } from './fixtures/items/sample';
import { sampleProfileView, starterProfileView } from './fixtures/profileView';

describe('sim/hero W0 stubs (C)', () => {
  it('createHero = the Hollow Revenant plus hero fields; carry; feel; grantXp grants nothing', () => {
    const a = new World(createArenaMap(), 5);
    const b = new World(createArenaMap(), 5);
    const p = createPlayer(a, { x: 13, y: 13 }, 'hollow');
    const h = createHero(b, { x: 13, y: 13 }, { heroId: 'h1', level: 4, xp: 37, equipped: {}, carry: null });
    expect(h.player?.heroId).toBe('h1');
    expect(h.player?.level).toBe(4);
    expect(h.player?.xp).toBe(37);
    expect(h.player?.xpToNext).toBe(300);
    expect(h.health?.max).toBe(p.health?.max);
    expect(h.stats?.get('weaponMin')).toBe(p.stats?.get('weaponMin'));
    expect(heroCarry(b, h)).toEqual({ lifeFrac: 1, rage: 0, potions: 3, potionFill: 0, dodgeCharges: 2, dodgeRecharge: 0, slotCooldowns: [0, 0, 0], powerCooldowns: {} });
    expect(weaponFeelOf(h)).toEqual(GREATSWORD_FEEL);
    expect(grantXp(b, h, 500)).toBe(0);
    expect(h.player?.xp).toBe(37);
  });

  it('xpToNext follows the SPEC §5.2 table (cumulative 15 610 at Lv 20)', () => {
    const table = [200, 230, 260, 300, 340, 390, 450, 520, 590, 670, 760, 870, 980, 1110, 1250, 1400, 1570, 1760, 1960];
    expect(table.map((_, i) => xpToNext(i + 1))).toEqual(table);
    expect(table.reduce((a, b) => a + b, 0)).toBe(15610);
    expect(xpToNext(20)).toBe(0);
  });
});

describe('sim/items/{estimate,interesting} W0 stubs (C)', () => {
  it('base hero sheet, zero Strike, nothing interesting', () => {
    const item = sampleItem('starter');
    expect(heroSheet(3, { weapon: item }, 2)).toEqual({ level: 3, life: 120, armour: 20, strike: 0, toughness: 120 });
    expect(estimate(1, {}, 2)).toEqual({ strike: 0, toughness: 120 });
    expect(isInterestingRare(sampleItem('rareHelm'), { level: 20, equipped: {}, areaLevel: 4 })).toBe(false);
  });
});

describe('app/profile/stubProfile W0 stub (C)', () => {
  it('starter kit, run advance, in-memory sink, never saved', () => {
    const p = createStubProfileService({ heroId: 'h', seed: 9 });
    const v = p.view();
    expect(v.isDebug).toBe(true);
    expect(v.equipped.weapon).toMatchObject({ baseId: 'greatsword', rarity: 'common', itemLevel: 1, acquired: { source: 'start' } });
    expect(v.bag).toHaveLength(40);
    const r1 = p.beginRun('courtyard');
    expect(r1).toMatchObject({ run: 1, firstRuns: true, heroLevel: 1 });
    r1.ledger.rolledKeys.push('cy:1:p1:e1');
    expect(p.beginRun('courtyard').ledger.rolledKeys).toEqual([]);
    const sink = p.lootSink();
    expect(sink.tryTakeItem({ ...v.equipped.weapon!, uid: 'other' })).toBe(true);
    expect(sink.knownUid('other')).toBe(true);
    expect(sink.bagFree()).toBe(39);
    expect(p.heroSpec(null)).toMatchObject({ heroId: 'h', level: 1, carry: null });
    expect(p.savePoint('roomClear')).toBe(true);
    expect(p.actions.markSeen(['other']).ok).toBe(false);
  });
});

describe('tests/fixtures/profileView.ts (C after W0)', () => {
  it('sample view: 3 equipped, 8 in a 40-cell bag, markers follow the CellMarkers rules', () => {
    const v = sampleProfileView();
    expect(Object.keys(v.equipped).sort()).toEqual(['helm', 'ring1', 'weapon']);
    expect(v.bag).toHaveLength(40);
    const bag = v.bag.filter((c) => c !== null);
    expect(bag).toHaveLength(8);
    expect(bag.some((i) => i.veiled)).toBe(false);
    const byBase = (b: string) => bag.find((i) => i.baseId === b)!;
    expect(v.markers(byBase('studded_jack').uid)).toMatchObject({ compare: 'upgrade', unseen: true, levelUnmet: false });
    expect(v.markers(byBase('signet').uid)).toMatchObject({ compare: 'upgrade', levelUnmet: true });
    expect(v.compare(byBase('signet').uid, 'ring1')).toMatchObject({ verdict: 'mixed', slot: 'ring1', blocked: 'Requires Lv 13' });
    expect(v.compare(byBase('signet').uid, 'ring1')?.replaces.map((i) => i.uid)).toEqual([v.equipped.ring1!.uid]);
    expect(v.markers(byBase('maul').uid)).toMatchObject({ favourite: true, levelUnmet: false });
    expect(v.markers(byBase('riding_boots').uid)?.junk).toBe(true);
    expect(v.compare(v.equipped.weapon!.uid)).toBeNull();
    expect(v.compare('nope')).toBeNull();
  });

  it('starter view: Lv 1, only the starter weapon, empty bag', () => {
    const v = starterProfileView();
    expect(v.hero.level).toBe(1);
    expect(v.equipped.weapon?.acquired.source).toBe('start');
    expect(v.bag.every((c) => c === null)).toBe(true);
  });
});
