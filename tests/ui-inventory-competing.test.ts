/**
 * C7 decision (b), "two competing upgrades" (SPEC §9 r2; QA Q12): the game never logged kind 'competing' while the loot
 * harness's C7 proxy counted it. Now equipping a bag item while another Magic+ bag item for the same slot, found on
 * the same Ossuary Descent floor (within one floor's play time), also beats the worn item logs
 * {kind:'competing', action:'equip', uid, otherUid} once per pair; a later Salvage (or Junk all) of the other logs
 * action 'salvage'. When the equip's own compare is mixed, the 'mixed' decision is logged instead (one decision per
 * action). Pure rule in ui/items/competing.ts; the screen is driven through its real DOM (tests/helpers/fakeDom.ts).
 * M2Telemetry's C7 per-floor count takes every decision kind, 'competing' included (tests/telemetry-rooms.test.ts).
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { Rng, hash32, hashString64 } from '../src/core/rng';
import type { CompareModel, ProfileView } from '../src/meta/types';
import { droppableBases, rollItem } from '../src/sim/items/roll';
import type { EquipSlot, ItemInstance, Rarity } from '../src/sim/items/types';
import {
  beatsWorn, COMPETING_FLOOR_WINDOW_SEC, competingFind, competingText, floorUpgrade, pairKey, replacedCompetitor, sameFloorFinds,
} from '../src/ui/items/competing';
import { IconHub } from '../src/ui/items/icons';
import { InventoryScreen, type InventoryHost } from '../src/ui/screens/InventoryScreen';
import type { DecisionLog, InventoryActions, OpResult, UiMetric } from '../src/ui/types';
import { ARM_GUARD_MS } from '../src/ui/widgets/armed';
import { fakeWindow, installFakeDocument, type FakeEl } from './helpers/fakeDom';

let restoreDoc: () => void;
beforeAll(() => { restoreDoc = installFakeDocument(); });
afterAll(() => restoreDoc());

// ───────────────────────────── fixtures ─────────────────────────────

interface Find { key: string; slot?: 'helm' | 'gloves' | 'ring'; rarity?: Rarity; area?: 'ossuary' | 'courtyard'; descent?: number; floor?: number; playSec?: number }

function find(f: Find): ItemInstance {
  const base = droppableBases('inc2', [f.slot ?? 'helm'])[0];
  const area = f.area ?? 'ossuary';
  const it = rollItem(new Rng(hash32(0xC0E7, f.key.length)), {
    uid: hashString64(`competing:${f.key}`), rarity: f.rarity ?? 'magic', itemLevel: 4, source: 'kill',
    areaId: area, areaLevel: 3, heroLevel: 6, playSec: f.playSec ?? 300, baseId: base.id,
    ...(area === 'ossuary' ? { descent: f.descent ?? 1, floor: f.floor ?? 2 } : {}),
  });
  return { ...it, flags: { ...it.flags, seen: true } };
}

const worn = find({ key: 'worn', area: 'courtyard', rarity: 'common' });

/** A view whose compare returns the given deltas per uid (against the worn helm), recomputed per call. */
function makeView(bag: (ItemInstance | null)[], equipped: Partial<Record<EquipSlot, ItemInstance>>, deltas: Record<string, [number, number]>, blocked: Record<string, string> = {}): ProfileView {
  const compare = (uid: string, slot?: EquipSlot): CompareModel | null => {
    const it = bag.find((c) => c?.uid === uid);
    if (!it) return null;
    const [s, t] = deltas[uid] ?? [0, 0];
    const sl: EquipSlot = slot ?? 'helm';
    const replaces = equipped[sl] ? [equipped[sl]!] : [];
    const verdict = s >= 0.03 && t >= -0.03 ? 'upgrade' : s > 0 && t < 0 ? 'mixed' : 'downgrade';
    return { uid, slot: sl, replaces, strikeDelta: s, toughnessDelta: t, verdict, unequips: null, blocked: blocked[uid] ?? null };
  };
  return {
    heroId: 'h', hero: { level: 6, xp: 10, xpToNext: 300, strike: 30, toughness: 200, life: 180, armour: 40 },
    equipped, bag, recovered: [], wallet: { ash: 3, embers: 0, tears: 0 }, glyphs: {}, stash: null, journal: null,
    saveHealth: 'ok', loadoutVersion: 1, isDebug: false, compare,
    markers: (uid) => { const it = bag.find((c) => c?.uid === uid); return it ? { compare: 'upgrade', unseen: false, levelUnmet: false, junk: it.flags.junk, favourite: false } : null; },
  };
}

// ───────────────────────────── the pure rule ─────────────────────────────

describe('competing finds: the rule (items/competing.ts)', () => {
  it('same Ossuary Descent and floor within one floor of play time; never the courtyard', () => {
    const a = find({ key: 'a', playSec: 300 });
    expect(sameFloorFinds(a, find({ key: 'b', playSec: 500 }))).toBe(true);
    expect(sameFloorFinds(a, find({ key: 'b', playSec: 300 + COMPETING_FLOOR_WINDOW_SEC }))).toBe(true);
    expect(sameFloorFinds(a, find({ key: 'b', playSec: 301 + COMPETING_FLOOR_WINDOW_SEC }))).toBe(false); // another run
    expect(sameFloorFinds(a, find({ key: 'b', floor: 3 }))).toBe(false);
    expect(sameFloorFinds(a, find({ key: 'b', descent: 2 }))).toBe(false);
    expect(sameFloorFinds(a, find({ key: 'b', area: 'courtyard' }))).toBe(false);
    expect(sameFloorFinds(find({ key: 'c', area: 'courtyard' }), find({ key: 'd', area: 'courtyard' }))).toBe(false);
  });

  it('"beats the worn item" is the harness test: Strike + Toughness > 0, not blocked', () => {
    expect(beatsWorn({ strikeDelta: 0.05, toughnessDelta: -0.02, blocked: null })).toBe(true);
    expect(beatsWorn({ strikeDelta: 0.01, toughnessDelta: -0.02, blocked: null })).toBe(false);
    expect(beatsWorn({ strikeDelta: 0.05, toughnessDelta: 0, blocked: 'Requires Lv 9' })).toBe(false);
    expect(beatsWorn(null)).toBe(false);
  });

  it('picks the strongest other Magic+ bag item for the slot that also beats the worn one', () => {
    const a = find({ key: 'a' }), b = find({ key: 'bb' }), c = find({ key: 'ccc' });
    const common = find({ key: 'dddd', rarity: 'common' }), gloves = find({ key: 'eeeee', slot: 'gloves' });
    const far = find({ key: 'ffffff', floor: 1 }), weak = find({ key: 'ggggggg' }), lv = find({ key: 'hhhhhhhh' });
    const v = makeView([a, b, c, common, gloves, far, weak, lv], { helm: worn }, {
      [a.uid]: [0.05, 0.01], [b.uid]: [0.04, 0.01], [c.uid]: [0.08, 0.02], [common.uid]: [0.5, 0.5], [gloves.uid]: [0.5, 0.5],
      [far.uid]: [0.5, 0.5], [weak.uid]: [-0.01, 0], [lv.uid]: [0.9, 0.9],
    }, { [lv.uid]: 'Requires Lv 9' });
    const got = competingFind(v, a, v.compare(a.uid, 'helm')!);
    expect(got?.other.uid).toBe(c.uid);
    // A Common being equipped, or one that does not beat the worn item, never competes.
    expect(competingFind(v, common, v.compare(common.uid, 'helm')!)).toBeNull();
    expect(competingFind(v, weak, v.compare(weak.uid, 'helm')!)).toBeNull();
    // Alone on its floor: nothing.
    expect(competingFind(makeView([a, far], { helm: worn }, { [a.uid]: [0.05, 0], [far.uid]: [0.05, 0] }), a, v.compare(a.uid, 'helm')!)).toBeNull();
    expect(pairKey(a.uid, c.uid)).toBe(pairKey(c.uid, a.uid));
    expect(competingText('equip', a, c)).toMatch(/^equipped Magic .+ over Magic .+: two upgrades from Descent I, floor 2$/);
  });
});

// ───────────────────────────── through the InventoryScreen ─────────────────────────────

function rig(initialBag: ItemInstance[], deltas: Record<string, [number, number]>) {
  let bag: (ItemInstance | null)[] = [...initialBag];
  let equipped: Partial<Record<EquipSlot, ItemInstance>> = { helm: worn };
  let view = makeView(bag, equipped, deltas);
  const refresh = (): void => { view = makeView(bag, equipped, deltas); };
  const metrics: UiMetric[] = [];
  const ok = (): OpResult => ({ ok: true });
  const actions = {
    equip: (uid: string): OpResult => {
      const it = bag.find((c) => c?.uid === uid)!;
      const was = equipped.helm ?? null;
      bag = bag.map((c) => (c?.uid === uid ? was : c));
      equipped = { ...equipped, helm: it };
      refresh();
      return { ok: true };
    },
    unequip: (): OpResult => {
      const was = equipped.helm!;
      const i = bag.findIndex((c) => c === null);
      if (i >= 0) bag[i] = was; else bag.push(was);
      equipped = { ...equipped, helm: undefined };
      refresh();
      return { ok: true };
    },
    salvage: (uids: readonly string[]): OpResult => { bag = bag.map((c) => (c && uids.includes(c.uid) ? null : c)); refresh(); return { ok: true }; },
    markJunk: (uid: string, on: boolean): OpResult => { bag = bag.map((c) => (c?.uid === uid ? { ...c, flags: { ...c.flags, junk: on } } : c)); refresh(); return { ok: true }; },
    markSeen: ok, favourite: ok, sort: ok, takeRecovered: ok, enhance: ok, socket: ok, unsocket: ok, seal: ok, toStash: ok, toBag: ok,
  } as unknown as InventoryActions;
  const win = fakeWindow();
  const host: InventoryHost = {
    view: () => view, actions, close: () => {}, metric: (m) => metrics.push(m), playSec: () => 420, icons: new IconHub(win), leftHanded: () => false,
  };
  const screen = new InventoryScreen(host, win);
  screen.prepare('pause');
  screen.setOpen(true);
  const root = screen.el as unknown as FakeEl;
  const byM = (m: string): FakeEl => root.all().find((e) => e.dataset.m === m)!;
  const select = (uid: string): void => {
    for (const cell of root.all().filter((e) => e.classList.contains('hc-cell'))) {
      cell.fire('click');
      if (screen.selectedUid === uid) return;
    }
    throw new Error(`no cell selects ${uid}`);
  };
  /** A deliberate two-press, past the 400 ms double-tap guard (fake timers). */
  const twoPress = (el: FakeEl): void => {
    el.fire('click');
    vi.advanceTimersByTime(ARM_GUARD_MS + 50);
    el.fire('click');
  };
  const decisions = (): DecisionLog[] => metrics.flatMap((m) => (m.kind === 'decision' ? [m.decision] : []));
  return {
    screen, root, metrics, decisions, byM, select, twoPress,
    equip: (uid: string): void => { select(uid); byM('equip').fire('click'); },
    unequipHelm: (): void => { actions.unequip('helm'); screen.prepare('pause'); },
    /** A later drop: into the first free cell, then the bag is opened again. */
    give: (it: ItemInstance): void => {
      const i = bag.findIndex((c) => c === null);
      if (i >= 0) bag[i] = it; else bag.push(it);
      refresh();
      screen.prepare('pause');
    },
    wornHelm: (): ItemInstance | undefined => equipped.helm,
  };
}

describe('the InventoryScreen logs C7 (b) competing upgrades', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });
  const a = find({ key: 'a', playSec: 300 });
  const b = find({ key: 'bb', playSec: 420 });
  const clear: Record<string, [number, number]> = { [a.uid]: [0.06, 0.01], [b.uid]: [0.04, 0.02] };

  it('equip A while B (same floor, also an upgrade) waits in the bag: one competing/equip, once per pair', () => {
    const r = rig([a, b], clear);
    r.equip(a.uid);
    expect(r.decisions()).toEqual([expect.objectContaining({
      kind: 'competing', action: 'equip', uid: a.uid, otherUid: b.uid, slot: 'helm', strikeDelta: 0.06, toughnessDelta: 0.01, at: 420,
    })]);
    expect(r.decisions()[0].text).toMatch(/^equipped Magic .+ over Magic .+: two upgrades from Descent I, floor 2$/);
    // Unequip A and equip it again: the pair was already logged.
    r.unequipHelm();
    r.equip(a.uid);
    expect(r.decisions().filter((d) => d.kind === 'competing' && d.action === 'equip')).toHaveLength(1);
  });

  it('salvaging the other item afterwards logs competing/salvage once', () => {
    const r = rig([a, b], clear);
    r.equip(a.uid);
    r.select(b.uid);
    r.twoPress(r.byM('salvage'));
    const sal = r.decisions().filter((d) => d.action === 'salvage');
    expect(sal).toEqual([expect.objectContaining({ kind: 'competing', action: 'salvage', uid: b.uid, otherUid: a.uid, slot: 'helm' })]);
    expect(sal[0].text).toMatch(/^salvaged Magic .+ after equipping Magic .+/);
  });

  it('Junk all that salvages the other item logs competing/salvage too', () => {
    const r = rig([a, b], clear);
    r.equip(a.uid);
    r.select(b.uid);
    r.byM('junk').fire('click');
    r.twoPress(r.byM('junkAll'));
    expect(r.decisions().filter((d) => d.action === 'salvage')).toEqual([expect.objectContaining({ kind: 'competing', uid: b.uid, otherUid: a.uid })]);
  });

  it('no competing decision when the other is from another floor, a Common, or does not beat the worn item', () => {
    for (const other of [find({ key: 'x', floor: 3 }), find({ key: 'xx', rarity: 'common' }), find({ key: 'xxx' })]) {
      const r = rig([a, other], { [a.uid]: [0.06, 0.01], [other.uid]: other.acquired.floor === 3 || other.rarity === 'common' ? [0.05, 0.01] : [-0.02, 0.01] });
      r.equip(a.uid);
      expect(r.decisions()).toEqual([]);
    }
  });

  it('a mixed compare on the equip logs "mixed" (one decision per action); the other\'s salvage still logs competing', () => {
    const r = rig([a, b], { [a.uid]: [0.08, -0.02], [b.uid]: [0.04, 0.02] });
    r.equip(a.uid);
    expect(r.decisions().map((d) => [d.kind, d.action])).toEqual([['mixed', 'equip']]);
    r.select(b.uid);
    r.twoPress(r.byM('salvage'));
    expect(r.decisions().map((d) => [d.kind, d.action])).toEqual([['mixed', 'equip'], ['competing', 'salvage']]);
  });
});

// ─────────── found one by one (verifier, QA Q12): the harness's greedy policy wears the first upgrade at once ───────────

describe('competing upgrades found one by one (the first is worn before the second drops)', () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); });
  const a = find({ key: 'a', playSec: 300 });
  const b = find({ key: 'bb', playSec: 420 });
  const cmp = (uid: string, replaces: ItemInstance[], s: number, t: number, blocked: string | null = null): CompareModel => ({
    uid, slot: 'helm', replaces, strikeDelta: s, toughnessDelta: t, verdict: 'upgrade', unequips: null, blocked,
  });

  it('pure rule: the worn item replaced is the other upgrade only when it was equipped as a same-floor Magic+ upgrade', () => {
    const ups = new Map<string, EquipSlot>([[a.uid, 'helm']]);
    expect(replacedCompetitor(b, cmp(b.uid, [a], 0.05, 0.01), ups)?.uid).toBe(a.uid);
    expect(replacedCompetitor(b, cmp(b.uid, [a], 0.05, 0.01), new Map())).toBeNull();                      // not equipped as an upgrade here
    expect(replacedCompetitor(b, cmp(b.uid, [a], 0.05, 0.01), new Map([[a.uid, 'gloves' as EquipSlot]]))).toBeNull();
    expect(replacedCompetitor(b, cmp(b.uid, [a], -0.05, 0.01), ups)).toBeNull();                           // b does not beat a
    expect(replacedCompetitor(b, cmp(b.uid, [a], 0.05, 0.01, 'Requires Lv 9'), ups)).toBeNull();
    const far = find({ key: 'far', floor: 3 });
    expect(replacedCompetitor(far, cmp(far.uid, [a], 0.05, 0.01), ups)).toBeNull();                         // another floor
    const common = find({ key: 'cmn', rarity: 'common' });
    expect(replacedCompetitor(common, cmp(common.uid, [a], 0.05, 0.01), ups)).toBeNull();
    expect(floorUpgrade(a, cmp(a.uid, [worn], 0.01, 0))).toBe(true);
    expect(floorUpgrade(a, cmp(a.uid, [worn], -0.01, 0))).toBe(false);
    expect(floorUpgrade(find({ key: 'cy', area: 'courtyard' }), cmp('x', [worn], 0.5, 0))).toBe(false);
    expect(floorUpgrade(common, cmp(common.uid, [worn], 0.5, 0))).toBe(false);
  });

  it('A worn at once as an upgrade, then B drops and beats A: equipping B logs competing/equip over A; salvaging A logs competing/salvage', () => {
    const r = rig([a], { [a.uid]: [0.04, 0.01], [b.uid]: [0.05, 0.02] });
    r.equip(a.uid);
    expect(r.wornHelm()?.uid).toBe(a.uid);
    expect(r.decisions()).toEqual([]);                    // alone on its floor so far: no decision yet
    r.give(b);
    r.equip(b.uid);
    expect(r.wornHelm()?.uid).toBe(b.uid);
    expect(r.decisions()).toEqual([expect.objectContaining({
      kind: 'competing', action: 'equip', uid: b.uid, otherUid: a.uid, slot: 'helm', strikeDelta: 0.05, toughnessDelta: 0.02,
    })]);
    r.select(a.uid);                                      // A went to the bag
    r.twoPress(r.byM('salvage'));
    expect(r.decisions().map((d) => [d.kind, d.action, d.uid, d.otherUid])).toEqual([
      ['competing', 'equip', b.uid, a.uid], ['competing', 'salvage', a.uid, b.uid],
    ]);
  });

  it('no pair when A was not an upgrade over what it replaced, or B is from another floor', () => {
    const notUp = rig([a], { [a.uid]: [-0.04, 0], [b.uid]: [0.05, 0.02] });   // a clear downgrade (no mixed decision)
    notUp.equip(a.uid);
    notUp.give(b);
    notUp.equip(b.uid);
    expect(notUp.decisions()).toEqual([]);
    const far = find({ key: 'farther', floor: 3, playSec: 420 });
    const other = rig([a], { [a.uid]: [0.04, 0.01], [far.uid]: [0.05, 0.02] });
    other.equip(a.uid);
    other.give(far);
    other.equip(far.uid);
    expect(other.decisions()).toEqual([]);
  });
});
