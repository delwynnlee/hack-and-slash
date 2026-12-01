/**
 * Inc 3 W0 delta, stream E (M2_PLAN §4.3 E; SPEC §6.12 "Boss bar", §7.5, §7.7, §7.12; docs/M2_INC3_HANDOFF.md). Seeded by
 * the lead; OWNER: stream E. Pins the documented defaults E (and F, through them) work from — when you replace one, edit
 * only this file:
 *  - `UiCallbacks.onTryReveal(rarity)` (Device tests → "Try a reveal (not saved)"): the stub does nothing until F wires
 *    the in-memory reveal world; E adds the button (Legendary / Mythic) to DeviceTestsPanel and wires it in UiManager;
 *  - `StairsSummary.runEnd` ('gate' | 'victory'): floor 3's end asks "Leave it?" like the stairs (lead decision, owner
 *    ruling item 5); with it set E shows ONLY "Leave it?" (Leave → onLeaveIt('leave'), F shows the results);
 *  - the BossBar's inputs: `DungeonHudState.boss` (name, phase / phases) plus the boss entity (`w.get(boss.entityId)`:
 *    life, poise, `poise.staggeredUntil` = "BROKEN", `invulnerableUntil` = the kneel); the room label is replaced while
 *    `boss` is set (E, Inc 3: `RoomLabel` hides and `BossBar` shows; `roomView` itself stays the pure label model —
 *    tests/ui-boss-bar.test.ts covers the bar);
 *  - the texts E shows come from content/dungeons/ossuary/boss.ts (VIGIL_NAME on the bar, VIGIL_BROKEN_TEXT on the
 *    results of an expedition with `end: 'victory'`); the Legendary / Mythic tooltip model is A's `describeItem` (power
 *    text, rolls with ranges, cooldowns, lore; a veiled item shows only "Veiled relic"), fixtures in
 *    tests/fixtures/items/sampleNamed.ts.
 */
import { describe, expect, it } from 'vitest';
import { VIGIL_BROKEN_TEXT, VIGIL_NAME, VIGIL_PHASE2_AT } from '../src/content/dungeons/ossuary/boss';
import { describeItem } from '../src/sim/items/describe';
import { m2CallbackStubs } from '../src/ui/callbackStubs';
import { HOLD_SEC } from '../src/ui/hud/announceQueue';
import { bossBarView } from '../src/ui/hud/bossView';
import { roomView } from '../src/ui/hud/roomText';
import type { StairsSummary, UiCallbacks } from '../src/ui/types';
import { vigilHudPhase1, vigilHudPhase2 } from './fixtures/dungeonHud';
import { sampleStairsSummary } from './fixtures/expeditionUi';
import { sampleNamedItem, veiledNamedItem } from './fixtures/items/sampleNamed';

// Compile-time pins of the contract E and F code against (a signature change fails `tsc`).
const REVEAL_RARITIES: Parameters<UiCallbacks['onTryReveal']>[0][] = ['legendary', 'mythic'];
const RUN_END: NonNullable<StairsSummary['runEnd']>[] = ['gate', 'victory'];
const LEAVE_AT_GATE: StairsSummary = { ...sampleStairsSummary(), runEnd: 'victory' };

describe('ui/callbackStubs Inc 3 W0 stub (E; F wires it)', () => {
  it('onTryReveal does nothing for either rarity', () => {
    const cb = m2CallbackStubs();
    for (const r of REVEAL_RARITIES) expect(cb.onTryReveal(r)).toBeUndefined();
  });

  it('StairsSummary.runEnd is optional (absent = the floors 1–2 stairs); the compile pins hold', () => {
    expect(sampleStairsSummary().runEnd).toBeUndefined();
    expect(RUN_END).toEqual(['gate', 'victory']);
    expect(LEAVE_AT_GATE.runEnd).toBe('victory');
  });
});

describe('BossBar inputs (SPEC §6.12) and texts', () => {
  it('the fixture boss states carry the name and the phase; announce style boss holds 2.5 s', () => {
    expect(vigilHudPhase1().boss).toMatchObject({ name: VIGIL_NAME, phase: 1, phases: 2 });
    expect(vigilHudPhase2().boss).toMatchObject({ phase: 2, phases: 2 });
    expect(VIGIL_PHASE2_AT).toBe(0.5);
    expect(VIGIL_BROKEN_TEXT).toBe('The Ashen Vigil is broken');
    expect(HOLD_SEC.boss).toBe(2.5);
  });

  it('roomView stays the pure label model for an arena state; the RoomLabel hides and the BossBar shows while `boss` is set', () => {
    expect(roomView(vigilHudPhase1()).label).toBe('Ossuary · I · Floor 3 · 12/12');
    const bossBar = bossBarView(vigilHudPhase1().boss!, undefined, 0);
    expect([bossBar.name, bossBar.markers]).toEqual([VIGIL_NAME, [VIGIL_PHASE2_AT]]);
  });
});

describe("the named tooltip model E formats (A's describeItem over the named fixtures)", () => {
  it('a revealed Legendary: power text with its rolled values, every roll with its range, every cooldown, lore', () => {
    const d = describeItem(sampleNamedItem('lastBastion'));
    expect(d.title).toBe('The Last Bastion');
    expect(d.power).toMatchObject({ id: 'last_bastion', rolls: [{ key: 'cooldown', value: 36, range: [40, 30] }], cooldowns: [{ key: 'bastion', seconds: 36 }] });
    expect(d.power!.lore).toBe('Every wall falls. This one falls last.');
    expect(describeItem(sampleNamedItem('lastMartyr')).power!.cooldowns).toEqual([{ key: 'lastRite', seconds: 117 }]);
  });

  it('a veiled item shows only "Veiled relic" (no power, no lines)', () => {
    const d = describeItem(veiledNamedItem('stormSworn'));
    expect([d.title, d.veiled, d.power, d.affixes.length]).toEqual(['Veiled relic', true, null, 0]);
  });
});
