/**
 * Inc 3 W0 delta, stream D (M2_PLAN §4.3 D; SPEC §6.10, §6.12, §7.6–7.7, §11.2; docs/M2_INC3_HANDOFF.md). Seeded by the
 * lead; OWNER: stream D. Pins what D draws from in Inc 3 — when a pin changes because of your work, edit only this file:
 *  - the boss look: B's factory sets `vis.equipment = VIGIL_EQUIPMENT` (part ids 'vigil_crest' / 'vigil_cape' /
 *    'vigil_ember_blade' on the Grave Knight rig) and `vis.scale = VIGIL_VIS_SCALE` (1.6); an unknown part id falls back
 *    to the knight's own part;
 *  - the presentation clock: FxEvent 'boss' ('enter' / 'phase' / 'defeated') with the content timings (the 1.5 s kneel,
 *    three tolls, the braziers igniting one by one; the 2.0 s defeat, guttering 0.25 s apart; brazier light −30 % during
 *    any telegraph);
 *  - ground effects as STATE: `fieldsView(w)` (ember lanes, rifts, motes: shapes in the world frame, pending before
 *    `startAt`), never FX; one-shot bursts are FxEvent 'power' (PowerFxKind);
 *  - the arena chamber is 34 × 34 (the authored Vigil floor; the W0 rectangle stamp lights each cell — B's arena template
 *    brings the six rim braziers as `B` props); the arena's door marker is 'boss';
 *  - the floor view stays 'preview' (owner ruling 2026-12-01 item 7: its device gate cannot be measured), so PLAN §4.9
 *    cut item 1 (the floor-view default switch) is taken.
 */
import { describe, expect, it } from 'vitest';
import { FEATURES } from '../src/app/features';
import {
  VIGIL_BELL_TOLLS, VIGIL_BRAZIERS, VIGIL_DEFEAT_SEC, VIGIL_EQUIPMENT, VIGIL_GUTTER_STEP_SEC, VIGIL_RIG, VIGIL_TELEGRAPH_DIM,
  VIGIL_TRANSITION_SEC, VIGIL_VIS_SCALE,
} from '../src/content/dungeons/ossuary/boss';
import { addField, fieldsView, type FieldKind } from '../src/sim/fields';
import { roomMap } from '../src/sim/dungeon/stamp';
import type { FxEvent, PowerFxKind } from '../src/sim/types';
import { MARKERS } from '../src/render/dungeon/ossuaryInteractables';
import { vigilFixtureLayout } from './fixtures/layouts';
import { makeChamberWorld } from './helpers/dungeonWorld';

// Compile-time pins (a signature change fails `tsc`).
const BOSS_EVENTS: Extract<FxEvent, { type: 'boss' }>['event'][] = ['enter', 'phase', 'defeated'];
const POWER_KINDS: PowerFxKind[] = ['thunder', 'moteBurst', 'eruption', 'rift'];
const FIELD_KINDS: FieldKind[] = ['emberLane', 'rift', 'mote'];

describe('the Vigil look and presentation clock (content/dungeons/ossuary/boss.ts)', () => {
  it('rig parts, scale and timings D animates from FxEvent boss', () => {
    expect(VIGIL_RIG).toBe('grave_knight');
    expect(VIGIL_VIS_SCALE).toBe(1.6);
    expect(Object.values(VIGIL_EQUIPMENT)).toEqual(['vigil_crest', 'vigil_cape', 'vigil_ember_blade']);
    expect([VIGIL_TRANSITION_SEC, VIGIL_BELL_TOLLS, VIGIL_BRAZIERS, VIGIL_DEFEAT_SEC, VIGIL_GUTTER_STEP_SEC, VIGIL_TELEGRAPH_DIM]).toEqual([1.5, 3, 6, 2, 0.25, 0.3]);
    // Six braziers guttering 0.25 s apart fit inside the 2.0 s defeat presentation.
    expect((VIGIL_BRAZIERS - 1) * VIGIL_GUTTER_STEP_SEC).toBeLessThan(VIGIL_DEFEAT_SEC);
    expect([BOSS_EVENTS.length, POWER_KINDS.length, FIELD_KINDS.length]).toEqual([3, 4, 3]);
  });
});

describe('fields are state D reads (sim/fields.ts)', () => {
  it('a pending ember lane is listed before it burns, with its shape in the world frame', () => {
    const { w, hero } = makeChamberWorld();
    const from = { x: hero!.pos.x - 3, y: hero!.pos.y };
    addField(w, { kind: 'emberLane', owner: null, hurts: 'player', shape: { kind: 'lane', from, dir: { x: 1, y: 0 }, length: 6, width: 1.4 }, startAt: w.time + 1.2, duration: 3, tickEvery: 0.5, spec: null });
    const v = fieldsView(w);
    expect(v).toHaveLength(1);
    expect(v[0]).toMatchObject({ kind: 'emberLane', ownerId: null, startAt: w.time + 1.2, until: w.time + 4.2, shape: { kind: 'lane', width: 1.4, length: 6 } });
    expect(fieldsView(makeChamberWorld().w)).toHaveLength(0);
  });
});

describe('the arena chamber and markers', () => {
  it("the arena is 34 × 34 with the W0 rectangle stamp's four cell lights (B's template brings the six braziers); its marker is 'boss'", () => {
    const l = vigilFixtureLayout();
    const map = roomMap(l, l.boss!);
    expect([map.width, map.height, map.theme]).toEqual([34, 34, 'ossuary']);
    expect(map.lights).toHaveLength(4);
    expect(map.props.filter((p) => p.kind === 'brazier')).toHaveLength(0);
    expect(l.rooms.find((r) => r.id === l.boss)!.marker).toBe('boss');
    expect(MARKERS).toContain('boss');
  });

  it("the floor view stays 'preview' (owner ruling item 7): PLAN §4.9 cut item 1 taken", () => {
    expect(FEATURES.floorView).toBe('preview');
  });
});
