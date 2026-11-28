/**
 * Contract checks of stream B's room director that outlive the W0 stubs (M2_PLAN §2.4; SPEC §2.9, §6.8), plus the
 * shape of the shared HUD fixture tests/fixtures/dungeonHud.ts. Seeded by the lead at W0; OWNER: stream B. The
 * director is real since Inc 1 (behaviour: tests/dungeon-courtyard.test.ts); what stays here is "a lab world is
 * untouched" (the lab never runs the room director) and the fixture shape E's HUD tests rely on.
 */
import { describe, expect, it } from 'vitest';
import { createArenaMap, startLab } from '../src/sim/arena';
import { COURTYARD_ENCOUNTERS, dungeonHud, interactables, updateDungeon } from '../src/sim/dungeon/director';
import { World } from '../src/sim/world';
import { courtyardHud, courtyardHud3of6, courtyardHudBetween, courtyardHudCleared } from './fixtures/dungeonHud';
import { worldHash } from './helpers/simHash';

describe('sim/dungeon/director in a lab world (B)', () => {
  it('updateDungeon changes nothing in a lab world; no interactables; no HUD state', () => {
    const w = new World(createArenaMap(), 3);
    startLab(w, { tier: 'hollow', seed: 3 });
    const h = worldHash(w);
    updateDungeon(w, 1 / 60);
    expect(worldHash(w)).toBe(h);
    expect(interactables(w)).toEqual([]);
    expect(dungeonHud(w)).toBeNull();
  });
});

describe('tests/fixtures/dungeonHud.ts (B after W0)', () => {
  it('courtyard states: 3/6 sealed with 5 left, between encounters, cleared with the run-end exit', () => {
    expect(courtyardHud3of6()).toMatchObject({ areaId: 'courtyard', descent: 0, roomsCleared: 3, roomsTotal: COURTYARD_ENCOUNTERS, sealed: true, remaining: 5, areaLevel: 3, exit: null });
    expect(courtyardHudBetween()).toMatchObject({ sealed: false, remaining: 0, exit: null });
    expect(courtyardHudCleared().exit).toEqual({ kind: 'runEnd', result: 'cleared' });
    expect(courtyardHud()).not.toBe(courtyardHud());
  });
});
