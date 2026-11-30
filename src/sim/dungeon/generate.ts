/**
 * Floor generation (SPEC §6.5, §6.6, §14). Owner: stream B.
 *
 * Inc 2 W0 (lead): FINAL signatures; `generateFloor` is a documented STUB that returns the authored fallback floor of
 * its floor index (content/dungeons/ossuary/fallback.ts — the same data as tests/fixtures/layouts/floor<N>.json) with
 * `runSeed`, `descent` and that Descent's area level substituted, and the build's `genVersion` / `contentHash`. It is
 * pure, deterministic, never touches world.rng and ignores the seed for topology, so F's transitions, A's harness and
 * D / E previews have real 12–13-room floors from day 2. B replaces the body with the generator of SPEC §6.5 (seeded
 * `hashString('oss:' + GEN_VERSION + ':' + runSeed + ':' + descent + ':' + floor)`); the fallback stays its step-10
 * authored fallback.
 *
 * `contentHash` (SPEC §6.6) hashes only the generator inputs that change layouts (templates, recipe, generator
 * constants), never the encounter tables (ENCOUNTER_VERSION, content/dungeons/ossuary/encounters.ts). W0 value 'w0'
 * (no templates exist); B computes the real hash once, lazily. A RunDoc saved against 'w0' then takes the "shifted"
 * fallback — harmless, no RunDoc ships before the Inc 2 integration.
 */
import { fallbackLayout } from '../../content/dungeons/ossuary/fallback';
import { ENCOUNTER_VERSION } from '../../content/dungeons/ossuary/encounters';
import type { DungeonLayout, DungeonVersions } from './types';

/** Revision-controlled (SPEC §14): 1 = Inc 2 (5 × 4 floors, floor 3 ends at the sealed Vigil gate); 2 in Inc 3. */
export const GEN_VERSION = 1;

/** W0 placeholder of the generator-input hash (B replaces it with the real, lazily computed hash). */
const W0_CONTENT_HASH = 'w0';

/** This build's versions (RunDoc stamps them; resume compares them, SPEC §8.5). */
export function dungeonVersions(): DungeonVersions {
  return { genVersion: GEN_VERSION, contentHash: W0_CONTENT_HASH, encounterVersion: ENCOUNTER_VERSION };
}

/**
 * The layout of Descent `descent`, floor `floor` of the expedition seeded `runSeed` (SPEC §6.5). W0 STUB: the authored
 * floor for `floor` (clamped to 1..3) with the inputs and versions substituted (its `hash` stays 'fallback-f<floor>'),
 * so `generateFloor(0, 1, n)` deep-equals tests/fixtures/layouts/floor<n>.json.
 */
export function generateFloor(runSeed: number, descent: number, floor: number): DungeonLayout {
  const layout = fallbackLayout(runSeed, descent, floor);
  const v = dungeonVersions();
  layout.genVersion = v.genVersion;
  layout.contentHash = v.contentHash;
  return layout;
}
