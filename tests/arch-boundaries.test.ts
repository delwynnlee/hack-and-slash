/**
 * Layer boundaries (SPEC §2.1, ARCHITECTURE.md "Layers"), checked on the real import graph of src/**.
 *
 * Rules (an edge allowed by a rule needs no allowlist entry):
 *  - every layer may import src/core and its own layer; src/core imports only src/core;
 *  - sim → content (data); sim NEVER imports render / input / audio / ui / app / meta / persist; no Math.random in sim;
 *  - content → sim TYPES only (a `types.ts` file, or a type-only import);
 *  - meta → sim/items/**, sim/loot/types.ts, sim/loot/ledger.ts (createLedger for a new HeroDoc; pure: it imports
 *    only core, content and sim types files), sim/loot/snapshots.ts (Inc 2 W0: the floor ground merge of RunDoc.ground,
 *    the same purity rule), sim/hero/types.ts, sim/dungeon/types.ts, content/** (never sim/world, render, ui, input,
 *    audio, app or persist);
 *  - persist → app/contracts.ts (the Settings contract), meta/types.ts (its types and its constants BAG_SIZE /
 *    RECOVERED_MAX; the file holds nothing else and imports only types); sim/items/types.ts, sim/types.ts as types only;
 *  - render → sim/** (read-only accessors), content/** (pure data: the icon manifest, painter parameters),
 *    app/contracts.ts; render/camera.ts → input/math/layout.ts; render/Renderer.ts → ui/hud/targetRule.ts (the M1
 *    cross imports of ARCHITECTURE.md);
 *  - input, audio → sim/types.ts, app/contracts.ts;
 *  - ui → sim/**, content/**, app/contracts.ts, meta/types.ts (types and its constants); ui/Hud.ts →
 *    input/math/layout.ts; ui NEVER imports render (icons arrive through the injected ItemIconProvider);
 *  - app and src/*.ts (the shell) may import anything.
 * Every relative import must resolve to a .ts file or name an asset (tests/helpers/imports.ts), so a spelling
 * such as `'../render/x.js'` cannot hide an edge.
 *
 * Every other cross-layer import must be on the frozen allowlist tests/fixtures/arch-allowlist.json (the imports
 * that existed at the M2 W0 tag). The test also fails on an allowlist entry that no longer exists, so the list
 * only shrinks. Adding an entry is a lead change recorded in ARCHITECTURE.md.
 */
import { describe, expect, it } from 'vitest';
import allowlist from './fixtures/arch-allowlist.json';
import { importGraph, layerOf, listTs, stripComments, type ImportEdge, type UnresolvedImport } from './helpers/imports';
import { env, fs, path, REPO_ROOT } from './helpers/node';

const ROOT = REPO_ROOT;
const unresolved: UnresolvedImport[] = [];
const edges = importGraph(ROOT, unresolved);

/** sim files meta may import besides src/sim/items/** (SPEC §2.1; ledger.ts: ARCHITECTURE.md "M2 import rules"). */
const META_SIM = new Set(['src/sim/loot/types.ts', 'src/sim/loot/ledger.ts', 'src/sim/loot/snapshots.ts', 'src/sim/hero/types.ts', 'src/sim/dungeon/types.ts']);
/** sim files meta may import that hold code: they must stay pure (core, content and sim types files only). */
const META_PURE_SIM = ['src/sim/loot/ledger.ts', 'src/sim/loot/snapshots.ts'];
const META_TYPES = 'src/meta/types.ts';
const M1_CROSS = new Set([
  'src/render/camera.ts>src/input/math/layout.ts',
  'src/render/Renderer.ts>src/ui/hud/targetRule.ts',
  'src/ui/Hud.ts>src/input/math/layout.ts',
]);

/** True when a rule (not the allowlist) allows the edge. */
function allowedByRule(e: ImportEdge): boolean {
  const from = layerOf(e.from);
  const to = layerOf(e.to);
  if (M1_CROSS.has(`${e.from}>${e.to}`)) return true;
  if (from === 'app' || from === 'root') return true;
  if (to === 'core' || from === to) return true;
  switch (from) {
    case 'core': return false;
    case 'sim': return to === 'content';
    case 'content': return to === 'sim' && (e.typeOnly || e.to.endsWith('/types.ts'));
    case 'meta': return to === 'content' || (to === 'sim' && (e.to.startsWith('src/sim/items/') || META_SIM.has(e.to)));
    case 'persist':
      return e.to === 'src/app/contracts.ts' || e.to === META_TYPES
        || (e.typeOnly && (e.to === 'src/sim/items/types.ts' || e.to === 'src/sim/types.ts'));
    case 'render': return to === 'sim' || to === 'content' || e.to === 'src/app/contracts.ts';
    case 'input':
    case 'audio': return e.to === 'src/sim/types.ts' || e.to === 'src/app/contracts.ts';
    case 'ui': return to === 'sim' || to === 'content' || e.to === 'src/app/contracts.ts' || e.to === META_TYPES;
    default: return false;
  }
}

const key = (e: { from: string; to: string }): string => `${e.from} → ${e.to}`;

describe('architecture boundaries', () => {
  it('parses a real graph (sanity)', () => {
    expect(edges.length).toBeGreaterThan(300);
    expect(edges.some((e) => e.from === 'src/sim/step.ts' && e.to === 'src/sim/loot/runtime.ts')).toBe(true);
    expect(edges.some((e) => e.from === 'src/sim/types.ts' && e.to === 'src/core/rng.ts' && e.typeOnly)).toBe(true);
  });

  it('every relative import resolves to a .ts file or names an asset (no edge hides behind its spelling)', () => {
    expect(unresolved.map((u) => `${u.from}: '${u.spec}'`)).toEqual([]);
  });

  it('every cross-layer import is allowed by a rule or by the frozen allowlist', () => {
    const allowed = new Set(allowlist.entries.map(key));
    const bad = edges.filter((e) => !allowedByRule(e) && !allowed.has(key(e))).map(key);
    if (env.HC_ARCH_PRINT) {
      console.log(JSON.stringify(edges.filter((e) => !allowedByRule(e)).map((e) => ({ from: e.from, to: e.to })), null, 2));
    }
    expect([...new Set(bad)], 'new cross-layer imports (fix them, or ask the lead: ARCHITECTURE.md + allowlist)').toEqual([]);
  });

  it('the allowlist only shrinks: every entry still exists and still needs the list', () => {
    const live = new Set(edges.filter((e) => !allowedByRule(e)).map(key));
    const stale = allowlist.entries.map(key).filter((k) => !live.has(k));
    expect(stale, 'remove these entries from tests/fixtures/arch-allowlist.json').toEqual([]);
  });

  it('the simulation never imports presentation, app, meta or persist', () => {
    const banned = ['render', 'input', 'audio', 'ui', 'app', 'meta', 'persist'];
    const bad = edges.filter((e) => layerOf(e.from) === 'sim' && banned.includes(layerOf(e.to))).map(key);
    expect(bad).toEqual([]);
  });

  it('ui never imports render', () => {
    expect(edges.filter((e) => layerOf(e.from) === 'ui' && layerOf(e.to) === 'render').map(key)).toEqual([]);
  });

  it('meta is pure: never sim/world, render, ui, input, audio, app or persist', () => {
    const banned = ['render', 'ui', 'input', 'audio', 'app', 'persist'];
    const bad = edges.filter((e) => layerOf(e.from) === 'meta' && (banned.includes(layerOf(e.to)) || e.to === 'src/sim/world.ts')).map(key);
    expect(bad).toEqual([]);
  });

  it('what meta, ui and persist may import stays pure', () => {
    // meta/types.ts: types plus the constants BAG_SIZE / RECOVERED_MAX only (ui and persist import its values).
    const metaTypes = stripComments(fs.readFileSync(path.join(ROOT, META_TYPES), 'utf8'));
    expect(edges.filter((e) => e.from === META_TYPES && !e.typeOnly).map(key), 'meta/types.ts imports types only').toEqual([]);
    expect(/\b(function|class|enum)\b/.test(metaTypes), 'meta/types.ts declares no code').toBe(false);
    expect(metaTypes.match(/\bexport\s+const\s+\w+\s*=\s*[^;]+;/g)?.filter((d) => !/=\s*-?[\d_.]+\s*;$/.test(d)) ?? [], 'meta/types.ts constants are numbers').toEqual([]);
    // sim/loot/ledger.ts (meta's createLedger) and sim/loot/snapshots.ts (Inc 2 W0: RunDoc.ground merge): core, content
    // and sim types files only.
    for (const file of META_PURE_SIM) {
      const out = edges.filter((e) => e.from === file);
      expect(out.length, `${file} exists and imports something`).toBeGreaterThan(0);
      expect(out.filter((e) => !(layerOf(e.to) === 'core' || layerOf(e.to) === 'content' || e.to.endsWith('/types.ts'))).map(key)).toEqual([]);
    }
  });

  it('no Math.random in src/sim (use world.rng or a keyed Rng): every sim file, every spelling', () => {
    const MATH_RANDOM = /\bMath\s*(?:\.\s*random\b|\[\s*['"`]random['"`]\s*\])|\{[^}]*\brandom\b[^}]*\}\s*=\s*(?:globalThis\s*\.\s*)?Math\b/;
    const simFiles = listTs(path.join(ROOT, 'src', 'sim')).map((abs) => path.relative(ROOT, abs).split(path.sep).join('/'));
    expect(simFiles.length).toBeGreaterThan(40);
    const offenders = simFiles.filter((f) => MATH_RANDOM.test(stripComments(fs.readFileSync(path.join(ROOT, f), 'utf8'))));
    expect(offenders).toEqual([]);
    for (const probe of ['Math.random()', 'Math [ "random" ]()', "Math['random']", 'const { random } = Math;', 'globalThis.Math.random()']) {
      expect(MATH_RANDOM.test(probe), probe).toBe(true);
    }
    expect(MATH_RANDOM.test('w.rng.random()')).toBe(false);
  });
});
