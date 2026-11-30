/**
 * Forge v1 (SPEC §7.9, ITEM_DESIGN §5–§6; M2_PLAN §3.8 C `meta-forge`; ruling R17). Owner: stream C.
 *  - Enhance: the cost table +1…+10 (10 n² Ash, n − 5 Embers from +6; 3 850 Ash + 15 Embers in all), never fails once
 *    affordable, +3 % base damage / armour / implicit per level (A's itemStatLines), refusals, purity;
 *  - Salvage: the yields per rarity on the account Forge stream, the exact quote (never advances the stream);
 *  - ProfileService.actions.enhance: hero first, then the account's debit of the BANKED wallet (R17); refused while saving
 *    fails; a crash between the two keeps the enhance without the debit (never a loss); currency of an open batch (not yet
 *    in a stored hero) cannot be spent; ProfileView.forgeAvailable / enhanceQuote / salvageQuote.
 */
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { createProfileService } from '../src/app/profile/ProfileService';
import { ENHANCE_COSTS, ENHANCE_MAX, ENHANCE_STEP } from '../src/content/items/rules';
import { ENHANCE_DISABLED_TEXT, enhanceCost, enhanceItem, enhanceQuoteOf, forgeActionAvailable, salvageQuoteOf } from '../src/meta/forge';
import { SALVAGE, salvageItems } from '../src/meta/inventory';
import { newAccountDoc, newHeroDoc } from '../src/meta/profile';
import type { AccountDoc, HeroDoc, ItemInstance } from '../src/meta/types';
import { createAccountStore } from '../src/persist/account';
import { createHeroStore } from '../src/persist/hero';
import { MemoryStorage } from '../src/persist/storage';
import { rollItem } from '../src/sim/items/roll';
import { enhancePreview, itemStatLines } from '../src/sim/items/stats';
import type { Rarity } from '../src/sim/items/types';
import { FaultyStorage } from './helpers/faultyStorage';
import { sampleInc2Item } from './fixtures/items/sampleInc2';

const roll = (uid: string, rarity: Rarity, baseId: string, seed = 1): ItemInstance =>
  rollItem(new Rng(seed), { uid, rarity, itemLevel: 6, source: 'kill', areaId: 'ossuary', areaLevel: 4, heroLevel: 6, playSec: 0, baseId, pool: 'inc2' });

function heroWith(items: ItemInstance[], worn: Partial<HeroDoc['equipped']> = {}): HeroDoc {
  const h = newHeroDoc('forge-hero', 1, 0);
  const bag = h.bag.slice();
  items.forEach((it, i) => { bag[i] = it; });
  return { ...h, level: 20, equipped: { ...h.equipped, ...worn }, bag };
}
const rich = (ash = 1e6, embers = 1e4): AccountDoc => ({ ...newAccountDoc(), wallet: { ash, embers, tears: 0 } });

describe('Enhance (SPEC §7.9)', () => {
  it('the cost table +1…+10: 10 n² Ash, n − 5 Embers from +6; 3 850 Ash + 15 Embers from +0 to +10', () => {
    const table = Array.from({ length: ENHANCE_MAX }, (_, k) => enhanceCost(k + 1));
    expect(table).toEqual([
      { ash: 10, embers: 0 }, { ash: 40, embers: 0 }, { ash: 90, embers: 0 }, { ash: 160, embers: 0 }, { ash: 250, embers: 0 },
      { ash: 360, embers: 1 }, { ash: 490, embers: 2 }, { ash: 640, embers: 3 }, { ash: 810, embers: 4 }, { ash: 1000, embers: 5 },
    ]);
    expect(table).toEqual(ENHANCE_COSTS.map((c) => ({ ...c })));
    const total = { ash: 0, embers: 0 };
    for (const c of table) { total.ash += c!.ash; total.embers += c!.embers; }
    expect(total).toEqual({ ash: 3850, embers: 15 });
  });

  it('never fails once affordable: +0 → +10 on a worn weapon, a bag armour, a ring and a shield; the wallet pays exactly; +10 refuses', () => {
    const items = [roll('fbag0000000001', 'rare', 'studded_jack'), roll('fbag0000000002', 'magic', 'band', 3), sampleInc2Item('heater')];
    let hero = heroWith(items);
    let account = rich(3850 * 4, 15 * 4);
    for (const uid of [hero.equipped.weapon!.uid, ...items.map((i) => i.uid)]) {
      for (let n = 1; n <= ENHANCE_MAX; n++) {
        const before = account.wallet;
        const r = enhanceItem(hero, account, uid);
        expect(r.ok, `${uid} +${n}`).toBe(true);
        if (!r.ok) return;
        expect(r.cost).toEqual(enhanceCost(n));
        expect(r.account.wallet).toEqual({ ash: before.ash - r.cost.ash, embers: before.embers - r.cost.embers, tears: 0 });
        hero = r.hero;
        account = r.account;
      }
      expect(enhanceItem(hero, account, uid)).toEqual({ ok: false, reason: 'Already +10' });
    }
    expect(account.wallet).toEqual({ ash: 0, embers: 0, tears: 0 });
    // Same uid, same slot / cell, only `enhance` changed.
    expect(hero.equipped.weapon).toMatchObject({ enhance: 10, uid: heroWith([]).equipped.weapon!.uid });
    expect(hero.bag.slice(0, 3).map((i) => [i!.uid, i!.enhance])).toEqual(items.map((i) => [i.uid, 10]));
  });

  it('+3 % base damage, armour and implicits per level (A\'s itemStatLines; affix lines untouched)', () => {
    const sword = newHeroDoc('h', 1, 0).equipped.weapon!;
    const jack = roll('fjack000000001', 'common', 'studded_jack');
    const heater = sampleInc2Item('heater');
    const w0 = itemStatLines(sword).weapon!;
    const a0 = itemStatLines(jack).armour!;
    const h0 = itemStatLines(heater);
    for (let n = 1; n <= ENHANCE_MAX; n++) {
      const k = 1 + ENHANCE_STEP * n;
      const w = itemStatLines({ ...sword, enhance: n }).weapon!;
      expect(Math.abs((w.min + w.max) / 2 - ((w0.min + w0.max) / 2) * k), `weapon +${n}`).toBeLessThanOrEqual(0.1);
      expect(Math.abs(itemStatLines({ ...jack, enhance: n }).armour! - a0 * k), `armour +${n}`).toBeLessThanOrEqual(0.1);
      const h = itemStatLines({ ...heater, enhance: n });
      expect(h.lines.filter((l) => l.kind === 'affix')).toEqual(h0.lines.filter((l) => l.kind === 'affix'));
      for (const [i, l] of h.lines.entries()) if (l.kind === 'implicit') expect(Math.abs(l.value - h0.lines[i].value * k)).toBeLessThanOrEqual(0.01);
    }
    expect(ENHANCE_STEP).toBe(0.03);
    // The quote's `after` is what enhancePreview compares (before / after exact).
    const q = enhanceQuoteOf(heroWith([jack]), rich().wallet, jack.uid, 'ok')!;
    expect(enhancePreview(jack)!.after).toEqual(itemStatLines(q.after!));
  });

  it('refusals: unknown, recovered ("Take it first"), veiled, unknown base, not affordable; inputs never mutated', () => {
    const veiled = { ...roll('fveil000000001', 'rare', 'band'), veiled: true };
    const relic = { ...roll('frelic00000001', 'rare', 'band'), baseId: 'no_such_base' };
    const rec = roll('frec0000000001', 'magic', 'band');
    const hero = { ...heroWith([veiled, relic]), recovered: [rec] };
    const snapshot = JSON.stringify(hero);
    const acc = rich();
    expect(enhanceItem(hero, acc, 'nope')).toEqual({ ok: false, reason: 'Unknown item' });
    expect(enhanceItem(hero, acc, rec.uid)).toEqual({ ok: false, reason: 'Take it first' });
    expect(enhanceItem(hero, acc, veiled.uid)).toEqual({ ok: false, reason: 'Reveal it first' });
    expect(enhanceItem(hero, acc, relic.uid)).toEqual({ ok: false, reason: 'Unknown item' });
    expect(enhanceItem(hero, rich(9), hero.equipped.weapon!.uid)).toEqual({ ok: false, reason: 'Need 10 Grave Ash' });
    expect(enhanceItem({ ...hero, equipped: { weapon: { ...hero.equipped.weapon!, enhance: 5 } } }, rich(360, 0), hero.equipped.weapon!.uid)).toEqual({ ok: false, reason: 'Need 1 Oath Embers' });
    expect(JSON.stringify(hero)).toBe(snapshot);
    // Quotes: null for unknown / recovered; blocked text for the rest; saving failing blocks everything.
    expect(enhanceQuoteOf(hero, acc.wallet, rec.uid, 'ok')).toBeNull();
    expect(enhanceQuoteOf(hero, acc.wallet, veiled.uid, 'ok')?.blocked).toBe('Reveal it first');
    expect(enhanceQuoteOf(hero, acc.wallet, hero.equipped.weapon!.uid, 'failing')?.blocked).toBe(ENHANCE_DISABLED_TEXT);
    expect(enhanceQuoteOf({ ...hero, equipped: { weapon: { ...hero.equipped.weapon!, enhance: 10 } } }, acc.wallet, hero.equipped.weapon!.uid, 'ok'))
      .toMatchObject({ from: 10, to: 10, blocked: 'Already +10', after: null, affordable: false });
  });
});

describe('Salvage on the account Forge stream (ITEM_DESIGN §5, SPEC §4.9)', () => {
  it('yields per rarity within their ranges; the same stream gives the same yields; the stream advances', () => {
    const rarities: Rarity[] = ['common', 'magic', 'rare'];
    for (const rarity of rarities) {
      const items = Array.from({ length: 40 }, (_, i) => roll(`fsal${rarity.slice(0, 2)}${String(i).padStart(8, '0')}`, rarity, 'band', i + 1));
      const hero = heroWith(items);
      const seen = { ashMin: Infinity, ashMax: -Infinity, embers: new Set<number>() };
      let acc = rich(0, 0);
      for (const it of items) {
        const r = salvageItems(hero, acc, [it.uid]);
        expect(r.ok).toBe(true);
        if (!r.ok) return;
        seen.ashMin = Math.min(seen.ashMin, r.gained.ash);
        seen.ashMax = Math.max(seen.ashMax, r.gained.ash);
        seen.embers.add(r.gained.embers);
        expect(r.account.forgeRng).not.toBe(acc.forgeRng);
        acc = { ...acc, forgeRng: r.account.forgeRng };
      }
      const y = SALVAGE[rarity];
      expect(seen.ashMin).toBeGreaterThanOrEqual(y.ash[0]);
      expect(seen.ashMax).toBeLessThanOrEqual(y.ash[1]);
      expect(seen.ashMax).toBeGreaterThan(seen.ashMin);
      expect([...seen.embers].sort()).toEqual(rarity === 'rare' ? [1, 2] : [0]);
    }
    const a = salvageItems(heroWith([roll('fdet0000000001', 'rare', 'band')]), rich(0, 0), ['fdet0000000001']);
    const b = salvageItems(heroWith([roll('fdet0000000001', 'rare', 'band')]), rich(0, 0), ['fdet0000000001']);
    expect(a).toEqual(b);
  });

  it('the quote is exact and never advances the stream: salvage(quote.uids) gains exactly quote.gain', () => {
    const items = [roll('fq000000000001', 'common', 'band'), roll('fq000000000002', 'rare', 'band', 2), { ...roll('fq000000000003', 'magic', 'band', 3), flags: { favourite: true, junk: false, seen: true } }];
    const hero = { ...heroWith(items), recovered: [roll('fq000000000004', 'magic', 'band', 4)] };
    const acc = rich(5, 0);
    const q = salvageQuoteOf(hero, acc, [...items.map((i) => i.uid), 'fq000000000004', hero.equipped.weapon!.uid, 'gone'], 'ok');
    expect(q.uids).toEqual(['fq000000000001', 'fq000000000002']);
    expect(q.refused).toEqual([
      { uid: 'fq000000000003', reason: 'Favourite' }, { uid: 'fq000000000004', reason: 'Take it first' },
      { uid: hero.equipped.weapon!.uid, reason: 'The weapon slot is never empty' }, { uid: 'gone', reason: 'Not in the bag' },
    ]);
    const r = salvageItems(hero, acc, q.uids);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(q.gain).toEqual(Object.fromEntries(Object.entries(r.gained).filter(([, n]) => n > 0)));
    expect(acc.forgeRng).toBe(rich().forgeRng);
    expect(salvageQuoteOf(hero, acc, q.uids, 'failing').blocked).toMatch(/Saving is failing/);
  });

  it('forgeActionAvailable: a salvageable bag item, or an affordable Enhance', () => {
    const fav = { ...roll('ffav0000000001', 'rare', 'band'), flags: { favourite: true, junk: false, seen: true } };
    expect(forgeActionAvailable(heroWith([]), rich(9, 0).wallet)).toBe(false);
    expect(forgeActionAvailable(heroWith([fav]), rich(9, 0).wallet)).toBe(false);
    expect(forgeActionAvailable(heroWith([fav]), rich(10, 0).wallet)).toBe(true);
    expect(forgeActionAvailable(heroWith([roll('fsv00000000001', 'common', 'band')]), rich(0, 0).wallet)).toBe(true);
  });
});

describe('ProfileService.actions.enhance (R17)', () => {
  /** A stored profile with `ash` banked and a bag item. */
  function profile(storage: FaultyStorage | MemoryStorage, ash: number) {
    const p = createProfileService({ storage, now: () => 1, clock: () => 0, seed: () => 5 });
    p.load();
    p.beginRun('courtyard');
    p.lootSink().addCurrency('ash', ash);
    p.lootSink().tryTakeItem(roll('fps00000000001', 'rare', 'studded_jack'));
    expect(p.savePoint('runEnd')).toBe(true);
    return p;
  }

  it('hero first (the enhanced item), then the account (the debit of the banked wallet); the view follows', () => {
    const s = new FaultyStorage();
    const p = profile(s, 120);
    const weapon = p.view().equipped.weapon!;
    const loadout = p.view().loadoutVersion;
    expect(p.view().enhanceQuote!(weapon.uid)).toMatchObject({ from: 0, to: 1, affordable: true, blocked: null });
    const n = s.writes;
    expect(p.actions.enhance(weapon.uid)).toEqual({ ok: true });
    expect(s.writtenKeys().slice(n).map((k) => k.split('.')[1])).toEqual(['hero', 'account']);
    expect(p.view().equipped.weapon!.enhance).toBe(1);
    expect(p.view().wallet.ash).toBe(110);
    expect(p.view().loadoutVersion).toBeGreaterThan(loadout);
    expect(p.heroSpec(null).equipped.weapon!.enhance).toBe(1);
    expect(p.actions.enhance('fps00000000001')).toEqual({ ok: true });
    expect(p.view().wallet.ash).toBe(100);
    const q = createProfileService({ storage: s, seed: () => 5 });
    q.load();
    expect([q.view().equipped.weapon!.enhance, q.view().bag.find((i) => i?.uid === 'fps00000000001')!.enhance, q.view().wallet.ash]).toEqual([1, 1, 100]);
  });

  it('refused while saving fails; a crash between the two writes keeps the enhance without the debit (never a loss)', () => {
    const s = new FaultyStorage();
    const p = profile(s, 50);
    const weapon = p.view().equipped.weapon!;
    s.plan = { failKeys: /^hc\.account/ };
    expect(p.actions.enhance(weapon.uid)).toEqual({ ok: true });
    expect(p.saveHealth).toBe('failing');
    expect(p.actions.enhance(weapon.uid)).toEqual({ ok: false, reason: ENHANCE_DISABLED_TEXT });
    expect(p.view().enhanceQuote!(weapon.uid)?.blocked).toBe(ENHANCE_DISABLED_TEXT);
    // The app dies now: the stored hero has +1, the stored account still has 50 Ash.
    const q = createProfileService({ storage: (s.plan = {}, s), seed: () => 5 });
    q.load();
    expect([q.view().equipped.weapon!.enhance, q.view().wallet.ash]).toEqual([1, 50]);
    // A refused hero write: nothing changes (rolled back), the wallet untouched.
    const t = new FaultyStorage();
    const r = profile(t, 50);
    t.plan = { failKeys: /^hc\.hero/ };
    expect(r.actions.enhance(r.view().equipped.weapon!.uid).ok).toBe(false);
    expect([r.view().equipped.weapon!.enhance, r.view().wallet.ash]).toEqual([0, 50]);
    t.plan = {};
    const u = createProfileService({ storage: t, seed: () => 5 });
    u.load();
    expect([u.view().equipped.weapon!.enhance, u.view().wallet.ash]).toEqual([0, 50]);
  });

  it('only the banked wallet is spent: currency of an open batch (not yet in a stored hero) is visible but not spendable', () => {
    const s = new MemoryStorage();
    const p = profile(s, 5);
    p.beginRun('courtyard');
    p.lootSink().addCurrency('ash', 20);
    expect(p.view().wallet.ash).toBe(25);
    const weapon = p.view().equipped.weapon!.uid;
    expect(p.view().enhanceQuote!(weapon)).toMatchObject({ affordable: false, blocked: 'Need 10 Grave Ash' });
    expect(p.actions.enhance(weapon)).toEqual({ ok: false, reason: 'Need 10 Grave Ash' });
    // Once a hero write sealed the batch, it is spendable (banked by the enhance's own account write).
    p.savePoint('menu');
    expect(p.actions.enhance(weapon)).toEqual({ ok: true });
    expect(p.view().wallet.ash).toBe(15);
    expect(createAccountStore({ storage: s }).load()?.wallet.ash).toBe(15);
    expect(createHeroStore(p.view().heroId, { storage: s }).load()?.unbanked).toEqual([]);
  });

  it('ProfileView: forgeAvailable and the quotes follow the profile', () => {
    const s = new MemoryStorage();
    const p = profile(s, 0);
    expect(p.view().forgeAvailable).toBe(true);   // the Rare jacket can be salvaged
    p.actions.favourite('fps00000000001', true);
    expect(p.view().forgeAvailable).toBe(false);
    const q = p.view().salvageQuote!(['fps00000000001']);
    expect(q).toMatchObject({ uids: [], blocked: 'Nothing to salvage', refused: [{ uid: 'fps00000000001', reason: 'Favourite' }] });
  });
});
