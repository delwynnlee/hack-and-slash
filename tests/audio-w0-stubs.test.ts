/**
 * The remaining W0 stub SFX recipes (SPEC §2.3, §11.3; stream F). Inc 1 replaced the 15 loot / urn / chest /
 * equip / level / salvage stubs with real recipes (tests/audio-routing-m2.test.ts pins them and the +25 %
 * boot-bake budget); the 10 ids of Inc 2–4 keep their ≈ 10 ms stubs. Every M2 id is baked after every M1 sound.
 * Inc 2 W0 delta (lead): + 'trapdoor_hollow' and 'room_bell' (27 M2 ids, 12 stubs); F replaces the Inc 2 stubs.
 */
import { describe, expect, it } from 'vitest';
import { BAKE_ORDER, SOUNDS } from '../src/audio/synth/catalog';
import { M2_SFX_IDS, M2_STUB_IDS, STUB_DURATION } from '../src/audio/synth/recipes/m2stubs';

describe('audio/synth M2 stub recipes', () => {
  it('the 12 later-increment ids keep a ≈ 10 ms stub; every M2 id is baked after every M1 sound', () => {
    expect(M2_SFX_IDS).toHaveLength(27);
    expect(M2_STUB_IDS).toHaveLength(12);
    for (const id of M2_STUB_IDS) {
      expect(M2_SFX_IDS).toContain(id);
      expect(SOUNDS[id].duration).toBe(STUB_DURATION);
    }
    const firstM2 = Math.min(...M2_SFX_IDS.map((id) => BAKE_ORDER.indexOf(id)));
    expect(firstM2).toBe(BAKE_ORDER.length - M2_SFX_IDS.length);
  });
});
