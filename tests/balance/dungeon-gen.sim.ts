/**
 * `npm run sim` — dungeon-gen.sim (SPEC §6.2, §6.6; M2_PLAN §3.7 C1): the 1 000-seed sweep (every template used, every
 * floor valid) and the 10 000-seed sweep (0 fallbacks, the retry histogram), and the role × R histogram asserted
 * against the SPEC §6.2 allocation within ± 3 points (mean rooms per floor × 100).
 *
 * Expected means follow from the allocation order (fixed 9 rooms; spares S = R − 9 → font p 0.6, a second treasure
 * p 0.4, transits up to 3, combat): combat 4 + E[extra] with E = 1 (+ Bernoulli 0.5 on floors 2–3 replacing a combat
 * room), transit 1 + min(2, S − font − treasure2), treasure 1.4, font 0.6, elites 1 / 1.5.
 * Environment: GEN_SEEDS_SMALL (1 000), GEN_SEEDS_LARGE (10 000).
 */
import { expect, it } from 'vitest';
import { OSSUARY_ROOMS } from '../../src/content/dungeons/ossuary/rooms';
import { generateFloor, generatorStats, validateLayout } from '../../src/sim/dungeon/generate';
import type { DungeonLayout } from '../../src/sim/dungeon/types';
import { env } from './env';

const SMALL = Math.max(1, Number(env.GEN_SEEDS_SMALL ?? 1000) | 0);
const LARGE = Math.max(1, Number(env.GEN_SEEDS_LARGE ?? 10000) | 0);
const ROLES = ['combat', 'elite', 'treasure', 'transit', 'font'] as const;
type Role = (typeof ROLES)[number];

/** SPEC §6.2 expectation of each role's count for R regular rooms on floor `floor`. */
export function expectedRoles(R: number, floor: number): Record<Role, number> {
  const S = R - 9;
  const pF = 0.6, pT = 0.4;
  let transit = 0, combatExtra = 0;
  for (const [f, t, p] of [[1, 1, pF * pT], [1, 0, pF * (1 - pT)], [0, 1, (1 - pF) * pT], [0, 0, (1 - pF) * (1 - pT)]] as const) {
    const left = S - f - t;
    const tr = Math.min(2, left);
    transit += p * tr;
    combatExtra += p * (left - tr);
  }
  const eliteMean = floor === 1 ? 1 : 1.5;
  return { combat: 5 - eliteMean + combatExtra, elite: eliteMean, treasure: 1 + pT, transit: 1 + transit, font: pF };
}

function count(l: DungeonLayout): Record<Role, number> {
  const out = { combat: 0, elite: 0, treasure: 0, transit: 0, font: 0 };
  for (const r of l.rooms) if ((ROLES as readonly string[]).includes(r.role)) out[r.role as Role]++;
  return out;
}

it(`dungeon-gen.sim: ${SMALL} seeds (validity, every template) and ${LARGE} seeds (0 fallbacks, role x R histogram)`, () => {
  const t0 = performance.now();
  const used = new Set<string>();
  const problems: string[] = [];
  const base = generatorStats().fallbacks;
  for (let s = 1; s <= SMALL; s++) {
    for (const f of [1, 2, 3]) {
      const l = generateFloor(s, 1 + (s % 5), f);
      for (const r of l.rooms) used.add(r.templateId);
      const p = validateLayout(l);
      if (p.length > 0) problems.push(`seed ${s} floor ${f}: ${p.join(', ')}`);
    }
  }
  const smallSec = (performance.now() - t0) / 1000;
  // 10 000 seeds: fallbacks, retries, the histogram by floor class (1, 2–3) and R.
  const attempts = new Map<number, number>();
  const sums = new Map<string, { n: number; c: Record<Role, number> }>();
  const t1 = performance.now();
  for (let s = 1; s <= LARGE; s++) {
    for (const f of [1, 2, 3]) {
      const l = generateFloor(100000 + s, 1 + (s % 5), f);
      const a = generatorStats().lastAttempts;
      attempts.set(a, (attempts.get(a) ?? 0) + 1);
      const R = l.rooms.filter((r) => r.role !== 'secret').length;
      for (const key of [`f${f === 1 ? 1 : 23}:R${R}`, `f${f === 1 ? 1 : 23}`]) {
        const e = sums.get(key) ?? { n: 0, c: { combat: 0, elite: 0, treasure: 0, transit: 0, font: 0 } };
        e.n++;
        const c = count(l);
        for (const k of ROLES) e.c[k] += c[k];
        sums.set(key, e);
      }
    }
  }
  const largeSec = (performance.now() - t1) / 1000;
  const fallbacks = generatorStats().fallbacks - base;
  const lines = [`dungeon-gen.sim: ${SMALL} x 3 floors in ${smallSec.toFixed(1)} s, ${LARGE} x 3 floors in ${largeSec.toFixed(1)} s `
    + `(${((largeSec * 1000) / (LARGE * 3)).toFixed(2)} ms/floor); fallbacks ${fallbacks}`,
  `  attempts per floor: ${[...attempts].sort((a, b) => a[0] - b[0]).map(([k, v]) => `${k}: ${v}`).join(', ')}`,
  `  templates used: ${used.size} / ${OSSUARY_ROOMS.length}`];
  const checks: { key: string; role: Role; got: number; want: number }[] = [];
  for (const [key, e] of [...sums].sort()) {
    const floor = key.startsWith('f1') ? 1 : 2;
    const R = key.includes(':R') ? Number(key.split(':R')[1]) : null;
    const want = R !== null ? expectedRoles(R, floor) : (() => {
      const a = expectedRoles(12, floor), b = expectedRoles(13, floor);
      const n12 = sums.get(`${key}:R12`)?.n ?? 0, n13 = sums.get(`${key}:R13`)?.n ?? 0;
      return Object.fromEntries(ROLES.map((k) => [k, (a[k] * n12 + b[k] * n13) / Math.max(1, n12 + n13)])) as Record<Role, number>;
    })();
    const got = Object.fromEntries(ROLES.map((k) => [k, e.c[k] / e.n])) as Record<Role, number>;
    lines.push(`  ${key.padEnd(9)} n ${String(e.n).padStart(5)}  ${ROLES.map((k) => `${k} ${got[k].toFixed(2)} (${want[k].toFixed(2)})`).join('  ')}`);
    for (const k of ROLES) checks.push({ key, role: k, got: got[k], want: want[k] });
  }
  console.log(lines.join('\n'));
  expect(problems.slice(0, 5)).toEqual([]);
  expect(fallbacks).toBe(0);
  expect(OSSUARY_ROOMS.filter((t) => !used.has(t.id)).map((t) => t.id)).toEqual([]);
  for (const c of checks) expect(Math.abs(c.got - c.want), `${c.key} ${c.role} ${c.got.toFixed(3)} vs ${c.want.toFixed(3)}`).toBeLessThanOrEqual(0.03);
});
