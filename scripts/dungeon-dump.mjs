#!/usr/bin/env node
/**
 * Dump the loot-ci layouts (owner: stream B; M2_PLAN §3.3, SPEC §4.13): writes tests/fixtures/layouts/ci/01.json …
 * 20.json — `generateFloor` of each `CI_LAYOUT_SET` entry (tests/fixtures/layouts/ci/index.ts) — by running the
 * env-gated writer in tests/dungeon-dump.test.ts (plain node cannot import the TypeScript generator).
 *
 * Usage: node scripts/dungeon-dump.mjs        (then commit the JSON files; A re-baselines loot-ci)
 * Re-dump only with a GEN_VERSION bump (a lead decision); tests/dungeon-dump.test.ts fails on drift otherwise.
 */
import { spawnSync } from 'node:child_process';

const r = spawnSync('npx', ['vitest', 'run', 'tests/dungeon-dump.test.ts'], {
  stdio: 'inherit',
  env: { ...process.env, HC_DUNGEON_DUMP: '1' },
  shell: process.platform === 'win32',
});
process.exit(r.status ?? 1);
