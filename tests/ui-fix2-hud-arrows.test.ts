/**
 * Fix round 2, UI-4 (SPEC §10 "Per-frame allocation: none in … HUD"): between encounters the HUD's loot-arrow
 * rarity store must not be cleared every frame while it is already empty. `Map.prototype.clear` allocates a new
 * backing table on each call in V8, and in JSC once the map has ever held an entry, so an unconditional clear()
 * allocated on every intermission frame. The real `Hud.prototype.updateEdgeArrows` runs on an instance built with
 * Object.create (the suite has no DOM library), with the ground list of `lootView` mocked.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Rarity } from '../src/sim/types';

const ground: { gid: number; state: string; hidden: boolean; roomId: number; pos: { x: number; y: number }; item: { rarity: Rarity } }[] = [];
vi.mock('../src/sim/loot/runtime', () => ({ lootView: () => ({ ground }) }));

import { computeLayout } from '../src/input/math/layout';
import { Hud } from '../src/ui/Hud';
import { edgeFrame } from '../src/ui/hud/offscreen';

interface Probe {
  updateEdgeArrows(w: unknown): void;
  lootRarity: Map<number, Rarity>;
  rarityOf(id: number): Rarity | null;
  shown: { ids: number[]; rarities: (string | null)[]; hides: number };
}

/** A Hud with only what updateEdgeArrows reads (frame, camera, pools, edge arrows stand-in). */
function makeHud(): Probe {
  const h = Object.create(Hud.prototype) as Record<string, unknown>;
  const W = 874, H = 402, safe = { top: 0, left: 62, right: 62, bottom: 21 };
  const layout = computeLayout({ width: W, height: H, safe, controlScale: 1, leftHanded: false });
  h.frame = edgeFrame(W, H, safe, layout, false, true);
  h.frameBanner = edgeFrame(W, H, safe, layout, true, true);
  h.frameDirty = false;
  h.camera = {
    worldToScreen: () => { throw new Error('project() is used'); },
    project: (x: number, y: number, _z: number, out: { x: number; y: number }) => { out.x = 437 + x * 30; out.y = 201 + y * 15; return out; },
  };
  h.banner = { on: false };
  h.offTargets = []; h.offPool = []; h.arrows = [];
  h.scratchA = { x: 0, y: 0 }; h.scratchB = { x: 0, y: 0 };
  const lootRarity = new Map<number, Rarity>();
  h.lootRarity = lootRarity;
  h.edgeWorld = null;
  h.isElite = () => false;
  h.rarityOf = (id: number): Rarity | null => (id < 0 ? lootRarity.get(id) ?? null : null);
  const shown = { ids: [] as number[], rarities: [] as (string | null)[], hides: 0 };
  h.shown = shown;
  h.edge = {
    hide: () => { shown.hides++; },
    update: (arrows: { id: number }[], _elite: unknown, rarityOf: (id: number) => string | null) => {
      shown.ids = arrows.map((a) => a.id);
      shown.rarities = arrows.map((a) => rarityOf(a.id));
    },
  };
  return h as unknown as Probe;
}

const player = { id: 1, alive: true, pos: { x: 0, y: 0 }, team: 'player', kind: 'player' };
/** A courtyard intermission: dungeon mode, nothing sealed, no foes (the loot-arrow branch). */
const world = {
  entities: [player], playerId: 1, player: () => player, get: () => undefined,
  director: {
    mode: 'dungeon', phase: 'intermission', enemiesAlive: 0, enemiesRemainingInWave: 0,
    dungeon: { areaId: 'courtyard', roomId: 0, sealed: false, roomsCleared: 3, roomsTotal: 6 },
  },
};
/** Far to the right of the hero: off screen (x = 437 + 40 × 30). */
const rare = { gid: 7, state: 'ground', hidden: false, roomId: 0, pos: { x: 40, y: 2 }, item: { rarity: 'rare' as Rarity } };

afterEach(() => { vi.restoreAllMocks(); ground.length = 0; });

describe('UI-4: HUD loot arrows between encounters allocate nothing while no Rare is off screen', () => {
  it('600 intermission frames with nothing on the ground never call Map.clear', () => {
    const h = makeHud();
    const clear = vi.spyOn(Map.prototype, 'clear');
    for (let i = 0; i < 600; i++) h.updateEdgeArrows(world);
    expect(clear).toHaveBeenCalledTimes(0);
    expect(h.shown.hides).toBe(600);
  });

  it('an off-screen Rare still gets its rarity arrow; once it is gone the store is cleared once, then left alone', () => {
    const h = makeHud();
    ground.push(rare);
    for (let i = 0; i < 3; i++) h.updateEdgeArrows(world);
    expect(h.shown.ids).toEqual([-7]);
    expect(h.shown.rarities).toEqual(['rare']);
    expect(h.rarityOf(-7)).toBe('rare');
    ground.length = 0; // picked up
    const clear = vi.spyOn(Map.prototype, 'clear');
    for (let i = 0; i < 600; i++) h.updateEdgeArrows(world);
    expect(clear).toHaveBeenCalledTimes(1);
    expect(h.rarityOf(-7)).toBeNull();
  });
});
