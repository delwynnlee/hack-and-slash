/**
 * Criterion-2 loot harness, Inc 1 SKELETON (SPEC §4.13). Owner: stream A. Deterministic per seed.
 *
 * What is real: every drop is the game's own `rollDrops` (cascade, gates, TF, pity, anchors, floors, keyed
 * streams) on the hero's real ledger (`createLedger`, `beginRun` per run); item pickup sets the same C2 flags as
 * the runtime (C's `isInterestingRare` at pickup, Legendary → firstLegendary); XP is `killXp` with C's
 * `xpToNext`, so area and hero level move together; a greedy equip policy uses A's equip rules (`planEquip`) and
 * C's `estimate` (Strike / Toughness); TF comes from the equipped items' stat lines. Courtyard Spoils runs use
 * stream B's real encounter plans (`planCourtyard`) and drop keys at their real area (clamp(level − 1, 2, 4)).
 *
 * What is a STAND-IN until Inc 2: Ossuary floors are the SPEC §4.12 activity profile (room counts per floor,
 * `lootPace.ts FLOOR_PROFILE`) timed by the §4.13 pace model, not floors from the real generator (Inc 2 builds
 * the 300-seed layout cache and the `loot-ci` guard on committed layouts). The Vigil is modelled as in the M2
 * end state (Inc 3). Items above the hero's level are discarded (no bag model yet). C7 decision candidates,
 * Enhance affordability and the 15-minute session shares are TODO (they need the inventory model).
 *
 * The report is labelled accordingly; no number here gates C2 before the generator lands.
 */
import { Rng, hash32 } from '../../src/core/rng';
import { ENEMIES } from '../../src/content/enemies';
import { URN_MAGIC_RUNS } from '../../src/content/loot/rules';
import { createArenaMap } from '../../src/sim/arena';
import { courtyardArea, courtyardChestKey, courtyardRoom, courtyardSpawnKey, courtyardUrnKey, planCourtyard } from '../../src/sim/dungeon/courtyard';
import { ELITE_XP_MULT } from '../../src/sim/enemies/elites';
import { xpToNext } from '../../src/sim/hero/xp';
import { applyEquip, equipSlotsFor, loadoutSummary, planEquip } from '../../src/sim/items/equip';
import type { EquippedMap } from '../../src/sim/items/equip';
import { estimate } from '../../src/sim/items/estimate';
import { isInterestingRare } from '../../src/sim/items/interesting';
import { starterWeapon } from '../../src/sim/items/roll';
import { itemStatLines } from '../../src/sim/items/stats';
import type { DropSourceKind, EquipSlot, ItemInstance, LootPoolId, Rarity } from '../../src/sim/items/types';
import { emptyRollReport, rollDrops } from '../../src/sim/loot/drops';
import type { RollReport } from '../../src/sim/loot/drops';
import { killXp } from '../../src/sim/loot/hero';
import { beginRun, createLedger } from '../../src/sim/loot/ledger';
import type { Drop, DropRef, LootLedger, LootRollCtx } from '../../src/sim/loot/types';
import { FLOOR_PROFILE, PACE, combatSec, drawSkill, floorSec, fracCount, ossuaryArea, vigilArea, vigilSec } from './lootPace';

export type HarnessProfile = 'ossuary' | 'courtyardFirst';

export interface HarnessOpts {
  hours: number;
  profile: HarnessProfile;
  /** Default 'inc4' (the M2 end state: every named item); 'inc1' = what Inc 1 can drop. */
  pool?: LootPoolId;
  /** courtyardFirst: seconds of Courtyard Spoils play before the Ossuary (default 600, SPEC §4.13). */
  courtyardSec?: number;
}

export interface PlayerResult {
  seed: number; skill: number; playSec: number;
  firstRare: number | null; firstInterestingRare: number | null; firstLegendary: number | null; legendaries: number[];
  level: number; level10At: number | null; level20At: number | null;
  floorSecs: number[]; courtyardRuns: number; expeditions: number;
  rollsBySource: Record<string, number>; report: RollReport;
  currency: { ash: number; embers: number; tears: number };
}

interface SimPlayer {
  seed: number; skill: number; rng: Rng; ledger: LootLedger; level: number; xp: number;
  equipped: Partial<Record<EquipSlot, ItemInstance>>; playSec: number; runs: number; unlocked: number;
  visited: Set<string>; pool: LootPoolId; res: PlayerResult;
}

const SOCKETS = courtyardRoom(createArenaMap()).spawns;

/** Mean base XP mix of an Ossuary kill [est: the courtyard motif mix; Inc 2 reads the real rosters]. */
const OSSUARY_MIX: readonly { defId: string; w: number }[] = [
  { defId: 'husk', w: 0.45 }, { defId: 'ash_cultist', w: 0.2 }, { defId: 'gorehound', w: 0.15 }, { defId: 'bone_caller', w: 0.08 }, { defId: 'grave_knight', w: 0.12 },
];
const ELITE_MIX: readonly { defId: string; w: number }[] = [
  { defId: 'grave_knight', w: 0.5 }, { defId: 'ash_cultist', w: 0.2 }, { defId: 'gorehound', w: 0.2 }, { defId: 'bone_caller', w: 0.1 },
];

const rel = (a: number, b: number): number => (b > 0 ? (a - b) / b : a > b ? 1 : 0);

/** Treasure Find of a loadout (families 68 / 69), as a fraction. */
export function tfOf(equipped: EquippedMap): number {
  let tf = 0;
  for (const it of Object.values(equipped)) {
    if (!it) continue;
    for (const l of itemStatLines(it).lines) if (l.target === 'treasureFind') tf += l.unit === 'pct' ? l.value / 100 : l.value;
  }
  return tf;
}

function addXp(p: SimPlayer, amount: number): void {
  if (!(amount > 0)) return;
  p.xp += amount;
  for (let need = xpToNext(p.level); need > 0 && p.xp >= need; need = xpToNext(p.level)) {
    p.xp -= need;
    p.level++;
    if (p.level >= 10 && p.res.level10At === null) p.res.level10At = p.playSec;
    if (p.level >= 20 && p.res.level20At === null) p.res.level20At = p.playSec;
  }
}

/** Greedy equip on Strike + Toughness (relative), A's equip rules; items above the hero's level are discarded. */
function considerEquip(p: SimPlayer, item: ItemInstance, area: number): void {
  if (item.requiredLevel > p.level) return;
  const before = estimate(p.level, p.equipped, area);
  let best: Partial<Record<EquipSlot, ItemInstance>> | null = null, bestScore = 0.002;
  for (const slot of equipSlotsFor(item)) {
    const plan = planEquip(p.equipped, item, { heroLevel: p.level, bagFree: 40, fromBag: true, slot });
    if (!plan.ok) continue;
    const next = applyEquip(p.equipped, plan);
    const after = estimate(p.level, next, area);
    const score = rel(after.strike, before.strike) + rel(after.toughness, before.toughness);
    if (score > bestScore) { bestScore = score; best = next; }
  }
  if (best) p.equipped = best;
}

function pickUp(p: SimPlayer, item: ItemInstance, area: number): void {
  const it = item.veiled ? { ...item, veiled: false } : item;
  const L = p.ledger;
  if (it.rarity === 'rare') {
    if (p.res.firstRare === null) p.res.firstRare = p.playSec;
    if (!L.anchors.interestingRare && isInterestingRare(it, { level: p.level, equipped: p.equipped, areaLevel: area })) {
      L.anchors.interestingRare = true;
      p.res.firstInterestingRare = p.playSec;
    }
  }
  if (it.rarity === 'legendary') {
    if (p.res.firstLegendary === null) p.res.firstLegendary = p.playSec;
    p.res.legendaries.push(p.playSec);
    L.anchors.firstLegendary = true;
    L.anchorFired.legendary = true;
  }
  if (it.namedId && !L.namedFound.includes(it.namedId)) L.namedFound.push(it.namedId);
  considerEquip(p, it, area);
}

/** One source through the game's own rollDrops; everything is picked up (full-clear policy). */
function roll(p: SimPlayer, ref: DropRef, where: { areaId: 'courtyard' | 'ossuary'; area: number; descent: number; floor: number; firstRuns: boolean }, baseXp = 0): void {
  const ctx: LootRollCtx = {
    areaId: where.areaId, areaLevel: where.area, descent: where.descent, floor: where.floor, classId: 'revenant',
    playSecAtWorldStart: p.playSec, knownVerses: [], firstRuns: where.firstRuns,
    playSec: p.playSec, heroLevel: p.level, tf: tfOf(p.equipped), loadout: loadoutSummary(p.equipped), equipped: p.equipped,
  };
  const out: Drop[] = [];
  const before = p.res.report.rolls;
  rollDrops(ref, ctx, p.ledger, out, { pool: p.pool, report: p.res.report });
  p.res.rollsBySource[ref.kind] = (p.res.rollsBySource[ref.kind] ?? 0) + (p.res.report.rolls - before);
  for (const d of out) {
    if (d.kind === 'item') pickUp(p, d.item, where.area);
    else if (d.kind === 'currency') p.res.currency[d.id] += d.amount;
  }
  if (baseXp > 0) addXp(p, killXp(baseXp, p.level, where.area));
}

const pos = { x: 0, y: 0 };

function courtyardRun(p: SimPlayer): void {
  p.ledger = beginRun(p.ledger);
  const run = p.ledger.run;
  const area = courtyardArea(p.level);
  const where = { areaId: 'courtyard' as const, area, descent: 0, floor: 1, firstRuns: p.runs < URN_MAGIC_RUNS };
  const plans = planCourtyard(hash32(p.seed, run), SOCKETS);
  p.playSec += PACE.courtyardIntroSec;
  plans.forEach((plan, i) => {
    p.playSec += combatSec(p.rng, plan.budget, p.skill);
    let s = 0;
    for (const pack of plan.packs) for (const def of pack.defs) {
      const elite = def.elite !== undefined;
      const xp = (ENEMIES[def.defId]?.xp ?? 0) * (elite ? ELITE_XP_MULT : 1);
      roll(p, { kind: elite ? 'elite' : 'kill', key: courtyardSpawnKey(run, i + 1, s++), pos, roomId: 0 }, where, xp);
    }
    if (i === 0) roll(p, { kind: 'urn', key: courtyardUrnKey(run), pos, roomId: 0 }, where);
    if (i < plans.length - 1) p.playSec += PACE.courtyardBetweenSec;
  });
  p.playSec += PACE.courtyardChestWalkSec;
  roll(p, { kind: 'chest', key: courtyardChestKey(run), pos, roomId: 0 }, where);
  p.playSec += PACE.courtyardEndSec;
  p.runs++;
  p.res.courtyardRuns++;
}

const pickXp = (rng: Rng, mix: readonly { defId: string; w: number }[]): number => ENEMIES[rng.weighted(mix, (m) => m.w).defId]?.xp ?? 0;

function expedition(p: SimPlayer): void {
  p.ledger = beginRun(p.ledger);
  const run = p.ledger.run;
  const d = p.unlocked;
  const firstRuns = p.runs < URN_MAGIC_RUNS;
  for (let f = 1; f <= 3; f++) {
    const area = ossuaryArea(d, f);
    const where = { areaId: 'ossuary' as const, area, descent: d, floor: f, firstRuns };
    const vk = `${d}:${f}`;
    const secret = p.rng.next() < (p.visited.has(vk) ? FLOOR_PROFILE.secretLater : FLOOR_PROFILE.secretFirst);
    p.visited.add(vk);
    const rooms = {
      combat: fracCount(p.rng, FLOOR_PROFILE.combatRooms[0] + p.rng.next() * (FLOOR_PROFILE.combatRooms[1] - FLOOR_PROFILE.combatRooms[0])),
      elites: fracCount(p.rng, FLOOR_PROFILE.elites[f - 1]), chests: fracCount(p.rng, FLOOR_PROFILE.chests), secret,
    };
    const t = floorSec(p.rng, p.skill, rooms);
    p.res.floorSecs.push(t);
    if (area >= 16) p.ledger.mythicEligibleSec += t;
    // The floor's sources in play order, spread evenly over its time.
    const src: { ref: DropRef; xp: number }[] = [];
    const kills = p.rng.int(FLOOR_PROFILE.kills[0], FLOOR_PROFILE.kills[1]);
    const pre = `o:${run}:d${d}:f${f}`;
    for (let k = 0; k < kills; k++) src.push({ ref: { kind: 'kill', key: `${pre}:r${1 + (k % 5)}:s${k}`, pos, roomId: 1 + (k % 5) }, xp: pickXp(p.rng, OSSUARY_MIX) });
    if (f === 1) src.splice(Math.min(src.length, 6), 0, { ref: { kind: 'urn', key: `${pre}:urn`, pos, roomId: 1 }, xp: 0 });
    for (let k = 0; k < rooms.elites; k++) src.splice(Math.floor(src.length * (k + 1) / (rooms.elites + 1)), 0, { ref: { kind: 'elite', key: `${pre}:r${7 + k}:s0`, pos, roomId: 7 + k }, xp: pickXp(p.rng, ELITE_MIX) * ELITE_XP_MULT });
    for (let k = 0; k < rooms.chests; k++) src.splice(Math.floor(src.length * (k + 1) / (rooms.chests + 1)), 0, { ref: { kind: 'chest', key: `${pre}:r${10 + k}:chest1`, pos, roomId: 10 + k }, xp: 0 });
    if (secret) src.push({ ref: { kind: 'secret', key: `${pre}:secret`, pos, roomId: 12 }, xp: 0 });
    const t0 = p.playSec;
    src.forEach((s, k) => { p.playSec = t0 + (t * (k + 1)) / (src.length + 1); roll(p, s.ref, where, s.xp); });
    p.playSec = t0 + t;
  }
  // The Vigil (Inc 3 in the game; modelled here as the M2 end state).
  const va = vigilArea(d);
  p.playSec += vigilSec(p.rng, p.skill);
  roll(p, { kind: 'boss', key: `o:${run}:d${d}:f3:vigil`, pos, roomId: 13, descent: d },
    { areaId: 'ossuary', area: va, descent: d, floor: 3, firstRuns }, (ENEMIES.grave_knight?.xp ?? 10) * ELITE_XP_MULT * 2);
  if (d < 5 && p.ledger.vigilFirstKills.includes(d)) p.unlocked = Math.max(p.unlocked, d + 1);
  p.runs++;
  p.res.expeditions++;
}

/** One seeded player for `opts.hours` of played time. */
export function simulatePlayer(seed: number, opts: HarnessOpts): PlayerResult {
  const rng = new Rng(hash32(seed, 0x9ace));
  const skill = drawSkill(rng);
  const p: SimPlayer = {
    seed, skill, rng, ledger: createLedger(seed), level: 1, xp: 0, equipped: { weapon: starterWeapon(`starter${seed}`) },
    playSec: 0, runs: 0, unlocked: 1, visited: new Set(), pool: opts.pool ?? 'inc4',
    res: {
      seed, skill, playSec: 0, firstRare: null, firstInterestingRare: null, firstLegendary: null, legendaries: [],
      level: 1, level10At: null, level20At: null, floorSecs: [], courtyardRuns: 0, expeditions: 0,
      rollsBySource: {}, report: emptyRollReport(), currency: { ash: 0, embers: 0, tears: 0 },
    },
  };
  const end = opts.hours * 3600;
  const cyEnd = opts.profile === 'courtyardFirst' ? (opts.courtyardSec ?? 600) : 0;
  while (p.playSec < cyEnd) courtyardRun(p);
  while (p.playSec < end) expedition(p);
  p.res.playSec = p.playSec;
  p.res.level = p.level;
  return p.res;
}

// ───────────────────────────── Summary and report ─────────────────────────────

/** Percentile of values where null = not reached within the horizon (counts as +∞). */
export function percentile(values: readonly (number | null)[], q: number): number | null {
  const v = values.map((x) => (x === null ? Infinity : x)).sort((a, b) => a - b);
  if (v.length === 0) return null;
  const x = v[Math.min(v.length - 1, Math.max(0, Math.ceil(q * v.length) - 1))];
  return Number.isFinite(x) ? x : null;
}

export interface HarnessSummary {
  players: number; hours: number; profile: HarnessProfile; pool: LootPoolId;
  pct: Record<'floor' | 'firstRare' | 'firstInterestingRare' | 'firstLegendary' | 'level10' | 'level20', [number | null, number | null, number | null]>;
  pInterestingBy30: number;
  rollsPerHour: Record<string, number>;
  rarity: Record<Rarity, number>;
  pityPer10h: number; pityShareOfLegendaries: number; anchorFallbacks: number; anchorRare: number; anchorLegendary: number;
  ashPerHour: number; embersPerHour: number;
}

export function summarize(results: readonly PlayerResult[], opts: HarnessOpts): HarnessSummary {
  const min = (x: number | null): number | null => (x === null ? null : x / 60);
  const p3 = (xs: (number | null)[]): [number | null, number | null, number | null] => [min(percentile(xs, 0.1)), min(percentile(xs, 0.5)), min(percentile(xs, 0.9))];
  const hours = results.reduce((a, r) => a + r.playSec, 0) / 3600 || 1;
  const rolls: Record<string, number> = {};
  const rarity: Record<Rarity, number> = { common: 0, magic: 0, rare: 0, legendary: 0, set: 0, mythic: 0 };
  let pity = 0, fallbacks = 0, aRare = 0, aLeg = 0, leg = 0, ash = 0, embers = 0;
  for (const r of results) {
    for (const [k, v] of Object.entries(r.rollsBySource)) rolls[k] = (rolls[k] ?? 0) + v;
    for (const k of Object.keys(rarity) as Rarity[]) rarity[k] += r.report.byRarity[k];
    pity += r.report.pityForced; fallbacks += r.report.anchorFallbacks; aRare += r.report.anchorRare; aLeg += r.report.anchorLegendary;
    leg += r.report.byRarity.legendary; ash += r.currency.ash; embers += r.currency.embers;
  }
  for (const k of Object.keys(rolls)) rolls[k] /= hours;
  return {
    players: results.length, hours: opts.hours, profile: opts.profile, pool: opts.pool ?? 'inc4',
    pct: {
      floor: p3(results.flatMap((r) => r.floorSecs)),
      firstRare: p3(results.map((r) => r.firstRare)),
      firstInterestingRare: p3(results.map((r) => r.firstInterestingRare)),
      firstLegendary: p3(results.map((r) => r.firstLegendary)),
      level10: p3(results.map((r) => r.level10At)),
      level20: p3(results.map((r) => r.level20At)),
    },
    pInterestingBy30: results.filter((r) => r.firstInterestingRare !== null && r.firstInterestingRare <= 1800).length / Math.max(1, results.length),
    rollsPerHour: rolls, rarity,
    pityPer10h: (pity / hours) * 10, pityShareOfLegendaries: leg > 0 ? pity / leg : 0,
    anchorFallbacks: fallbacks, anchorRare: aRare, anchorLegendary: aLeg,
    ashPerHour: ash / hours, embersPerHour: embers / hours,
  };
}

const fmt = (x: number | null): string => (x === null ? '> horizon' : x.toFixed(1));

/** Markdown report of one or more summaries (C2 bands from SPEC §4.13 next to the measured values). */
export function renderReport(summaries: readonly HarnessSummary[], meta: { date: string; wallSec: number }): string {
  const out: string[] = [
    '# Loot harness report (Inc 1 SKELETON)', '',
    `Generated ${meta.date} by \`tests/balance/loot.sim.ts\` in ${meta.wallSec.toFixed(1)} s.`, '',
    '**Status: skeleton.** Drops, ledger, gates, anchors, pity, TF, XP and the equip policy are the real game code; the',
    'Ossuary floors are the SPEC §4.12 activity-profile stand-in timed by the §4.13 pace model (no generator before Inc 2),',
    'and the Vigil is modelled as in the M2 end state. These numbers do NOT validate C2; the Inc 2 harness on generated',
    'floors does. Interesting-Rare timings depend on stream C\'s `isInterestingRare` / `estimate` as built at run time.', '',
    `Pace constants: ${JSON.stringify(PACE)}`, '',
  ];
  for (const s of summaries) {
    out.push(`## Profile \`${s.profile}\` · pool \`${s.pool}\` · ${s.players} players × ${s.hours} h`, '');
    out.push('| Measure (min of play) | P10 | P50 | P90 | C2 band (SPEC §4.13) |', '|---|---|---|---|---|');
    const band: Record<string, string> = {
      firstInterestingRare: '8.4–11.4 · **17–23** · 24.3–32.9', firstLegendary: '23–31 · **46–62** · 59.5–80.5', floor: '— · ≤ 5.0 · ≤ 6.5',
    };
    for (const [k, v] of Object.entries(s.pct)) out.push(`| ${k} | ${fmt(v[0])} | ${fmt(v[1])} | ${fmt(v[2])} | ${band[k] ?? '—'} |`);
    out.push('', `P(interesting Rare by 30 min) = ${(s.pInterestingBy30 * 100).toFixed(1)} % (§1.2 needs ≥ 80 %)`, '');
    out.push('| Source | rolls / h |', '|---|---|');
    for (const [k, v] of Object.entries(s.rollsPerHour).sort()) out.push(`| ${k as DropSourceKind} | ${v.toFixed(1)} |`);
    const total = Object.values(s.rarity).reduce((a, b) => a + b, 0) || 1;
    out.push('', `Rarity histogram: ${Object.entries(s.rarity).filter(([, n]) => n > 0).map(([r, n]) => `${r} ${((n / total) * 100).toFixed(2)} %`).join(' · ')}`);
    out.push(`Pity triggers per 10 h: ${s.pityPer10h.toFixed(2)} (${(s.pityShareOfLegendaries * 100).toFixed(1)} % of Legendaries; target < 12 %)`);
    out.push(`Anchors: Rare ${s.anchorRare}, Legendary ${s.anchorLegendary}, fallbacks ${s.anchorFallbacks} (target 0)`);
    out.push(`Grave Ash per hour ${s.ashPerHour.toFixed(1)} · Oath Embers per hour ${s.embersPerHour.toFixed(2)}`, '');
  }
  out.push('TODO (Inc 2): generated floors, `loot-ci` on 20 committed layouts, C7 decision-candidate share, 15-minute session shares, Enhance affordability.');
  return out.join('\n') + '\n';
}
