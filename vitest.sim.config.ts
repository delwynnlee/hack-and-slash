/**
 * Balance simulation harness (`npm run sim`): headless full-lab runs with scripted bots plus
 * controlled TTK / DPS scenarios, written to docs/SIM_REPORT.md. Kept out of `npm test` (which only
 * collects tests/**\/*.test.ts). Tune the run with SIM_SEEDS, SIM_TIERS, SIM_BOTS, SIM_OUT.
 *
 * M2 (SPEC §12.1, §12.3): every `tests/balance/*.sim.ts` is collected, so the M2 sims (loot.sim — writes
 * docs/LOOT_REPORT.md —, curve.sim, dungeon-gen.sim, dungeon.sim, boss.sim) join by file name alone. Sims
 * never gate a deploy; `npm test` stays ≤ 120 s on CI with every single M2 test ≤ 10 s.
 */
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/balance/**/*.sim.ts'],
    environment: 'node',
    testTimeout: 60 * 60 * 1000,
    hookTimeout: 60 * 1000,
    reporters: ['default'],
  },
});
