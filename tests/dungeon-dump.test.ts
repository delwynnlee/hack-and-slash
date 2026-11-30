/**
 * The committed loot-ci layouts (tests/fixtures/layouts/ci/01.json … 20.json; SPEC §4.13, M2_PLAN §3.3 B) and their
 * writer. `node scripts/dungeon-dump.mjs` runs this file with HC_DUNGEON_DUMP=1, which (re)writes the 20 dumps of
 * `CI_LAYOUT_SET` from `generateFloor` (plain node cannot import TS; the HC_IDS_OUT pattern, W0 hand-off §2 B). Without
 * the variable it is the drift guard: every committed dump equals today's generator for its entry, so a generator or
 * template change shows up here (re-dump, and A re-baselines loot-ci, only with a GEN_VERSION bump — lead decision).
 */
import { describe, expect, it } from 'vitest';
import { generateFloor } from '../src/sim/dungeon/generate';
import { CI_LAYOUT_SET, ciLayouts } from './fixtures/layouts/ci';
import { REPO_ROOT, env, fs, path } from './helpers/node';

const DIR = path.join(REPO_ROOT, 'tests', 'fixtures', 'layouts', 'ci');
const file = (k: number): string => path.join(DIR, `${String(k + 1).padStart(2, '0')}.json`);

describe('loot-ci layout dumps (B)', () => {
  it.runIf(!!env.HC_DUNGEON_DUMP)('writes tests/fixtures/layouts/ci/01..20.json from generateFloor', () => {
    CI_LAYOUT_SET.forEach((e, k) => fs.writeFileSync(file(k), `${JSON.stringify(generateFloor(e.runSeed, e.descent, e.floor))}\n`));
    expect(CI_LAYOUT_SET.every((_, k) => fs.existsSync(file(k)))).toBe(true);
  });

  it.skipIf(!!env.HC_DUNGEON_DUMP)('the 20 committed dumps exist and equal today\'s generator (drift guard)', () => {
    expect(CI_LAYOUT_SET).toHaveLength(20);
    const dumps = ciLayouts();
    expect(dumps).toHaveLength(20);
    CI_LAYOUT_SET.forEach((e, k) => {
      expect(fs.existsSync(file(k)), file(k)).toBe(true);
      expect(dumps[k], `ci/${k + 1}`).toEqual(generateFloor(e.runSeed, e.descent, e.floor));
    });
  });
});
