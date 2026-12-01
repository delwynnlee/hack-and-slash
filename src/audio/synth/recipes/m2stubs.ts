/**
 * W0 STUB recipes for every M2 SfxId (SPEC §2.3, §11.3). PLACEHOLDERS: each is one ≈ 10 ms, very quiet
 * sine tick (−24 dB after normalisation), so the catalogue stays exhaustive over SfxId without growing the
 * boot bake (each stub bakes 160 samples at RATE_LO). They are baked after every M1 sound (catalog.ts
 * appends them last, behind URGENT), and the M1 lab never plays them.
 *
 * Stream F replaces them with real recipes in `recipes/{loot,dungeon,forge,boss}.ts` (procedural, listed
 * in ASSET_MANIFEST as procedural-placeholder), keeping the total boot bake ≤ M1 + 25 % and
 * `prepareForRun` ≤ 16 ms (SPEC §11.3, report v3 logs both). Remove an id from M2_STUB_IDS when its real
 * recipe lands.
 */
import type { SfxId } from '../../../sim/types';
import { PRIORITY, RATE_LO, sound, type Recipe, type SoundDef } from '../types';

/**
 * The M2 sound ids that still use a stub recipe (Inc 1: the 15 loot / urn / chest / equip / level / salvage ids
 * have real recipes in recipes/{loot,dungeon,forge}.ts; Inc 2 (F): the doors, trapdoor, hollow step, stairs, font,
 * room bell and Enhance in recipes/{dungeon,forge}.ts; these arrive with Inc 3–4: the Vigil's bell, phase, choir and
 * ember lane (Inc 3, F's recipes/boss.ts; the Inc 3 W0 delta added `boss_choir` and `ember_lane`), Socket and Seal (Inc 4)).
 */
export const M2_STUB_IDS = [
  'boss_bell', 'boss_phase', 'forge_socket', 'forge_seal', 'boss_choir', 'ember_lane',
] as const satisfies readonly SfxId[];

/**
 * Every M2 sound id (Inc 1 W0's 25 + the Inc 2 W0 delta's 2 + the Inc 3 W0 delta's 2, SPEC §2.3), stubbed or real: all
 * are baked after every M1 sound.
 */
export const M2_SFX_IDS = [
  'loot_drop_common', 'loot_drop_magic', 'loot_drop_rare', 'loot_drop_legendary', 'loot_drop_mythic',
  'loot_pickup', 'loot_gather', 'loot_reveal', 'currency_pickup', 'ui_bag_full', 'ui_equip',
  'chest_open', 'urn_break', 'door_seal', 'door_open', 'trapdoor_reveal', 'stairs_descend', 'font_drink',
  'level_up', 'boss_bell', 'boss_phase', 'forge_salvage', 'forge_enhance', 'forge_socket', 'forge_seal',
  'trapdoor_hollow', 'room_bell', 'boss_choir', 'ember_lane',
] as const satisfies readonly SfxId[];
export type M2StubId = (typeof M2_STUB_IDS)[number];

/** Stub length (s): ≈ 10 ms. */
export const STUB_DURATION = 0.01;

/** A Hann-windowed 660 Hz sine over the whole buffer: click-free, deterministic, no RNG draw. */
const stubTick: Recipe = (out, sr) => {
  const n = out.length;
  const w = (2 * Math.PI * 660) / sr;
  for (let i = 0; i < n; i++) {
    const hann = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / Math.max(1, n - 1));
    out[i] = Math.sin(w * i) * hann;
  }
};

const STUB_DEF: SoundDef = sound(stubTick, {
  duration: STUB_DURATION, rate: RATE_LO, level: -24, maxVoices: 1, priority: PRIORITY.detail,
  pitchJitter: 0, volumeJitter: 0, spatial: false,
});

export const M2_STUB_SOUNDS = Object.fromEntries(M2_STUB_IDS.map((id) => [id, STUB_DEF])) as Record<M2StubId, SoundDef>;
