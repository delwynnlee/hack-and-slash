/**
 * The remaining W0 stub SFX recipes and the Inc 2 real ones (SPEC §2.3, §6.2, §6.8, §6.9, §11.3; stream F). Inc 1
 * replaced the 15 loot / urn / chest / equip / level / salvage stubs (tests/audio-routing-m2.test.ts pins them and the
 * +25 % boot-bake budget); Inc 2 replaced the doors, trapdoor, the hollow step, stairs, font, room bell and Enhance
 * (recipes/dungeon.ts, recipes/forge.ts). The 6 ids of Inc 3–4 keep their ≈ 10 ms stubs (the Inc 3 W0 delta added
 * `boss_choir` and `ember_lane` beside `boss_bell` / `boss_phase`; F replaces the four Vigil stubs in Inc 3). Every M2 id
 * is baked after every M1 sound.
 */
import { describe, expect, it } from 'vitest';
import { BAKE_ORDER, BANK_IDS, SOUNDS } from '../src/audio/synth/catalog';
import { M2_SFX_IDS, M2_STUB_IDS, STUB_DURATION } from '../src/audio/synth/recipes/m2stubs';
import { renderSound } from '../src/audio/synth/render';

/** The Inc 2 ids that now have real recipes. */
const REAL_INC2 = ['door_seal', 'door_open', 'trapdoor_reveal', 'trapdoor_hollow', 'stairs_descend', 'font_drink', 'room_bell', 'forge_enhance'] as const;

const peakOf = (b: Float32Array): number => { let p = 0; for (const v of b) p = Math.max(p, Math.abs(v)); return p; };

describe('audio/synth M2 stub recipes', () => {
  it('the 6 later-increment ids keep a ≈ 10 ms stub; every M2 id is baked after every M1 sound', () => {
    expect(M2_SFX_IDS).toHaveLength(29);
    expect([...M2_STUB_IDS]).toEqual(['boss_bell', 'boss_phase', 'forge_socket', 'forge_seal', 'boss_choir', 'ember_lane']);
    for (const id of M2_STUB_IDS) {
      expect(M2_SFX_IDS).toContain(id);
      expect(SOUNDS[id].duration).toBe(STUB_DURATION);
    }
    const firstM2 = Math.min(...M2_SFX_IDS.map((id) => BAKE_ORDER.indexOf(id)));
    expect(firstM2).toBe(BAKE_ORDER.length - M2_SFX_IDS.length);
  });
});

describe('Inc 2 recipes (doors, trapdoor, stairs, font, room bell, Enhance)', () => {
  it('are real, audible, deterministic and bake within the M1 + 25 % budget', () => {
    for (const id of REAL_INC2) {
      expect(M2_STUB_IDS as readonly string[]).not.toContain(id);
      const def = SOUNDS[id];
      expect(def.duration, id).toBeGreaterThan(STUB_DURATION);
      const a = renderSound(id, def, 0);
      expect(peakOf(a), id).toBeGreaterThan(0.05);
      const b = renderSound(id, def, 0);
      expect(Array.from(b), id).toEqual(Array.from(a));
    }
    const m2 = new Set<string>(M2_SFX_IDS);
    let m1Samples = 0, m2Samples = 0;
    for (const id of BANK_IDS) {
      const d = SOUNDS[id];
      const n = d.duration * d.rate * d.variations;
      if (m2.has(id)) m2Samples += n; else m1Samples += n;
    }
    expect(m2Samples / m1Samples).toBeLessThanOrEqual(0.25);
  });

  it('the trapdoor tell stays a short, quiet footstep (≤ once per 1.2 s from the director); the room bell is a distant detail', () => {
    const hollow = SOUNDS.trapdoor_hollow;
    expect(hollow.duration).toBeLessThanOrEqual(0.35);
    expect(hollow.level).toBeLessThanOrEqual(-12);
    expect(hollow.variations).toBe(2);
    expect(SOUNDS.room_bell.spatial).toBe(false);
    expect(SOUNDS.room_bell.level).toBeLessThanOrEqual(-12);
    // The shell plays stairs_descend at the transition (non-spatial, never dropped under load).
    expect(SOUNDS.stairs_descend.spatial).toBe(false);
    expect(SOUNDS.stairs_descend.priority).toBe(SOUNDS.forge_enhance.priority);
  });
});
