/**
 * The Inventory's read-only lock names its cause (final verify P2, UI half): a profile turned read only because another
 * tab wrote the save says so and asks for a reload (`ProfileView.readOnlyCause` 'otherInstance'); a newer build's lock,
 * or a view without the member (the r2.3 wording), keeps "A newer version of the game owns this save". Every action
 * stays locked either way and the seal reads "Read only". Driven through the real screen (tests/helpers/fakeDom.ts), the
 * preview page's stand-in profile, and end to end from the ProfileService's own view of a stale second tab (the Forge's
 * Salvage / Enhance notes included; the Forge model's own cases are in tests/ui-forge.test.ts).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createProfileService } from '../src/app/profile/ProfileService';
import { Rng, hash32, hashString64 } from '../src/core/rng';
import type { ProfileView, ReadOnlyCause } from '../src/meta/types';
import { droppableBases, rollItem } from '../src/sim/items/roll';
import type { ItemInstance } from '../src/sim/items/types';
import { enhanceDetail, FORGE_READ_ONLY_OTHER_TAB, salvageBar } from '../src/ui/expedition/forge';
import { IconHub } from '../src/ui/items/icons';
import { previewProfile } from '../src/ui/previewData';
import { InventoryScreen, READ_ONLY_TAB_TEXT, READ_ONLY_TEXT, readOnlyText, type InventoryHost } from '../src/ui/screens/InventoryScreen';
import type { InventoryActions, OpResult } from '../src/ui/types';
import { FaultyStorage } from './helpers/faultyStorage';
import { fakeWindow, installFakeDocument, type FakeEl } from './helpers/fakeDom';

let restoreDoc: () => void;
beforeAll(() => { restoreDoc = installFakeDocument(); });
afterAll(() => restoreDoc());

function item(key: string): ItemInstance {
  const base = droppableBases('inc2', ['helm'])[0];
  const it = rollItem(new Rng(hash32(0x4ead, key.length)), {
    uid: hashString64(`readonly:${key}`), rarity: 'magic', itemLevel: 4, source: 'kill', areaId: 'courtyard', areaLevel: 3, heroLevel: 6,
    playSec: 60, baseId: base.id,
  });
  return { ...it, flags: { ...it.flags, seen: true } };
}

function view(saveHealth: ProfileView['saveHealth'], cause?: ReadOnlyCause | null): ProfileView {
  const bag = [item('a'), item('bb')];
  return {
    heroId: 'h', hero: { level: 6, xp: 10, xpToNext: 300, strike: 30, toughness: 200, life: 180, armour: 40 },
    equipped: {}, bag, recovered: [], wallet: { ash: 3, embers: 0, tears: 0 }, glyphs: {}, stash: null, journal: null,
    saveHealth, ...(cause !== undefined ? { readOnlyCause: cause } : {}), loadoutVersion: 1, isDebug: false,
    compare: () => null, markers: () => ({ compare: null, unseen: false, levelUnmet: false, junk: false, favourite: false }),
  };
}

/** Open the real screen on `v`, select the first bag item; the status line, the seal and the action buttons. */
function open(v: ProfileView): { status: string; seal: string; disabled: Record<string, boolean> } {
  const ok = (): OpResult => ({ ok: true });
  const actions = new Proxy({}, { get: () => ok }) as InventoryActions;
  const host: InventoryHost = {
    view: () => v, actions, close: () => {}, metric: () => {}, playSec: () => 60, icons: new IconHub(fakeWindow()), leftHanded: () => false,
  };
  const screen = new InventoryScreen(host, fakeWindow());
  screen.prepare('pause');
  screen.setOpen(true);
  const root = screen.el as unknown as FakeEl;
  const first = v.bag.find((c) => !!c)?.uid;
  for (const cell of first ? root.all().filter((e) => e.classList.contains('hc-cell')) : []) {
    cell.fire('click');
    if (screen.selectedUid === first) break;
  }
  const byM = (m: string): FakeEl => root.all().find((e) => e.dataset.m === m)!;
  const one = (cls: string): FakeEl => root.all().find((e) => e.classList.contains(cls))!;
  return {
    status: one('hc-inv__status').textContent,
    seal: one('hc-seal-ns').hidden ? '' : one('hc-seal-ns').textContent,
    disabled: Object.fromEntries(['equip', 'salvage', 'junk', 'favourite', 'sort'].map((m) => [m, byM(m).disabled])),
  };
}

describe('the Inventory read-only lock names its cause', () => {
  it('another tab wrote the save: "changed in another tab, reload"; every action locked, the "Read only" seal', () => {
    const got = open(view('readOnly', 'otherInstance'));
    expect(got.status).toBe(READ_ONLY_TAB_TEXT);
    expect(got.status).toMatch(/another tab.*Reload/);
    expect(got.seal).toBe('Read only');
    expect(Object.values(got.disabled).every(Boolean)).toBe(true);
  });

  it('a newer build, or a view without the member: the newer-version words (unchanged)', () => {
    for (const cause of ['newerBuild', null, undefined] as const) {
      const got = open(view('readOnly', cause));
      expect(got.status).toBe(READ_ONLY_TEXT);
      expect(got.seal).toBe('Read only');
      expect(Object.values(got.disabled).every(Boolean)).toBe(true);
    }
  });

  it('saving works (the control case): no lock text, no seal, the selected item\'s actions are free', () => {
    const got = open(view('ok', null));
    expect([READ_ONLY_TEXT, READ_ONLY_TAB_TEXT]).not.toContain(got.status);
    expect(got.seal).toBe('');
    expect(got.disabled.junk).toBe(false);
  });

  it('the preview page (ui-preview.html readonly=tab) shows the second-tab lock', () => {
    const tab = previewProfile({ level: 6, bag: 6, saveHealth: 'readOnly', readOnlyCause: 'otherInstance' }).view();
    expect(open(tab).status).toBe(READ_ONLY_TAB_TEXT);
    const newer = previewProfile({ level: 6, bag: 6, saveHealth: 'readOnly' }).view();
    expect(['readOnlyCause' in newer, open(newer).status]).toEqual([false, READ_ONLY_TEXT]);
  });

  it('end to end: a stale second tab\'s own ProfileView names the other tab in the Inventory and the Forge (the live tab: no cause)', () => {
    const s = new FaultyStorage();
    const a = createProfileService({ storage: s, seed: () => 31, now: () => 1, clock: () => 0 });
    a.load();
    a.lootSink().addCurrency('ash', 40);
    expect(a.flushNow('hidden')).toBe(true);
    const b = createProfileService({ storage: s, seed: () => 32, now: () => 2, clock: () => 0 });
    b.load();
    expect(b.view().readOnlyCause).toBeNull();
    expect(a.actions.sort().ok).toBe(true);              // tab A writes the hero: B is stale
    expect(b.actions.favourite(b.view().equipped.weapon!.uid, true).ok).toBe(false);
    const v = b.view();
    expect([v.saveHealth, v.readOnlyCause]).toEqual(['readOnly', 'otherInstance']);
    expect(readOnlyText(v)).toBe(READ_ONLY_TAB_TEXT);
    expect(open(v).status).toBe(READ_ONLY_TAB_TEXT);
    expect(salvageBar(v, ['any-selected-uid']).note).toBe(FORGE_READ_ONLY_OTHER_TAB);
    expect(enhanceDetail(v, v.equipped.weapon!).note).toBe(FORGE_READ_ONLY_OTHER_TAB);
    expect([a.saveHealth, a.view().readOnlyCause]).toEqual(['ok', null]);
  });
});
