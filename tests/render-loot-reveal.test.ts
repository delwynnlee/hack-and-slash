/**
 * Veiled beams and the reveal ceremony (SPEC §7.6 Legendary / Mythic rows, §7.7 "Reveal ceremony (1.2 s)"). Owner:
 * stream D. The pure timeline (render/loot/reveal.ts) and the real LootLayer in node with stub textures.
 *  - the veiled looks are SPEC §7.6's (Legendary 3.6 u ember beam, flame crest, 1.2 s pulse, light 2.6; Mythic 4.0 u
 *    pale-void beam, crimson rim, broken halo, light 3.2; label "Veiled relic") — the Mythic's is the procedural
 *    fallback of PLAN §4.9 cut item 2;
 *  - the ceremony: beam collapse 0.25 s → bloom 4 u for 0.4 s (capped by reducedFlashes) → the label unveils the real
 *    name, 1.2 s in all, played in the taken item's place (the reveal and the pickup arrive in the same step).
 */
import { Texture } from 'pixi.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VEILED_TITLE } from '../src/content/items/names';
import { Camera } from '../src/render/camera';
import { LightBuffer } from '../src/render/lighting/Lighting';
import { labelText } from '../src/render/loot/labels';
import { LootLayer, type LootFrame } from '../src/render/loot/LootLayer';
import {
  REVEAL_BLOOM_A, REVEAL_BLOOM_A_REDUCED, REVEAL_BLOOM_SEC, REVEAL_BLOOM_U, REVEAL_COLLAPSE_SEC, REVEAL_SEC, revealLook,
} from '../src/render/loot/reveal';
import { RARITY_STYLE } from '../src/render/loot/style';
import type { TextureBank } from '../src/render/paint/bank';
import type { GroundItem, LootView } from '../src/sim/loot/types';
import type { FxEvent } from '../src/sim/types';
import { veiledNamedItem } from './fixtures/items/sampleNamed';

const bank = { tex: () => Texture.WHITE, entry: () => null } as unknown as TextureBank;

describe('veiled beams (SPEC §7.6)', () => {
  it('Legendary and Mythic keep their SPEC look; the label is "Veiled relic"', () => {
    expect(RARITY_STYLE.legendary).toMatchObject({ color: 0xe07a2a, shape: 'flame', ground: 'beam', beamU: 3.6, lightU: 2.6, pulseSec: 1.2 });
    expect(RARITY_STYLE.mythic).toMatchObject({ color: 0xe8e0ff, rim: 0xc2304a, shape: 'halo', ground: 'beam', beamU: 4.0, lightU: 3.2 });
    expect(labelText(veiledNamedItem('stormSworn'), 'full')).toBe(VEILED_TITLE);
    expect(labelText(veiledNamedItem('lastMartyr'), 'compact')).toBe(VEILED_TITLE);
  });
});

describe('the reveal ceremony timeline (SPEC §7.7)', () => {
  it('collapse → bloom → unveil, 1.2 s in all', () => {
    expect(REVEAL_SEC).toBe(1.2);
    expect([REVEAL_COLLAPSE_SEC, REVEAL_BLOOM_SEC, REVEAL_BLOOM_U]).toEqual([0.25, 0.4, 4]);
    const at = (t: number): ReturnType<typeof revealLook> => revealLook(t, false);
    expect(at(0)).toMatchObject({ beamK: 1, beamW: 1, bloomA: 0, labelA: 0, veiledA: 1, done: false });
    expect(at(0.2).beamK).toBeLessThan(at(0.1).beamK);
    expect(at(0.2).veiledA).toBeLessThan(1);
    expect(at(0.3)).toMatchObject({ beamK: 0, labelA: 0 });
    expect(at(0.3).bloomA).toBeGreaterThan(0);
    let maxR = 0, maxA = 0;
    for (let t = 0.25; t < 0.65; t += 0.01) { maxR = Math.max(maxR, at(t).bloomR); maxA = Math.max(maxA, at(t).bloomA); }
    expect(maxR).toBeGreaterThan(REVEAL_BLOOM_U * 0.95);
    expect(maxR).toBeLessThanOrEqual(REVEAL_BLOOM_U);
    expect(maxA).toBeCloseTo(REVEAL_BLOOM_A, 1);
    expect(at(0.7)).toMatchObject({ bloomA: 0, beamK: 0 });
    expect(at(0.7).labelA).toBeGreaterThan(0);
    expect(at(0.9).labelA).toBe(1);
    expect(at(1.19).labelA).toBeLessThan(0.2);
    expect(at(1.2).done).toBe(true);
  });

  it('reducedFlashes caps the bloom (never a full flash) and keeps the timeline', () => {
    let maxA = 0;
    for (let t = 0; t < 1.2; t += 0.01) maxA = Math.max(maxA, revealLook(t, true).bloomA);
    expect(maxA).toBeLessThanOrEqual(REVEAL_BLOOM_A_REDUCED + 1e-9);
    expect(REVEAL_BLOOM_A_REDUCED).toBeLessThan(REVEAL_BLOOM_A / 2);
    expect(revealLook(0.9, true).labelA).toBe(1);
  });
});

interface CeremonyInternals { ceremonies: { active: boolean; name: string; bloom: { alpha: number; visible: boolean }; label: { str: string; root: { visible: boolean } }; veiled: { str: string; root: { visible: boolean } } }[] }

describe('LootLayer plays the ceremony in the taken item\'s place', () => {
  // Node has no canvas for BitmapText metrics: the plate fill only records its string here (the layout code is
  // covered by render-loot-layout; the ceremony's timing and strings are what this test checks).
  beforeEach(() => {
    vi.spyOn(LootLayer.prototype as unknown as { fillLabel: (lv: { str: string }, s: string) => void }, 'fillLabel')
      .mockImplementation((lv: { str: string }, s: string) => { lv.str = s; });
  });
  afterEach(() => { vi.restoreAllMocks(); });

  function frame(cam: Camera, view: LootView | null, reducedFlashes: boolean): LootFrame {
    return { view, simTime: 10, clock: 10, dt: 1 / 60, cam, hero: { x: 5, y: 5 }, sealed: false, roomId: null, labelSize: 'standard', reducedFlashes, lights: new LightBuffer(), bag: null };
  }

  for (const reduced of [false, true]) {
    it(`a Legendary is revealed: veiled label out, bloom, then its name (reducedFlashes ${reduced})`, () => {
      const layer = new LootLayer(bank, null);
      const cam = new Camera();
      cam.setViewport(852, 393);
      const g: GroundItem = { gid: 1, item: veiledNamedItem('stormSworn'), pos: { x: 6, y: 5 }, from: { x: 6, y: 5 }, landAt: 0, roomId: 0, hidden: false, state: 'ground' };
      const list: GroundItem[] = [g];
      const view = { ground: list, currency: [], version: 1 } as unknown as LootView;
      const f = frame(cam, view, reduced);
      layer.update(f);
      expect(layer.stats.items).toBe(1);
      // The sim takes it (revealed copy) and emits 'reveal' then 'pickup' in the same step.
      const revealed = { ...g.item, veiled: false };
      g.item = revealed;
      g.state = 'taken';
      const evs: FxEvent[] = [
        { type: 'loot', phase: 'reveal', gid: 1, uid: revealed.uid, rarity: 'legendary', veiled: true, pos: { ...g.pos }, method: 'walk' },
        { type: 'loot', phase: 'pickup', gid: 1, uid: revealed.uid, rarity: 'legendary', veiled: false, pos: { ...g.pos }, method: 'walk' },
      ];
      layer.handleFx(evs, cam, null, { x: 400, y: 200 }, reduced);
      list.length = 0;
      (view as unknown as { version: number }).version++;
      const C = (layer as unknown as CeremonyInternals).ceremonies;
      expect(C.filter((c) => c.active)).toHaveLength(1);
      expect(C[0].name).toBe(labelText(revealed, 'full'));
      expect(C[0].name).not.toBe(VEILED_TITLE);
      let bloomMax = 0, sawVeiled = false, sawName = false, frames = 0;
      while (C[0].active && frames < 200) {
        layer.update(f);
        frames++;
        if (C[0].bloom.visible) bloomMax = Math.max(bloomMax, C[0].bloom.alpha);
        if (C[0].veiled.root.visible && C[0].veiled.str === VEILED_TITLE) sawVeiled = true;
        if (C[0].label.root.visible && C[0].label.str === C[0].name) sawName = true;
        if (frames === 1) expect(layer.stats.items).toBe(0);
      }
      expect(frames).toBeGreaterThanOrEqual(Math.floor(REVEAL_SEC * 60) - 1);
      expect(frames).toBeLessThanOrEqual(Math.ceil(REVEAL_SEC * 60) + 1);
      expect(sawVeiled).toBe(true);
      expect(sawName).toBe(true);
      expect(bloomMax).toBeGreaterThan(0);
      expect(bloomMax).toBeLessThanOrEqual((reduced ? REVEAL_BLOOM_A_REDUCED : REVEAL_BLOOM_A) + 1e-9);
      expect(layer.stats.ceremonies).toBe(0);
      expect(C[0].label.root.visible).toBe(false);
      layer.destroy();
    });
  }

  it('two reveals at once both play; a third reuses the oldest; clear stops them', () => {
    const layer = new LootLayer(bank, null);
    const cam = new Camera();
    cam.setViewport(852, 393);
    const ev = (gid: number): FxEvent => ({ type: 'loot', phase: 'reveal', gid, uid: `u${gid}`, rarity: 'mythic', veiled: true, pos: { x: gid, y: 2 }, method: 'tap' });
    layer.handleFx([ev(1), ev(2)], cam, null, null, false);
    layer.update(frame(cam, null, false));
    expect(layer.stats.ceremonies).toBe(2);
    layer.handleFx([ev(3)], cam, null, null, false);
    layer.update(frame(cam, null, false));
    expect(layer.stats.ceremonies).toBe(2);
    layer.clear();
    expect(layer.stats.ceremonies).toBe(0);
    layer.destroy();
  });
});
