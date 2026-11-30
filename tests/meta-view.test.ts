/**
 * ProfileView (SPEC §2.4, §7.4; C): the hero card, compare (slot, replaces, deltas from the same functions as
 * isInterestingRare, verdict thresholds ±3 %, blocked text from A's planEquip) and markers, the visible wallet
 * (banked + unbanked), and the compare cache across views of one loadout version.
 */
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { newAccountDoc, newHeroDoc } from '../src/meta/profile';
import type { HeroDoc } from '../src/meta/types';
import { CompareCache, buildProfileView, verdictOf } from '../src/meta/view';
import { heroSheet } from '../src/sim/items/estimate';
import { compareDeltas } from '../src/sim/items/interesting';
import { rollItem } from '../src/sim/items/roll';
import type { ItemInstance, Rarity } from '../src/sim/items/types';

const make = (uid: string, baseId: string, rarity: Rarity, ilvl: number, families: string[] = [], seen = true): ItemInstance => {
  const it = rollItem(new Rng(4), { uid, rarity, itemLevel: ilvl, source: 'kill', areaId: 'courtyard', areaLevel: 3, heroLevel: 20, playSec: 0, baseId, affixFamilies: families, pool: 'inc4' });
  return { ...it, flags: { ...it.flags, seen } };
};

function hero(bag: ItemInstance[], level = 6): HeroDoc {
  const h = newHeroDoc('mv', 5, 0);
  const cells = h.bag.slice();
  bag.forEach((it, i) => { cells[i] = it; });
  return { ...h, level, xp: 40, bag: cells };
}

const view = (h: HeroDoc, cache?: CompareCache, loadoutVersion = 1) =>
  buildProfileView({ hero: h, account: { ...newAccountDoc(), wallet: { ash: 10, embers: 1, tears: 0 } }, saveHealth: 'ok', isDebug: false, loadoutVersion, areaLevel: 3, cache });

describe('ProfileView', () => {
  it('hero card from heroSheet; equipped / bag snapshots', () => {
    const h = hero([]);
    const v = view(h);
    const sheet = heroSheet(6, h.equipped, 3);
    expect(v.hero).toEqual({ level: 6, xp: 40, xpToNext: 390, strike: sheet.strike, toughness: sheet.toughness, life: sheet.life, armour: sheet.armour });
    expect(v.bag).toHaveLength(40);
    expect(Object.isFrozen(v)).toBe(true);
    expect(v.stash).toBeNull();
    expect(v.journal).toBeNull();
  });

  it('compare: an upgrade into an empty slot (against the baseline), the deltas of isInterestingRare', () => {
    const helm = make('helm', 'greathelm', 'rare', 8, ['hale', 'iron_bound'], false);
    const h = hero([helm]);
    const v = view(h);
    const c = v.compare('helm')!;
    expect(c).toMatchObject({ uid: 'helm', slot: 'helm', replaces: [], verdict: 'upgrade', unequips: null, blocked: null });
    const d = compareDeltas(helm, 'helm', { level: 6, equipped: h.equipped, areaLevel: 3 });
    expect([c.strikeDelta, c.toughnessDelta]).toEqual([d.strike, d.toughness]);
    expect(v.markers('helm')).toEqual({ compare: 'upgrade', unseen: true, levelUnmet: false, junk: false, favourite: false });
  });

  it('compare: blocked by level, replaces the worn item, null for worn and unknown uids', () => {
    const high = make('high', 'greathelm', 'rare', 16, ['hale', 'iron_bound']);
    const sword = make('sword', 'greatsword', 'magic', 5, ['grave_forged']);
    const h = hero([high, sword]);
    const v = view(h);
    expect(v.compare('high')?.blocked).toBe(`Requires Lv ${high.requiredLevel}`);
    expect(v.markers('high')?.levelUnmet).toBe(true);
    expect(v.compare('sword')?.replaces.map((i) => i.uid)).toEqual([h.equipped.weapon!.uid]);
    expect(v.compare(h.equipped.weapon!.uid)).toBeNull();
    expect(v.markers(h.equipped.weapon!.uid)).toMatchObject({ compare: null, unseen: false });
    expect(v.compare('nope')).toBeNull();
    expect(v.markers('nope')).toBeNull();
  });

  it('an off-hand under the worn two-hander: refused, never ▲ (verdict same, no marker), deltas kept; beside a one-hander it compares normally (Inc 2 W0 review fix)', () => {
    const heater = make('heater', 'heater', 'magic', 5, ['hale', 'iron_bound'], false);
    const h = hero([heater]);
    expect(h.equipped.weapon?.baseId).toBe('greatsword');       // the starter kit: a two-hander, the off-hand empty
    const v = view(h);
    const c = v.compare('heater')!;
    expect(c).toMatchObject({ slot: 'offhand', replaces: [], verdict: 'same', blocked: 'A two-handed weapon is equipped' });
    const d = compareDeltas(heater, 'offhand', { level: 6, equipped: h.equipped, areaLevel: 3 });
    expect([c.strikeDelta, c.toughnessDelta]).toEqual([d.strike, d.toughness]);
    expect(verdictOf(c.strikeDelta, c.toughnessDelta)).toBe('upgrade');   // what the old rule showed: ▲ on a refused item
    expect(v.markers('heater')).toEqual({ compare: null, unseen: true, levelUnmet: false, junk: false, favourite: false });
    const oneHand = view({ ...h, equipped: { ...h.equipped, weapon: make('arming', 'arming_sword', 'common', 1) } });
    const oc = oneHand.compare('heater')!;
    expect(oc.blocked).toBeNull();
    expect(oc.verdict).toBe(verdictOf(oc.strikeDelta, oc.toughnessDelta));
  });

  it('rings: the slot asked for, else the weaker ring', () => {
    const worn = make('worn', 'band', 'rare', 6, ['hale', 'of_cinderward']);
    const cand = make('cand', 'band', 'magic', 6, ['hale']);
    const h: HeroDoc = { ...hero([cand]), equipped: { ...newHeroDoc('mv', 5, 0).equipped, ring1: worn } };
    const v = view(h);
    expect(v.compare('cand')?.slot).toBe('ring2');           // the empty ring slot is the weaker ring
    expect(v.compare('cand', 'ring1')?.slot).toBe('ring1');
    expect(v.compare('cand', 'ring1')?.replaces.map((i) => i.uid)).toEqual(['worn']);
    expect(v.compare('cand', 'helm')?.slot).toBe('ring2');   // a slot it cannot take is ignored
  });

  it('verdict thresholds (±3 %)', () => {
    expect(verdictOf(0.03, 0)).toBe('upgrade');
    expect(verdictOf(0.05, -0.029)).toBe('upgrade');
    expect(verdictOf(0.05, -0.03)).toBe('mixed');
    expect(verdictOf(0.01, -0.04)).toBe('downgrade');
    expect(verdictOf(0.02, -0.02)).toBe('same');
  });

  it('the visible wallet counts unbanked batches the account has not banked', () => {
    const h = { ...hero([]), unbanked: [{ seq: 2, currency: { ash: 5 }, glyphs: { vael: 1 } }] };
    const v = buildProfileView({ hero: h, account: { ...newAccountDoc(), wallet: { ash: 10, embers: 0, tears: 0 }, banked: { mv: 1 } }, saveHealth: 'failing', isDebug: true, loadoutVersion: 1, areaLevel: 3 });
    expect(v.wallet).toEqual({ ash: 15, embers: 0, tears: 0 });
    expect(v.glyphs).toEqual({ vael: 1 });
    expect(v.saveHealth).toBe('failing');
    expect(v.isDebug).toBe(true);
    const banked = buildProfileView({ hero: h, account: { ...newAccountDoc(), wallet: { ash: 15, embers: 0, tears: 0 }, banked: { mv: 2 } }, saveHealth: 'ok', isDebug: false, loadoutVersion: 1, areaLevel: 3 });
    expect(banked.wallet.ash).toBe(15);
  });

  it('the compare cache is shared by views of one loadout version and reset by the next', () => {
    const helm = make('helm', 'greathelm', 'rare', 8, ['hale', 'iron_bound']);
    const h = hero([helm]);
    const cache = new CompareCache();
    const a = view(h, cache, 3).compare('helm');
    expect(view(h, cache, 3).compare('helm')).toBe(a);
    expect(cache.size).toBe(1);
    const b = view(h, cache, 4).compare('helm');
    expect(b).not.toBe(a);
    expect(b).toEqual(a);
  });
});
