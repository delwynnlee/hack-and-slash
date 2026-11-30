/**
 * QA Q19 (SPEC §7.1 "no double-tap"; destructive actions are a two-press): a quick double tap must not confirm an armed
 * button. iOS delivers a double tap as two clicks ~90 ms apart under `touch-action: manipulation`; before the fix a
 * double tap on the Chapel's Descend while an expedition was saved ended it ('abandoned', its ground lost, R21).
 *
 * Both two-press helpers now ignore a press that comes less than ARM_GUARD_MS (400 ms) after arming — the button stays
 * armed — and keep the 3 s disarm window:
 *  - `ui/expedition/dom.ts ArmedPress`: Chapel Descend over a saved expedition, the title's Courtyard Spoils card (R18),
 *    the Forge's Salvage;
 *  - `ui/widgets/armed.ts makeArmed`: Pause Restart / Quit / Abandon, Inventory Salvage / Junk all, Settings Restore
 *    defaults, the soak overlay's Stop and Device tests' report delete.
 * The helpers are pinned with fake timers; each screen that uses them is driven through its real DOM (a minimal fake
 * document, tests/helpers/fakeDom.ts) with the same double tap; a source scan keeps every armed button on a helper.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/app/contracts';
import type { ExpeditionResumeView, ProfileView } from '../src/meta/types';
import { ArmedPress } from '../src/ui/expedition/dom';
import { IconHub } from '../src/ui/items/icons';
import { DeviceTestsPanel } from '../src/ui/settings/DeviceTestsPanel';
import { ChapelScreen, type ChapelHost } from '../src/ui/screens/ChapelScreen';
import { ForgeScreen, type ForgeHost } from '../src/ui/screens/ForgeScreen';
import { SoakOverlay, type SoakOverlayActions } from '../src/ui/overlays/SoakOverlay';
import { InventoryScreen, type InventoryHost } from '../src/ui/screens/InventoryScreen';
import { PauseScreen, type PauseActions } from '../src/ui/screens/PauseScreen';
import { SettingsScreen, type SettingsActions } from '../src/ui/screens/SettingsScreen';
import { TitleScreen, type TitleActions } from '../src/ui/screens/TitleScreen';
import type { InventoryActions, OpResult } from '../src/ui/types';
import { ARM_GUARD_MS, ARM_MS, makeArmed } from '../src/ui/widgets/armed';
import { chapelProfileView } from './fixtures/profileView';
import { fakeWindow, installFakeDocument, type FakeEl } from './helpers/fakeDom';
import { fs, path, REPO_ROOT } from './helpers/node';

/** The double tap the QA probe measured on a phone-sized Chromium touchscreen (s8-doubletap.mjs). */
const DOUBLE_TAP_GAP_MS = 90;

let restoreDoc: () => void;
beforeAll(() => { restoreDoc = installFakeDocument(); });
afterAll(() => restoreDoc());
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

const isArmed = (el: FakeEl | HTMLElement): boolean => (el as FakeEl).classList.contains('hc-btn--armed');

/** The shared timing script for one armed button: the double tap, a deliberate second press, re-arming after 3 s. */
function pinTiming(btn: FakeEl, confirmed: () => number, armedText?: () => string, afterConfirm: () => void = () => {}): void {
  // A double tap: arms, then the second click 90 ms later does nothing — still armed, nothing confirmed.
  btn.click();
  expect(isArmed(btn)).toBe(true);
  const armedLabel = armedText?.();
  vi.advanceTimersByTime(DOUBLE_TAP_GAP_MS);
  btn.click();
  expect(confirmed()).toBe(0);
  expect(isArmed(btn)).toBe(true);
  if (armedText) expect(armedText()).toBe(armedLabel);
  // A deliberate second press 600 ms after arming confirms.
  vi.advanceTimersByTime(600 - DOUBLE_TAP_GAP_MS);
  btn.click();
  expect(confirmed()).toBe(1);
  expect(isArmed(btn)).toBe(false);
  afterConfirm(); // e.g. a salvage cleared the selection: pick again
  // After the 3 s window the next press arms again (it does not confirm).
  btn.click();
  expect(isArmed(btn)).toBe(true);
  vi.advanceTimersByTime(ARM_MS + 10);
  expect(isArmed(btn)).toBe(false);
  btn.click();
  expect(isArmed(btn)).toBe(true);
  expect(confirmed()).toBe(1);
  // And the guard holds for every arming, not just the first one.
  vi.advanceTimersByTime(ARM_GUARD_MS - 1);
  btn.click();
  expect(confirmed()).toBe(1);
  vi.advanceTimersByTime(1);
  btn.click();
  expect(confirmed()).toBe(2);
}

describe('the two-press helpers: a press < 400 ms after arming stays armed (Q19)', () => {
  it('the guard is 400 ms inside the 3 s window', () => {
    expect(ARM_GUARD_MS).toBe(400);
    expect(ARM_MS).toBe(3000);
  });

  it('ArmedPress: +90 ms does not confirm and stays armed; +600 ms confirms; after 3 s a press re-arms', () => {
    const btn = document.createElement('button') as unknown as FakeEl;
    const confirm = vi.fn();
    const armEvents: boolean[] = [];
    new ArmedPress(btn as unknown as HTMLButtonElement, () => true, (on) => armEvents.push(on), confirm);
    pinTiming(btn, () => confirm.mock.calls.length);
    // onArm(false) only when it really disarms (the guarded press sends nothing).
    expect(armEvents.slice(0, 2)).toEqual([true, false]);
  });

  it('ArmedPress: when no confirmation is needed a single press confirms at once (unchanged)', () => {
    const btn = document.createElement('button') as unknown as FakeEl;
    const confirm = vi.fn();
    new ArmedPress(btn as unknown as HTMLButtonElement, () => false, () => {}, confirm);
    btn.click();
    expect(confirm).toHaveBeenCalledTimes(1);
    btn.click();
    expect(confirm).toHaveBeenCalledTimes(2);
  });

  it('makeArmed: +90 ms does not confirm and keeps the armed label; +600 ms confirms; after 3 s a press re-arms', () => {
    const btn = document.createElement('button') as unknown as FakeEl;
    const confirm = vi.fn();
    makeArmed(btn as unknown as HTMLButtonElement, 'Restart run', 'Confirm restart', confirm);
    expect(btn.textContent).toBe('Restart run');
    pinTiming(btn, () => confirm.mock.calls.length, () => btn.textContent);
  });

  it('blur still disarms inside the guard', () => {
    const a = document.createElement('button') as unknown as FakeEl;
    const b = document.createElement('button') as unknown as FakeEl;
    const ca = vi.fn(); const cb = vi.fn();
    makeArmed(a as unknown as HTMLButtonElement, 'Quit', 'Confirm quit', ca);
    new ArmedPress(b as unknown as HTMLButtonElement, () => true, () => {}, cb);
    for (const el of [a, b]) { el.click(); vi.advanceTimersByTime(50); el.blur(); expect(isArmed(el)).toBe(false); }
    expect(ca).not.toHaveBeenCalled();
    expect(cb).not.toHaveBeenCalled();
  });
});

// ───────────────────────────── every screen that uses a helper, through its DOM ─────────────────────────────

const okActions = (calls: string[]): InventoryActions => new Proxy({}, {
  get: (_t, name: string) => (...args: unknown[]): OpResult => { calls.push(`${name}:${JSON.stringify(args)}`); return { ok: true }; },
}) as unknown as InventoryActions;

function chapelRig(view: ProfileView) {
  const calls: string[] = [];
  const host: ChapelHost = {
    view: () => view, lastDescent: () => 1, leftHanded: () => false, forgeEnabled: () => true,
    descend: (d) => calls.push(`descend:${d}`), cont: () => calls.push('cont'), inventory: () => calls.push('inventory'),
    forge: () => calls.push('forge'), leave: () => calls.push('leave'), metric: () => {},
  };
  const screen = new ChapelScreen(host, fakeWindow());
  screen.show();
  screen.setOpen(true);
  const root = screen.el as unknown as FakeEl;
  return { calls, root, descend: root.byClass('hc-chapel__descend')! };
}

describe('Chapel Descend while an expedition is saved (R21): a double tap does not end it', () => {
  const saved: ExpeditionResumeView = {
    descent: 1, floor: 1, floors: 3, chamber: 2, roomsCleared: 1, roomsTotal: 12, areaLevel: 2, atFloorEntry: false, shifted: false, presentation: 'chamber',
  };

  it('a 90 ms double tap on .hc-chapel__descend arms ("Start anew?") and stays armed; Descend is not called', () => {
    const { calls, descend } = chapelRig(chapelProfileView({ expedition: saved }));
    descend.click();
    vi.advanceTimersByTime(DOUBLE_TAP_GAP_MS);
    descend.click();
    expect(calls).toEqual([]);
    expect(isArmed(descend)).toBe(true);
    expect(descend.textContent).toContain('Start anew?');
    expect(descend.textContent).toContain('Tap again: your saved expedition ends');
  });

  it('the full timing script on the real button: +600 ms confirms Descend into the picked Descent', () => {
    const { calls, descend } = chapelRig(chapelProfileView({ expedition: saved }));
    pinTiming(descend, () => calls.filter((c) => c.startsWith('descend')).length);
    expect(calls[0]).toBe('descend:1');
  });

  it('without a saved expedition a single press descends (no arming)', () => {
    const { calls, descend } = chapelRig(chapelProfileView({ expedition: null }));
    descend.click();
    expect(calls).toEqual(['descend:1']);
    expect(isArmed(descend)).toBe(false);
  });
});

describe('the title\'s Courtyard Spoils card while an expedition is saved (R18)', () => {
  it('a double tap does not start the courtyard; a deliberate second press does', () => {
    const calls: string[] = [];
    const actions: TitleActions = {
      enter: () => calls.push('enter'), courtyard: () => calls.push('courtyard'), descend: () => calls.push('descend'), cont: () => calls.push('cont'),
      settings: () => {}, howTo: () => {}, tierChanged: () => {},
    };
    const screen = new TitleScreen(actions, 'hollow');
    screen.setOssuary({ enabled: true, cont: 'Continue · Descent I · Floor 1 · Chamber 2', highlight: true });
    screen.setCourtyard({ enabled: true, hero: null, highlight: false });
    const card = (screen.el as unknown as FakeEl).byClass('hc-title__spoils')!;
    pinTiming(card, () => calls.filter((c) => c === 'courtyard').length);
  });
});

describe('the Forge\'s Salvage', () => {
  it('a double tap does not salvage the selection; a deliberate second press does', () => {
    const calls: string[] = [];
    const view = chapelProfileView();
    const win = fakeWindow();
    const host: ForgeHost = {
      view: () => view, actions: okActions(calls), leftHanded: () => false, icons: new IconHub(win), close: () => {}, metric: () => {}, playSec: () => -1,
    };
    const screen = new ForgeScreen(host, win);
    screen.show('salvage');
    screen.setOpen(true);
    const root = screen.el as unknown as FakeEl;
    // Select the first bag cell, then the double tap on Salvage.
    const cell = root.all().find((e) => e.classList.contains('hc-cell') && !e.disabled && e.dataset.uid)
      ?? root.all().find((e) => e.classList.contains('hc-cell') && !e.disabled)!;
    cell.click();
    const salvage = root.byClass('hc-forge__salvage')!;
    expect(salvage.disabled).toBe(false);
    pinTiming(salvage, () => calls.filter((c) => c.startsWith('salvage')).length, undefined, () => cell.click()); // the salvage emptied the selection
  });
});

describe('the Pause menu: Restart, Quit and Abandon', () => {
  it.each([
    ['Restart run', 'restart'], ['Quit to title', 'quit'], ['Abandon run', 'abandon'],
  ] as const)('%s: a double tap does not confirm; a deliberate second press does', (label, action) => {
    const calls: string[] = [];
    const actions = new Proxy({}, { get: (_t, name: string) => () => { calls.push(name); } }) as unknown as PauseActions;
    const screen = new PauseScreen(actions);
    const btn = (screen.el as unknown as FakeEl).byText(label)!;
    expect(btn).toBeTruthy();
    pinTiming(btn, () => calls.filter((c) => c === action).length, () => btn.textContent);
  });
});

describe('Settings: Restore defaults', () => {
  it('a double tap does not restore; a deliberate second press does', () => {
    const calls: string[] = [];
    const actions: SettingsActions = { change: () => {}, restoreDefaults: () => calls.push('restore'), back: () => {} };
    const screen = new SettingsScreen(actions, DEFAULT_SETTINGS);
    const btn = (screen.el as unknown as FakeEl).byText('Restore defaults')!;
    expect(btn).toBeTruthy();
    pinTiming(btn, () => calls.length, () => btn.textContent);
  });
});

describe('the Inventory: Salvage and Junk all', () => {
  it.each([
    ['salvage', 'salvage'], ['junkAll', 'salvage'],
  ] as const)('%s: a double tap does not confirm; a deliberate second press does', (m, op) => {
    const calls: string[] = [];
    const base = chapelProfileView();
    const bag = base.bag.map((c) => (c ? { ...c, flags: { ...c.flags, junk: true, favourite: false } } : c));
    const view: ProfileView = { ...base, bag };
    const win = fakeWindow();
    const host: InventoryHost = {
      view: () => view, actions: okActions(calls), close: () => {}, metric: () => {}, playSec: () => 1, icons: new IconHub(win), leftHanded: () => false,
    };
    const screen = new InventoryScreen(host, win);
    screen.prepare('pause');
    screen.setOpen(true);
    const root = screen.el as unknown as FakeEl;
    const cell = root.all().find((e) => e.classList.contains('hc-cell') && !e.disabled)!;
    cell.click();
    const btn = root.all().find((e) => e.dataset.m === m)!;
    expect(btn, m).toBeTruthy();
    expect(btn.disabled).toBe(false);
    pinTiming(btn, () => calls.filter((c) => c.startsWith(op)).length, () => btn.textContent, () => { if (btn.disabled) cell.click(); });
  });
});

describe('the soak overlay\'s Stop and Device tests (dev tooling)', () => {
  it('soak overlay Stop: a double tap does not stop the soak; a deliberate second press does', () => {
    const calls: string[] = [];
    const overlay = new SoakOverlay({ resume: () => calls.push('resume'), stop: () => calls.push('stop') } as unknown as SoakOverlayActions);
    const stop = (overlay.el as unknown as FakeEl).byText('Stop')!;
    expect(stop).toBeTruthy();
    pinTiming(stop, () => calls.filter((c) => c === 'stop').length, () => stop.textContent);
  });

  it('Device tests "Start soak" during a run: a double tap does not quit the run; a deliberate second press does', () => {
    const calls: number[] = [];
    const panel = new DeviceTestsPanel({ startSoak: (m) => calls.push(m), viewReport: () => {} }, fakeWindow());
    panel.refresh({ build: 'test', storageDurable: true, effects: 'High', minutesOverride: null }, [], true);
    const start = (panel.el as unknown as FakeEl).byText('Start soak')!;
    expect(start).toBeTruthy();
    pinTiming(start, () => calls.length, () => start.textContent);
  });

  it('Device tests "Delete old playtest reports": a double tap does not delete', () => {
    const calls: number[] = [];
    const panel = new DeviceTestsPanel({
      startSoak: () => {}, viewReport: () => {}, deleteOldReports: (n) => { calls.push(n); return 0; },
      storageUsage: () => ({ keys: [], totalChars: 0, estimateBytes: null, quotaBytes: null }),
    }, fakeWindow());
    panel.refresh({ build: 'test', storageDurable: true, effects: 'High', minutesOverride: null }, [], false);
    const del = (panel.el as unknown as FakeEl).byClass('hc-dev__delete')!;
    expect(del).toBeTruthy();
    del.disabled = false;
    pinTiming(del, () => calls.length, () => del.textContent, () => { del.disabled = false; });
  });
});

describe('no armed button bypasses the helpers', () => {
  const files = (dir: string): string[] => fs.readdirSync(dir).flatMap((f: string) => {
    const p = path.join(dir, f);
    return fs.statSync(p).isDirectory() ? files(p) : p.endsWith('.ts') ? [p] : [];
  });
  const rel = (p: string): string => path.relative(REPO_ROOT, p).split(path.sep).join('/');
  it('only widgets/armed.ts, expedition/dom.ts and the Device tests Start soak set hc-btn--armed in src/ui', () => {
    const setters = files(path.join(REPO_ROOT, 'src/ui')).filter((p) => /classList\.(add|toggle)\(\s*'hc-btn--armed'/.test(fs.readFileSync(p, 'utf8')));
    expect(setters.map(rel).sort()).toEqual(['src/ui/expedition/dom.ts', 'src/ui/settings/DeviceTestsPanel.ts', 'src/ui/widgets/armed.ts']);
    // DeviceTestsPanel's own "Start soak" two-press reads the same guard.
    expect(fs.readFileSync(path.join(REPO_ROOT, 'src/ui/settings/DeviceTestsPanel.ts'), 'utf8')).toMatch(/inArmGuard\(this\.armedAt\)/);
  });
});
