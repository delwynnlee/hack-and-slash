/**
 * Pure inventory operations (SPEC §7.4, §4.9; M2_PLAN §2.8 C meta-inventory). Every hand / ring / level / weapon
 * rule comes from A's sim/items/equip.ts: a two-hander evicts the off-hand and is refused on a full bag, rings go
 * to the slot asked for or the weaker ring, the level requirement holds, the weapon slot is never empty. Salvage
 * yields from the Forge stream, joins removedUids, refuses favourites and worn items; every op is pure (inputs
 * deep-frozen) and returns new documents.
 */
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import {
  SALVAGE, equipItem, markFavourite, markJunk, markSeen, salvageItems, sortBag, takeRecovered, unequipSlot,
} from '../src/meta/inventory';
import { bagFree, newAccountDoc, newHeroDoc } from '../src/meta/profile';
import type { AccountDoc, HeroDoc } from '../src/meta/types';
import { BAG_SIZE, REMOVED_UIDS_MAX } from '../src/meta/types';
import { rollItem } from '../src/sim/items/roll';
import type { EquipSlot, ItemInstance, Rarity } from '../src/sim/items/types';

const CTX = { areaLevel: 3 };

const make = (uid: string, baseId: string, rarity: Rarity = 'common', ilvl = 3, families: string[] = []): ItemInstance =>
  rollItem(new Rng(9), { uid, rarity, itemLevel: ilvl, source: 'kill', areaId: 'courtyard', areaLevel: 3, heroLevel: 20, playSec: 0, baseId, affixFamilies: families, pool: 'inc4' });

function deepFreeze<T>(o: T): T {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); for (const v of Object.values(o)) deepFreeze(v); }
  return o;
}

function heroWith(opts: { level?: number; equipped?: Partial<Record<EquipSlot, ItemInstance>>; bag?: ItemInstance[]; recovered?: ItemInstance[] } = {}): HeroDoc {
  const h = newHeroDoc('inv', 3, 0);
  const bag = new Array<ItemInstance | null>(BAG_SIZE).fill(null);
  (opts.bag ?? []).forEach((it, i) => { bag[i] = it; });
  return deepFreeze({ ...h, level: opts.level ?? 10, equipped: { ...h.equipped, ...(opts.equipped ?? {}) }, bag, recovered: opts.recovered ?? [] });
}

const fill = (n: number, prefix = 'f'): ItemInstance[] => Array.from({ length: n }, (_, i) => make(`${prefix}${i}`, 'riding_boots'));

describe('equip (A equip.ts rules, C moves)', () => {
  it('equips from the bag: the replaced item takes the vacated cell, the item is marked seen', () => {
    const helmA = make('helmA', 'kettle_hat');
    const helmB = { ...make('helmB', 'greathelm'), flags: { favourite: false, junk: false, seen: false } };
    const h = heroWith({ equipped: { helm: helmA }, bag: [fill(1)[0], helmB] });
    const r = equipItem(h, 'helmB', undefined, CTX);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.hero.equipped.helm?.uid).toBe('helmB');
    expect(r.hero.equipped.helm?.flags.seen).toBe(true);
    expect(r.hero.bag[1]?.uid).toBe('helmA');
    expect(h.equipped.helm?.uid).toBe('helmA');   // input untouched
  });

  it('a two-hander evicts the off-hand into a free cell', () => {
    const sword = make('sword', 'arming_sword');
    const shield = make('shield', 'heater');
    const maul = make('maul', 'maul');
    const h = heroWith({ equipped: { weapon: sword, offhand: shield }, bag: [maul] });
    const r = equipItem(h, 'maul', undefined, CTX);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.hero.equipped.weapon?.uid).toBe('maul');
    expect(r.hero.equipped.offhand).toBeUndefined();
    expect(r.hero.bag[0]?.uid).toBe('sword');
    expect(r.hero.bag.filter((c) => c?.uid === 'shield')).toHaveLength(1);
    expect(bagFree(r.hero)).toBe(BAG_SIZE - 2);
  });

  it('…and is refused when the bag has no cell for the off-hand', () => {
    const sword = make('sword', 'arming_sword');
    const shield = make('shield', 'heater');
    const maul = make('maul', 'maul');
    const h = heroWith({ equipped: { weapon: sword, offhand: shield }, bag: [maul, ...fill(BAG_SIZE - 1)] });
    const r = equipItem(h, 'maul', undefined, CTX);
    expect(r).toEqual({ ok: false, reason: 'Bag full' });
    // With one free cell it fits again.
    const h2 = heroWith({ equipped: { weapon: sword, offhand: shield }, bag: [maul, ...fill(BAG_SIZE - 2)] });
    expect(equipItem(h2, 'maul', undefined, CTX).ok).toBe(true);
  });

  it('an off-hand under a two-hander is refused', () => {
    const h = heroWith({ bag: [make('shield', 'heater')] });   // the starter greatsword is two-handed
    expect(equipItem(h, 'shield', undefined, CTX)).toEqual({ ok: false, reason: 'A two-handed weapon is equipped' });
  });

  it('rings: the slot asked for, else the empty ring slot, else the weaker ring', () => {
    const r1 = make('r1', 'band', 'rare', 15, ['hale', 'of_cinderward']);
    const r2 = make('r2', 'band');
    const r3 = make('r3', 'signet', 'magic', 8, ['hale']);
    let h = heroWith({ level: 20, bag: [r1, r2, r3] });
    let r = equipItem(h, 'r1', undefined, CTX);
    expect(r.ok && r.hero.equipped.ring1?.uid).toBe('r1');
    h = (r as { hero: HeroDoc }).hero;
    r = equipItem(h, 'r2', undefined, CTX);
    expect(r.ok && r.hero.equipped.ring2?.uid).toBe('r2');
    h = (r as { hero: HeroDoc }).hero;
    r = equipItem(h, 'r3', undefined, CTX);                     // replaces the weaker ring (r2)
    expect(r.ok && r.hero.equipped.ring2?.uid).toBe('r3');
    expect(r.ok && r.hero.equipped.ring1?.uid).toBe('r1');
    r = equipItem(h, 'r3', 'ring1', CTX);                       // explicit slot
    expect(r.ok && r.hero.equipped.ring1?.uid).toBe('r3');
    expect(equipItem(h, 'r3', 'helm', CTX)).toEqual({ ok: false, reason: 'Does not fit that slot' });
  });

  it('level requirement, unknown and worn items', () => {
    const high = make('high', 'greathelm', 'rare', 16, ['hale', 'iron_bound']);
    expect(high.requiredLevel).toBeGreaterThan(5);
    const h = heroWith({ level: 5, bag: [high] });
    expect(equipItem(h, 'high', undefined, CTX)).toEqual({ ok: false, reason: `Requires Lv ${high.requiredLevel}` });
    expect(equipItem(h, 'nope', undefined, CTX)).toEqual({ ok: false, reason: 'Unknown item' });
    expect(equipItem(h, h.equipped.weapon!.uid, undefined, CTX)).toEqual({ ok: false, reason: 'Already equipped' });
  });

  it('equips from recovered: the replaced item goes to the first free cell', () => {
    const rec = make('rec', 'greatsword', 'magic', 5, ['grave_forged']);
    const h = heroWith({ recovered: [rec] });
    const r = equipItem(h, 'rec', undefined, CTX);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.hero.recovered).toEqual([]);
    expect(r.hero.equipped.weapon?.uid).toBe('rec');
    expect(r.hero.bag[0]?.acquired.source).toBe('start');
  });
});

describe('unequip: the weapon slot is never empty', () => {
  it('weapon refused; others go to the bag; refused on a full bag', () => {
    const helm = make('helm', 'kettle_hat');
    const h = heroWith({ equipped: { helm } });
    expect(unequipSlot(h, 'weapon')).toEqual({ ok: false, reason: 'The weapon slot is never empty' });
    const r = unequipSlot(h, 'helm');
    expect(r.ok && r.hero.equipped.helm).toBeUndefined();
    expect(r.ok && r.hero.bag[0]?.uid).toBe('helm');
    expect(unequipSlot(heroWith({ equipped: { helm }, bag: fill(BAG_SIZE) }), 'helm')).toEqual({ ok: false, reason: 'Bag full' });
    expect(unequipSlot(h, 'boots')).toEqual({ ok: false, reason: 'Nothing equipped' });
  });
});

describe('salvage', () => {
  const account = (): AccountDoc => deepFreeze(newAccountDoc());

  it('yields per rarity from the Forge stream, removes the items, records removedUids', () => {
    const items = [make('c1', 'band'), make('m1', 'band', 'magic', 4, ['hale']), make('r1', 'band', 'rare', 9, ['hale', 'of_cinderward'])];
    const h = heroWith({ bag: items });
    const a = account();
    const r = salvageItems(h, a, ['c1', 'm1', 'r1']);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.hero.bag.slice(0, 3)).toEqual([null, null, null]);
    const ash = r.gained.ash;
    expect(ash).toBeGreaterThanOrEqual(SALVAGE.common.ash[0] + SALVAGE.magic.ash[0] + SALVAGE.rare.ash[0]);
    expect(ash).toBeLessThanOrEqual(SALVAGE.common.ash[1] + SALVAGE.magic.ash[1] + SALVAGE.rare.ash[1]);
    expect([1, 2]).toContain(r.gained.embers);
    expect(r.account.wallet).toEqual({ ash, embers: r.gained.embers, tears: 0 });
    expect(r.account.removedUids).toEqual(['c1', 'm1', 'r1']);
    expect(r.account.forgeRng).not.toBe(a.forgeRng);
    // Same Forge state → same yield (deterministic).
    const again = salvageItems(h, a, ['c1', 'm1', 'r1']);
    expect(again.ok && again.gained).toEqual(r.gained);
    expect(a.wallet.ash).toBe(0);
  });

  it('refuses favourites, worn items, unknown uids — all or nothing', () => {
    const fav = { ...make('fav', 'band'), flags: { favourite: true, junk: false, seen: true } };
    const plain = make('plain', 'band');
    const h = heroWith({ bag: [fav, plain] });
    expect(salvageItems(h, account(), ['plain', 'fav'])).toEqual({ ok: false, reason: 'Favourites cannot be salvaged' });
    expect(salvageItems(h, account(), [h.equipped.weapon!.uid])).toEqual({ ok: false, reason: 'The weapon slot is never empty' });
    expect(salvageItems(h, account(), ['nope'])).toEqual({ ok: false, reason: 'Unknown item' });
    expect(salvageItems(h, account(), [])).toEqual({ ok: false, reason: 'Nothing to salvage' });
  });

  it('the removedUids ring keeps the newest 64; socketed glyphs return', () => {
    const many = fill(30, 's');
    let a: AccountDoc = { ...newAccountDoc(), removedUids: Array.from({ length: 60 }, (_, i) => `old${i}`) };
    const socketed = { ...make('sock', 'band'), sockets: { max: 1, glyphs: ['vael' as const], bored: false } };
    const r = salvageItems(heroWith({ bag: [...many, socketed] }), a, [...many.map((i) => i.uid), 'sock']);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    a = r.account;
    expect(a.removedUids).toHaveLength(REMOVED_UIDS_MAX);
    expect(a.removedUids.at(-1)).toBe('sock');
    expect(a.removedUids[0]).toBe('old27');
    expect(a.glyphs).toEqual({ vael: 1 });
  });
});

describe('marks, sort, recovered', () => {
  it('junk and favourite are exclusive; junk is refused on worn items; markSeen ignores unknown uids', () => {
    const it0 = { ...make('m', 'band'), flags: { favourite: false, junk: false, seen: false } };
    const h = heroWith({ bag: [it0] });
    let r = markJunk(h, 'm', true);
    expect(r.ok && r.hero.bag[0]?.flags).toEqual({ favourite: false, junk: true, seen: false });
    r = markFavourite((r as { hero: HeroDoc }).hero, 'm', true);
    expect(r.ok && r.hero.bag[0]?.flags).toEqual({ favourite: true, junk: false, seen: false });
    expect(markJunk(h, h.equipped.weapon!.uid, true)).toEqual({ ok: false, reason: 'Unequip it first' });
    expect(markFavourite(h, h.equipped.weapon!.uid, true).ok).toBe(true);
    const s = markSeen(h, ['m', 'nope']);
    expect(s.ok && s.hero.bag[0]?.flags.seen).toBe(true);
    expect(markJunk(h, 'nope', true)).toEqual({ ok: false, reason: 'Unknown item' });
  });

  it('sort: favourites first, junk last, then rarity, doll slot, item level', () => {
    const junk = { ...make('j', 'band', 'rare', 9, ['hale']), flags: { favourite: false, junk: true, seen: true } };
    const fav = { ...make('f', 'riding_boots'), flags: { favourite: true, junk: false, seen: true } };
    const rare = make('r', 'greathelm', 'rare', 9, ['hale']);
    const magicLow = make('ml', 'band', 'magic', 2, ['hale']);
    const magicHigh = make('mh', 'band', 'magic', 8, ['hale']);
    const magicHelm = make('mhelm', 'kettle_hat', 'magic', 2, ['hale']);
    const h = heroWith({ bag: [junk, magicLow, rare, fav, magicHigh, magicHelm] });
    const r = sortBag(h);
    expect(r.ok && r.hero.bag.slice(0, 7).map((c) => c?.uid ?? null)).toEqual(['f', 'r', 'mhelm', 'mh', 'ml', 'j', null]);
  });

  it('takeRecovered moves one item into the bag (refused when full)', () => {
    const rec = make('rec', 'band');
    const r = takeRecovered(heroWith({ recovered: [rec] }), 'rec');
    expect(r.ok && r.hero.recovered).toEqual([]);
    expect(r.ok && r.hero.bag[0]?.uid).toBe('rec');
    expect(takeRecovered(heroWith({ recovered: [rec], bag: fill(BAG_SIZE) }), 'rec')).toEqual({ ok: false, reason: 'Bag full' });
    expect(takeRecovered(heroWith(), 'nope')).toEqual({ ok: false, reason: 'Unknown item' });
  });
});
