/**
 * W0 expectations of stream F's stub SFX recipes (M2_PLAN §2.4; SPEC §2.3, §11.3): every M2 id has a ≈ 10 ms stub,
 * baked after every M1 sound. Seeded by the lead at W0; OWNER: stream F. Replace it when the real recipes land
 * (keep "baked after every M1 sound" and the +25 % boot-bake budget in `audio-routing-m2`).
 */
import { describe, expect, it } from 'vitest';
import { BAKE_ORDER, SOUNDS } from '../src/audio/synth/catalog';
import { M2_STUB_IDS, STUB_DURATION } from '../src/audio/synth/recipes/m2stubs';

describe('audio/synth M2 stub recipes (F after W0)', () => {
  it('every M2 id has a ≈ 10 ms stub, baked after every M1 sound', () => {
    expect(M2_STUB_IDS).toHaveLength(25);
    const first = BAKE_ORDER.indexOf(M2_STUB_IDS[0]);
    for (const id of M2_STUB_IDS) {
      expect(SOUNDS[id].duration).toBe(STUB_DURATION);
      expect(BAKE_ORDER.indexOf(id)).toBeGreaterThanOrEqual(first);
    }
    expect(first).toBe(BAKE_ORDER.length - M2_STUB_IDS.length);
  });
});
