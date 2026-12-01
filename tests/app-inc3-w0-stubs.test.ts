/**
 * Inc 3 W0 delta, stream F (M2_PLAN §4.3 F, §4.4 row 6; SPEC §2.6, §5.6, §6.12, §7.7, §8.4, §8.7; docs/M2_INC3_HANDOFF.md).
 * Seeded by the lead; OWNER: stream F. Pins the seams F wires in Inc 3 — when you wire one, edit only this file:
 *  - flags: `vigil` and `named` are 'off' at the tag (the lead turns them 'on' at the integration; until then a test
 *    passes its own flag map to `new Features(…)`); F derives two per-world inputs from them: `RoomStart.vigil =
 *    features.enabled('vigil')` on every floor-3 RoomStart (C's `roomStartOf` never sets it) and `LootContext.pool =
 *    worldLootPool(features.enabled('named'))` on every world's `installLoot`;
 *  - the Vigil flow (meta/expedition.ts header recipe): `recordBossPhase` at the arena entry and at FxEvent 'boss' 'phase'
 *    (safe point 'bossPhase', frame-spread), `recordBossDeath` on a death in the arena (retry at the phase start with
 *    `phaseCarry`), `ProfileService.recordVigilKill` (optional: feature-detect it until C lands it), the arena's open
 *    gate → runEnd 'victory' → "Leave it?" (`StairsSummary.runEnd`) → results;
 *  - `UiCallbacks.onTryReveal` (Device tests → "Try a reveal (not saved)"): an in-memory hero, one veiled drop
 *    (`LootContext.debugForce`), report flag "debug drops: yes"; the stub does nothing until you wire it;
 *  - `?bossPhase=N` already selects the in-memory debug hero but is not parsed (smoke "vigil" pass: parse it);
 *  - audio: B's script emits `sfx` events beside its FX ('boss_bell' per toll, 'boss_phase', 'boss_choir', 'ember_lane');
 *    the four keep their ≈ 10 ms stubs until your recipes (tests/audio-w0-stubs.test.ts pins the list).
 */
import { describe, expect, it } from 'vitest';
import { createProfileService } from '../src/app/profile/ProfileService';
import { CHECKPOINT_SPREAD_REASONS, SPREAD_REASONS } from '../src/app/profile/savePoints';
import { debugFromQuery } from '../src/app/debugQuery';
import { FEATURES, Features, PREVIEW_KEY } from '../src/app/features';
import { worldLootPool } from '../src/content/items/pools';
import { roomStartOf } from '../src/meta/expedition';
import { M2_STUB_IDS } from '../src/audio/synth/recipes/m2stubs';
import { MemoryStorage } from '../src/persist/storage';
import { vigilFixtureLayout } from './fixtures/layouts';
import { sampleRunDoc } from './fixtures/runDoc';
import { FaultyStorage } from './helpers/faultyStorage';

describe('the Inc 3 flags and what F derives from them', () => {
  it("vigil and named are 'off' at the W0 tag: no device sees them, opted in or not", () => {
    expect([FEATURES.vigil, FEATURES.named]).toEqual(['off', 'off']);
    const opted = new Features(FEATURES, new FaultyStorage({}, { [PREVIEW_KEY]: '["vigil","named"]' }), false);
    expect([opted.enabled('vigil'), opted.enabled('named')]).toEqual([false, false]);
  });

  it("LootContext.pool = worldLootPool(enabled('named')); RoomStart.vigil = enabled('vigil') (roomStartOf never sets it)", () => {
    const on = new Features({ ...FEATURES, vigil: 'on', named: 'on' }, new FaultyStorage(), false);
    const off = new Features(FEATURES, new FaultyStorage(), false);
    expect([worldLootPool(on.enabled('named'), 'inc3'), worldLootPool(off.enabled('named'), 'inc3')]).toEqual(['inc3', 'inc2']);
    const l = vigilFixtureLayout();
    const doc = { ...sampleRunDoc(), floor: 3, current: { ...sampleRunDoc().current, roomId: l.antechamber!, arrival: 'door' as const, fromDoor: 6 } };
    const start = roomStartOf(doc, l);
    expect(start.vigil).toBeUndefined();
    expect({ ...start, vigil: on.enabled('vigil') }.vigil).toBe(true);
  });
});

describe('Vigil flow seams', () => {
  it("the 'bossPhase' safe point is frame-spread like a room clear (SPEC §8.4)", () => {
    expect(SPREAD_REASONS.has('bossPhase')).toBe(true);
    expect(CHECKPOINT_SPREAD_REASONS.has('bossPhase')).toBe(true);
  });

  it('ProfileService.recordVigilKill: optional, not implemented yet — feature-detect it', () => {
    const p = createProfileService({ storage: new MemoryStorage(), now: () => 0, clock: () => 0, seed: () => 3 });
    p.load();
    expect(typeof (p as { recordVigilKill?: unknown }).recordVigilKill).toBe('undefined');
  });

  it('?bossPhase selects the in-memory debug hero but is not parsed yet', () => {
    const q = debugFromQuery('?bossPhase=2');
    expect(q.mode).toBe('debug');
    expect(Object.keys(q).sort()).toEqual(['debugDrops', 'mode']);
  });

  it('the four Vigil sounds keep their W0 stubs until F lands recipes/boss.ts', () => {
    for (const id of ['boss_bell', 'boss_phase', 'boss_choir', 'ember_lane'] as const) expect(M2_STUB_IDS as readonly string[]).toContain(id);
  });
});
