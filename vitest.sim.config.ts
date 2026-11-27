/**
 * Balance simulation harness (`npm run sim`): headless full-lab runs with scripted bots plus
 * controlled TTK / DPS scenarios, written to docs/SIM_REPORT.md. Kept out of `npm test` (which only
 * collects tests/**\/*.test.ts). Tune the run with SIM_SEEDS, SIM_TIERS, SIM_BOTS, SIM_OUT.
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
