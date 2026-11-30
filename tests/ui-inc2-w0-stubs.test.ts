/**
 * Inc 2 W0 delta, stream E (SPEC §1.4, §2.4, §7.2; SPEC §2.9 W0 stub rules; Inc 1 precedent 4a34088). Seeded by the lead;
 * OWNER: stream E. Pins the documented defaults E (and F, through them) work from — when you replace one, edit only
 * this file:
 *  - the new UiCallbacks stubs: `onStairsDescend` / `onLeaveIt` do nothing, `getFloorMap` → null (F wires them);
 *  - the UiManager entry points F calls (`setRunKind('expedition')`, `showChapel(opts)`, `showStairsSummary(s)`) and
 *    ScreenId 'stairs' — pinned at COMPILE time below (src/ui/UiManager.ts builds DOM at import, so the node suite
 *    cannot load it; ui-preview.html and smoke exercise the screens). REPLACED by stream E (Inc 2): `showChapel` opens
 *    the ChapelScreen while `ossuary` is enabled (the title otherwise) and `showStairsSummary` opens the stairs screen
 *    ("Leave it?" first when Rare+ is left); their pure models and layouts are tested in ui-chapel, ui-forge, ui-stairs,
 *    ui-floormap and ui-results-expedition, the routing between them and the shell callbacks (call order, results Again /
 *    Rest, Abandon, the stairs, R18) in ui-flows (`ui/expedition/flows.ts` MenuFlows, which the UiManager delegates to),
 *    the DOM in ui-preview.html (screen=chapel | forge | stairs | floormap | xresults; `__hcUi.chapelCheck()`) and the
 *    smoke "ossuary" pass (F). The callback stubs below stay F's defaults until F wires them;
 *  - Settings.lastDescent: a hidden key (1..5, default 1; version stays 1);
 *  - the shared fixture tests/fixtures/expeditionUi.ts (stairs summary, floor map inputs, expedition results).
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/app/contracts';
import { OSSUARY_FLOORS, SEALED_GATE_TEXT } from '../src/content/dungeons/ossuary/descents';
import { sanitizeSettings } from '../src/persist/settingsSchema';
import { m2CallbackStubs } from '../src/ui/callbackStubs';
import type { ScreenId } from '../src/ui/screens/Screen';
import { HIDDEN_SETTINGS_KEYS } from '../src/ui/settings/fields';
import type { ChapelOpenOpts, StairsSummary } from '../src/ui/types';
import type { UiManager } from '../src/ui/UiManager';
import { expeditionRunSummary, sampleFloorMapInput, sampleStairsSummary } from './fixtures/expeditionUi';

// Compile-time pins of the UiManager / ScreenId contract F codes against (a signature change fails `tsc`).
const RUN_KINDS: Parameters<UiManager['setRunKind']>[0][] = ['lab', 'courtyard', 'expedition'];
const CURRENT: ReturnType<() => UiManager['currentRunKind']> = 'expedition';
const CHAPEL: Parameters<UiManager['showChapel']>[0] = { highlightForge: true, notice: null } satisfies ChapelOpenOpts;
const STAIRS: Parameters<UiManager['showStairsSummary']>[0] = sampleStairsSummary() satisfies StairsSummary;
const SCREENS: ScreenId[] = ['chapel', 'forge', 'floorMap', 'stairs'];

describe('ui/callbackStubs Inc 2 W0 stubs (E)', () => {
  it('onStairsDescend and onLeaveIt do nothing; getFloorMap → null', () => {
    const cb = m2CallbackStubs();
    expect(cb.onStairsDescend()).toBeUndefined();
    expect(cb.onLeaveIt('leave')).toBeUndefined();
    expect(cb.onLeaveIt('goBack')).toBeUndefined();
    expect(cb.getFloorMap()).toBeNull();
  });

  it('the compile-time contract pins above hold their values', () => {
    expect(RUN_KINDS).toContain('expedition');
    expect(CURRENT).toBe('expedition');
    expect(CHAPEL?.highlightForge).toBe(true);
    expect(STAIRS?.floorName).toBe('The Charnel Stair');
    expect(SCREENS).toContain('stairs');
  });
});

describe('Settings.lastDescent (Inc 2 W0; hidden, additive)', () => {
  it('default 1, clamped to 1..5, no Settings field, the version stays 1', () => {
    expect(DEFAULT_SETTINGS.lastDescent).toBe(1);
    expect(HIDDEN_SETTINGS_KEYS).toContain('lastDescent');
    expect(sanitizeSettings({ ...DEFAULT_SETTINGS, lastDescent: 9 }).lastDescent).toBe(5);
    expect(sanitizeSettings({ ...DEFAULT_SETTINGS, lastDescent: 0 }).lastDescent).toBe(1);
    expect(sanitizeSettings({ ...DEFAULT_SETTINGS, lastDescent: 'II' }).lastDescent).toBe(1);
    expect(sanitizeSettings({ ...DEFAULT_SETTINGS, lastDescent: 3 }).lastDescent).toBe(3);
    expect(sanitizeSettings({}).version).toBe(1);
  });
});

describe('tests/fixtures/expeditionUi.ts (E after W0)', () => {
  it('stairs summary: floor name, this floor\'s stats, "Leave it?" items when Rare+ is left', () => {
    const s = sampleStairsSummary();
    expect([s.descent, s.floor, s.floors, s.floorName]).toEqual([1, 1, 3, OSSUARY_FLOORS[0].name]);
    expect(s.leftBehind).toEqual([]);
    expect(s.spoils.bestFindUid).toBe(s.stats.bestFindUid);
    const left = sampleStairsSummary({ leftBehind: 2, floor: 2 });
    expect(left.floorName).toBe('The Niche Galleries');
    expect(left.leftBehind).toHaveLength(2);
    expect(left.leftBehind.every((l) => l.rarity === 'rare')).toBe(true);
  });

  it('floor map inputs on the authored floors: visited / cleared / the current room / Rare+ dots', () => {
    const f = sampleFloorMapInput();
    expect(f.floorName).toBe('The Niche Galleries');
    expect(f.currentRoomId).toBe(3);
    expect(f.cleared).not.toContain(3);
    expect(f.cleared).not.toContain(f.layout.secret.roomId);
    expect(f.secretRevealed).toBe(true);
    expect(f.groundRare).toEqual([{ roomId: 10, rarity: 'rare' }]);
    const f3 = sampleFloorMapInput(3);
    expect([f3.visited, f3.currentRoomId, f3.secretRevealed]).toEqual([[f3.layout.entry], f3.layout.entry, false]);
    expect(f3.layout.rooms.find((r) => r.id === f3.layout.exit)?.marker).toBe('gate');
  });

  it('expedition results: the sealed-gate end names the gate and the unlocked Descent; abandon does not', () => {
    const g = expeditionRunSummary('gate');
    expect(g.kind).toBe('expedition');
    expect(g.expedition).toMatchObject({ end: 'gate', floorReached: 3, unlockedDescent: 2, gateText: SEALED_GATE_TEXT });
    expect(g.encountersCleared).toBe(g.expedition?.encountersCleared);
    const a = expeditionRunSummary('abandoned');
    expect(a.expedition).toMatchObject({ end: 'abandoned', unlockedDescent: null, gateText: null });
  });
});
