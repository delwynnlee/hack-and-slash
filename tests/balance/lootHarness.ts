/**
 * Criterion-2 loot harness v2 (SPEC §4.13; M2_PLAN §4.6–4.7 C2: 1 000 simulated players, the Ossuary-only gating profile
 * and the courtyard-first profile, first interesting Rare / first Legendary P10–P50–P90 against their ± 15 % bands, pity
 * share, anchor fallbacks, P(interesting Rare by 30 min)). v1 (Inc 2) measured rates, the session guarantees and the C7
 * proxy with anchors off; v2 (Inc 3, A-lead) adds the named pool (`pool: 'inc3'` passed EXPLICITLY, R2: ACTIVE_POOL stays
 * 'inc2' until the lead flips it at integration), the live played-time anchors and the Ashen Vigil after floor 3, and
 * renders the C2 verdict table and the tuning record. Owner: stream A (A-lead). Deterministic per seed.
 *
 * What is real: every drop is the game's own `rollDrops` (cascade, gates, TF, floors, keyed streams, the first-runs urn,
 * anchors, pity, the Vigil's first-kill bonus and Tears, the named pick with its discovery weight) on the hero's real
 * ledger (`createLedger`, `beginRun` per run); the drop keys are the game's (sim/dungeon/keys.ts, the Vigil's
 * `ossuaryVigilKey`); Ossuary floors are GENERATOR LAYOUTS (`generateFloor`, a cache of 300 run seeds × 3 floors × 5
 * Descents built lazily once per process, or a fixed layout list for loot-ci) walked room by room with their encounter
 * rosters (kills and elites per plan spawn index), treasure chests, the opening urn (the expedition's first
 * sealed-encounter clear) and the secret reliquary (found with p 0.6 on a first visit of a Descent's floor, 0.85 later
 * [est]); pickup sets the same C2 flags as the runtime (C's `isInterestingRare` at pickup); XP is `killXp` with C's curve
 * (the Vigil: `VIGIL_XP`); a greedy equip policy uses A's equip rules and C's `estimate`; TF comes from the equipped
 * items' stat lines. Courtyard Spoils runs use stream B's encounter plans and drop keys at their real area.
 *
 * What is a model: the clock (lootPace.ts — per-role seconds from dungeon.sim's measured table when it exists, else the
 * SPEC §4.13 constants; the Vigil fight 8 s + 85 s × skill, 15 % retried × 1.6), the secret-find chances, deaths (5 % of
 * floors × 1.5 time, nothing lost), items above the hero's level are discarded (no bag; the `bag` sensitivity keeps
 * them), the Descent policy (highest unlocked; the `descentPolicy: 'parity'` sensitivity holds it at hero-level parity),
 * the C7 decision PROXY (below), and the Vigil's place: it is fought after the regular rooms of floor 3, in its arena. Its first
 * kill per Descent unlocks the next Descent. Defaults: pool ACTIVE_POOL, anchors `ANCHORS_LIVE`, no Vigil — loot.sim and
 * loot-ci pass the Inc 3 settings explicitly.
 *
 * C7 decision proxy (SPEC §4.13 / §9 definition, navigation never counts), per floor: (a) an equippable picked-up item
 * whose compare against the equipped item has MIXED deltas (one axis ≥ +1 %, the other ≤ −1 %); or (b) two Magic+
 * items for the same slot found on that floor that both beat the item equipped when the floor began (Strike + Toughness
 * relative sum > 0); or (c) a Rare against an equipped Legendary or the reverse with mixed deltas (inside (a)).
 */
import { Rng, hash32 } from '../../src/core/rng';
import { VIGIL_XP } from '../../src/content/dungeons/ossuary/boss';
import { ENEMIES } from '../../src/content/enemies';
import { ENHANCE_COSTS } from '../../src/content/items/rules';
import { ACTIVE_POOL } from '../../src/content/items/pools';
import { ANCHORS_LIVE, LEGENDARY_MIN_AREA, LEGENDARY_MIN_PLAY_SEC, URN_MAGIC_RUNS } from '../../src/content/loot/rules';
import { REQ_LEVEL_SLACK } from '../../src/content/items/rules';
import { expeditionSeed } from '../../src/meta/expedition';
import { createArenaMap } from '../../src/sim/arena';
import { courtyardArea, courtyardChestKey, courtyardRoom, courtyardSpawnKey, courtyardUrnKey, planCourtyard } from '../../src/sim/dungeon/courtyard';
import { sealsDoors } from '../../src/sim/dungeon/encounters';
import { generateFloor } from '../../src/sim/dungeon/generate';
import { ossuaryChestKey, ossuarySecretKey, ossuarySpawnKey, ossuaryUrnKey, ossuaryVigilKey } from '../../src/sim/dungeon/keys';
import type { DungeonLayout, RoomInstance } from '../../src/sim/dungeon/types';
import { ELITE_XP_MULT } from '../../src/sim/enemies/elites';
import { xpToNext } from '../../src/sim/hero/xp';
import { applyEquip, equipSlotsFor, isTwoHandedItem, loadoutSummary, planEquip } from '../../src/sim/items/equip';
import type { EquippedMap } from '../../src/sim/items/equip';
import { estimate } from '../../src/sim/items/estimate';
import { compareBefore, compareDeltas, compareSlot, compareVerdict, isInterestingRare } from '../../src/sim/items/interesting';
import { starterWeapon } from '../../src/sim/items/roll';
import { itemStatLines } from '../../src/sim/items/stats';
import type { DropSourceKind, EquipSlot, ItemInstance, LootPoolId, Rarity } from '../../src/sim/items/types';
import { emptyRollReport, rollDrops } from '../../src/sim/loot/drops';
import type { RollReport } from '../../src/sim/loot/drops';
import { killXp } from '../../src/sim/loot/hero';
import { beginRun, createLedger } from '../../src/sim/loot/ledger';
import type { Drop, DropRef, LootLedger, LootRollCtx } from '../../src/sim/loot/types';
import { FLOOR_PROFILE, PACE, combatSec, drawSkill, ossuaryArea, roleSeconds, vigilArea, vigilSec } from './lootPace';
import type { PaceCalibration } from './lootPace';

export type HarnessProfile = 'ossuary' | 'courtyardFirst';

/** Where the harness gets a floor's layout. */
export type LayoutSource = (runSeed: number, descent: number, floor: 1 | 2 | 3) => DungeonLayout;

export interface HarnessOpts {
  hours: number;
  profile: HarnessProfile;
  /** Default ACTIVE_POOL ('inc2' until the Inc 3 integration); harness v2 passes 'inc3' (R2). */
  pool?: LootPoolId;
  /** courtyardFirst: seconds of Courtyard Spoils play before the Ossuary (default 600, SPEC §4.13). */
  courtyardSec?: number;
  /** Played-time anchors (default: the game's `ANCHORS_LIVE`, live since Inc 3). */
  anchors?: boolean;
  /** Model the Ashen Vigil after floor 3 (default false: the Inc 2 ending at the sealed gate; harness v2 passes true). */
  vigil?: boolean;
  /** Layouts (default: the generator cache). loot-ci passes its 20 committed layouts. */
  layouts?: LayoutSource;
  /** Pace (default: `roleSeconds()`, B's dungeon.sim table once it lands, else the SPEC constants); loot-ci pins FALLBACK_PACE. */
  pace?: PaceCalibration;
  /** Compute the C7 decision proxy (default true; loot-ci turns it off to stay inside its 10 s). */
  c7?: boolean;
  /**
   * Sensitivity (finding: "the highest-Descent policy outruns the XP curve"). 'highest' (default, SPEC §4.13 gating
   * policy): every expedition enters the highest unlocked Descent. 'parity': the highest unlocked Descent whose floor-3
   * items (elite / chest: area + 1) the hero can equip, i.e. area(d, 3) + 1 − REQ_LEVEL_SLACK ≤ hero level (Descent I
   * at least).
   */
  descentPolicy?: 'highest' | 'parity';
  /**
   * Sensitivity: keep items above the hero's level in a bag (≤ BAG_SLOTS; default false = discarded, the v1 model) and
   * offer each again, through the same interesting-Rare / C7 / equip evaluation as a pickup, the moment a level-up meets
   * its requirement. A model of the player equipping it later: the game's C2 flag is set at pickup only.
   */
  bag?: boolean;
}

/** Bag slots of the `bag` sensitivity (the hero's bag, SPEC §4.10). */
export const BAG_SLOTS = 40;

export interface FloorResult {
  descent: number; floor: number; sec: number; elites: number; chests: number; secret: boolean; kills: number;
  /** C7 proxy: (a) mixed-delta item, (b) competing upgrades for one slot. */
  mixed: boolean; competing: boolean;
}

export interface SessionResult {
  /** Played seconds of floors 1–2 of one expedition (the 15-minute session shape, SPEC §1.2). */
  sec: number; elites: number; ash: number;
}

export interface PlayerResult {
  seed: number; skill: number; playSec: number;
  firstDrop: number | null; firstUpgrade: number | null;
  firstRare: number | null; firstInterestingRare: number | null; firstLegendary: number | null; legendaries: number[];
  level: number; level10At: number | null; level20At: number | null;
  floorSecs: number[]; floors: FloorResult[]; sessions: SessionResult[]; courtyardRuns: number; expeditions: number;
  rollsBySource: Record<string, number>; report: RollReport;
  currency: { ash: number; embers: number; tears: number };
  /** Item rolls that were Legendary-eligible apart from the pool (Ossuary, area ≥ 4, playSec ≥ 20 min). */
  legendaryEligibleRolls: number;
  /** Items picked up, and those whose required level was above the hero's at pickup (discarded: no bag model). */
  items: number; aboveLevel: number;
  /** Rares picked up within the first 30 min of play, and those above the hero's level. */
  rares30: number; rares30AboveLevel: number;
  /** `bag` sensitivity: above-level items kept, and those offered again after a level-up. */
  bagKept: number; bagOffered: number;
  /** The Descent of every expedition started within the first 30 min of play. */
  descents30: number[];
}

interface SimPlayer {
  seed: number; skill: number; rng: Rng; ledger: LootLedger; level: number; xp: number;
  equipped: Partial<Record<EquipSlot, ItemInstance>>; playSec: number; runs: number; unlocked: number;
  visited: Set<string>; pool: LootPoolId; anchors: boolean; c7: boolean; res: PlayerResult;
  /** Sensitivities: Descent at hero-level parity; the bag of above-level items (null = discarded). */
  parity: boolean; bag: ItemInstance[] | null;
  /** The current floor's C7 bookkeeping (null outside a floor). */
  floor: { start: Partial<Record<EquipSlot, ItemInstance>>; mixed: boolean; competing: Map<EquipSlot, number> } | null;
}

const SOCKETS = courtyardRoom(createArenaMap()).spawns;

const rel = (a: number, b: number): number => (b > 0 ? (a - b) / b : a > b ? 1 : 0);

// ───────────────────────────── Layouts ─────────────────────────────

/** SPEC §4.13: "a cache of 300 seeds × 3 floors × 5 Descents, built once per sim run". */
export const LAYOUT_CACHE_SEEDS = 300;
const layoutCache = new Map<string, DungeonLayout>();

/** The default layout source: `generateFloor` over 300 cached run seeds (lazy; the real generator once B lands it). */
export const generatorLayouts: LayoutSource = (runSeed, descent, floor) => {
  const k = (runSeed >>> 0) % LAYOUT_CACHE_SEEDS;
  const key = `${k}:${descent}:${floor}`;
  let l = layoutCache.get(key);
  if (!l) { l = generateFloor(1000 + k, descent, floor); layoutCache.set(key, l); }
  return l;
};

/** A fixed list of layouts (loot-ci): a floor index picks among the layouts of that floor index by run seed. */
export function fixedLayouts(list: readonly DungeonLayout[]): LayoutSource {
  const byFloor = [1, 2, 3].map((f) => list.filter((l) => l.floor === f));
  return (runSeed, _descent, floor) => {
    const pool = byFloor[floor - 1].length > 0 ? byFloor[floor - 1] : list;
    return pool[(runSeed >>> 0) % pool.length];
  };
}

// ───────────────────────────── Player model ─────────────────────────────

// Per-loadout caches: an equipped map is replaced (never mutated) on every equip, so its identity keys pure results.
const tfCache = new WeakMap<object, number>();
const summaryCache = new WeakMap<object, ReturnType<typeof loadoutSummary>>();
const estCache = new WeakMap<object, Map<string, { strike: number; toughness: number }>>();
const beforeCache = new WeakMap<object, Map<string, { strike: number; toughness: number }>>();

function memo<T>(cache: WeakMap<object, Map<string, T>>, obj: object, key: string, f: () => T): T {
  let m = cache.get(obj);
  if (!m) { m = new Map(); cache.set(obj, m); }
  let v = m.get(key);
  if (v === undefined) { v = f(); m.set(key, v); }
  return v;
}

/** `estimate` of a loadout (memoised per equipped map, level and area). */
function est(level: number, equipped: EquippedMap, area: number): { strike: number; toughness: number } {
  return memo(estCache, equipped, `${level}:${area}`, () => estimate(level, equipped, area));
}

/** `compareBefore` of a slot (memoised per equipped map, slot, level and area). */
function before(slot: EquipSlot, hero: { level: number; equipped: EquippedMap; areaLevel: number }): { strike: number; toughness: number } {
  return memo(beforeCache, hero.equipped, `${slot}:${hero.level}:${hero.areaLevel}`, () => compareBefore(slot, hero));
}

/** Treasure Find of a loadout (families 68 / 69), as a fraction. */
export function tfOf(equipped: EquippedMap): number {
  const c = tfCache.get(equipped);
  if (c !== undefined) return c;
  let tf = 0;
  for (const it of Object.values(equipped)) {
    if (!it) continue;
    for (const l of itemStatLines(it).lines) if (l.target === 'treasureFind') tf += l.unit === 'pct' ? l.value / 100 : l.value;
  }
  tfCache.set(equipped, tf);
  return tf;
}

function summaryOf(equipped: EquippedMap): ReturnType<typeof loadoutSummary> {
  let s = summaryCache.get(equipped);
  if (!s) { s = loadoutSummary(equipped); summaryCache.set(equipped, s); }
  return s;
}

function addXp(p: SimPlayer, amount: number, area: number): void {
  if (!(amount > 0)) return;
  p.xp += amount;
  const level0 = p.level;
  for (let need = xpToNext(p.level); need > 0 && p.xp >= need; need = xpToNext(p.level)) {
    p.xp -= need;
    p.level++;
    if (p.level >= 10 && p.res.level10At === null) p.res.level10At = p.playSec;
    if (p.level >= 20 && p.res.level20At === null) p.res.level20At = p.playSec;
  }
  if (p.bag && p.level > level0) reofferBag(p, area);
}

/** `bag` sensitivity: bag items whose requirement the hero now meets go through the pickup evaluation again. */
function reofferBag(p: SimPlayer, area: number): void {
  const bag = p.bag!;
  const ready = bag.filter((it) => it.requiredLevel <= p.level);
  if (ready.length === 0) return;
  p.bag = bag.filter((it) => it.requiredLevel > p.level);
  for (const it of ready) { p.res.bagOffered++; evaluate(p, it, area); }
}

/** Strike + Toughness relative gain of `next` over `cur`. */
function gainOf(level: number, cur: EquippedMap, next: EquippedMap, area: number): number {
  const b = est(level, cur, area);
  const after = estimate(level, next, area);
  return rel(after.strike, b.strike) + rel(after.toughness, b.toughness);
}

/** Greedy equip on Strike + Toughness (relative), A's equip rules; items above the hero's level are discarded. */
function considerEquip(p: SimPlayer, item: ItemInstance, area: number): void {
  if (item.requiredLevel > p.level) return;
  let best: Partial<Record<EquipSlot, ItemInstance>> | null = null, bestScore = 0.002;
  for (const slot of equipSlotsFor(item)) {
    const plan = planEquip(p.equipped, item, { heroLevel: p.level, bagFree: 40, fromBag: true, slot });
    if (!plan.ok) continue;
    const next = applyEquip(p.equipped, plan);
    const score = gainOf(p.level, p.equipped, next, area);
    if (score > bestScore) { bestScore = score; best = next; }
  }
  if (best) {
    p.equipped = best;
    if (p.res.firstUpgrade === null) p.res.firstUpgrade = p.playSec;
  }
}

/** The C7 proxy for one picked-up item on an Ossuary floor (see module doc). */
function noteDecision(p: SimPlayer, item: ItemInstance, area: number): void {
  const f = p.floor;
  if (!f || !p.c7 || item.requiredLevel > p.level) return;
  const hero = { level: p.level, equipped: p.equipped, areaLevel: area };
  const slot = compareSlot(item, hero);
  if (!slot) return;
  if (slot === 'offhand' && p.equipped.weapon && isTwoHandedItem(p.equipped.weapon)) return;
  if (!f.mixed) {
    const d = compareDeltas(item, slot, hero, before(slot, hero));
    if (compareVerdict(d.strike, d.toughness, 0.01) === 'mixed') f.mixed = true;
  }
  if (!f.competing.has(slot) || (f.competing.get(slot) ?? 0) < 2) {
    if (item.rarity !== 'common') {
      const start = { level: p.level, equipped: f.start, areaLevel: area };
      const d0 = compareDeltas(item, slot, start, before(slot, start));
      if (d0.strike + d0.toughness > 0) f.competing.set(slot, (f.competing.get(slot) ?? 0) + 1);
    }
  }
}

function pickUp(p: SimPlayer, item: ItemInstance, area: number): void {
  const it = item.veiled ? { ...item, veiled: false } : item;
  const L = p.ledger;
  if (p.res.firstDrop === null) p.res.firstDrop = p.playSec;
  p.res.items++;
  if (it.requiredLevel > p.level) p.res.aboveLevel++;
  if (it.rarity === 'rare' && p.playSec <= 1800) { p.res.rares30++; if (it.requiredLevel > p.level) p.res.rares30AboveLevel++; }
  if (it.rarity === 'rare' && p.res.firstRare === null) p.res.firstRare = p.playSec;
  if (it.rarity === 'legendary') {
    if (p.res.firstLegendary === null) p.res.firstLegendary = p.playSec;
    p.res.legendaries.push(p.playSec);
    L.anchors.firstLegendary = true;
    L.anchorFired.legendary = true;
  }
  if (it.namedId && !L.namedFound.includes(it.namedId)) L.namedFound.push(it.namedId);
  if (p.bag && it.requiredLevel > p.level) {
    if (p.bag.length < BAG_SLOTS) { p.bag.push(it); p.res.bagKept++; }
    return;
  }
  evaluate(p, it, area);
}

/** The interesting-Rare flag (C2), the C7 proxy and the greedy equip of an item the hero holds (pickup or bag). */
function evaluate(p: SimPlayer, it: ItemInstance, area: number): void {
  const L = p.ledger;
  if (it.rarity === 'rare' && !L.anchors.interestingRare && isInterestingRare(it, { level: p.level, equipped: p.equipped, areaLevel: area })) {
    L.anchors.interestingRare = true;
    p.res.firstInterestingRare = p.playSec;
  }
  noteDecision(p, it, area);
  considerEquip(p, it, area);
}

interface Where { areaId: 'courtyard' | 'ossuary'; area: number; descent: number; floor: number; firstRuns: boolean }

/** One source through the game's own rollDrops; everything is picked up (full-clear policy). Returns the Ash dropped. */
function roll(p: SimPlayer, ref: DropRef, where: Where, baseXp = 0): number {
  const ctx: LootRollCtx = {
    areaId: where.areaId, areaLevel: where.area, descent: where.descent, floor: where.floor, classId: 'revenant',
    playSecAtWorldStart: p.playSec, knownVerses: [], firstRuns: where.firstRuns,
    playSec: p.playSec, heroLevel: p.level, tf: tfOf(p.equipped), loadout: summaryOf(p.equipped), equipped: p.equipped,
  };
  const out: Drop[] = [];
  const rolls0 = p.res.report.rolls;
  rollDrops(ref, ctx, p.ledger, out, { pool: p.pool, report: p.res.report, anchors: p.anchors });
  const n = p.res.report.rolls - rolls0;
  p.res.rollsBySource[ref.kind] = (p.res.rollsBySource[ref.kind] ?? 0) + n;
  if (where.areaId === 'ossuary' && where.area >= LEGENDARY_MIN_AREA && p.playSec >= LEGENDARY_MIN_PLAY_SEC) p.res.legendaryEligibleRolls += n;
  let ash = 0;
  for (const d of out) {
    if (d.kind === 'item') pickUp(p, d.item, where.area);
    else if (d.kind === 'currency') { p.res.currency[d.id] += d.amount; if (d.id === 'ash') ash += d.amount; }
  }
  if (baseXp > 0) addXp(p, killXp(baseXp, p.level, where.area), where.area);
  return ash;
}

const pos = { x: 0, y: 0 };

function courtyardRun(p: SimPlayer): void {
  p.ledger = beginRun(p.ledger);
  const run = p.ledger.run;
  const area = courtyardArea(p.level);
  const where: Where = { areaId: 'courtyard', area, descent: 0, floor: 1, firstRuns: p.runs < URN_MAGIC_RUNS };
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

/** Regular rooms in the full-clear walk order: depth-first over door edges from the entry (secret detour and boss fight are modelled separately). */
export function walkOrder(layout: DungeonLayout): RoomInstance[] {
  const byId = new Map(layout.rooms.map((r) => [r.id, r]));
  const adj = new Map<number, number[]>();
  for (const e of layout.edges) {
    if (e.kind !== 'door') continue;
    (adj.get(e.a) ?? adj.set(e.a, []).get(e.a)!).push(e.b);
    (adj.get(e.b) ?? adj.set(e.b, []).get(e.b)!).push(e.a);
  }
  const main = new Set(layout.mainPath);
  const out: RoomInstance[] = [];
  const seen = new Set<number>();
  const visit = (id: number): void => {
    if (seen.has(id)) return;
    seen.add(id);
    const r = byId.get(id);
    if (!r || r.role === 'secret' || r.role === 'boss') return;
    out.push(r);
    // Branches first, the main path last (the exit is left for the end of a full clear).
    const next = [...(adj.get(id) ?? [])].sort((a, b) => Number(main.has(a)) - Number(main.has(b)) || a - b);
    for (const n of next) visit(n);
  };
  visit(layout.entry);
  for (const r of layout.rooms) if (!seen.has(r.id) && r.role !== 'secret' && r.role !== 'boss') { seen.add(r.id); out.push(r); }
  return out;
}

/** Seconds of one room for skill s (per-role seconds; combat scaled by its budget, SPEC §4.13). */
function roomSec(p: SimPlayer, r: RoomInstance, pace: PaceCalibration): number {
  const enc = r.encounter;
  const defs = enc ? enc.packs.reduce((a, k) => a + k.defs.length, 0) : 0;
  const sec = pace.sec;
  // A measured role mean already holds the treasure guard packs and the transit stragglers on average.
  const measured = (x: number | undefined): boolean => pace.measured && x !== undefined;
  switch (r.role) {
    case 'combat': return combatSec(p.rng, enc?.budget ?? pace.combatRefBudget, p.skill, sec.combat, pace.combatRefBudget);
    case 'elite': return (sec.elite ?? PACE.eliteSec) * p.skill;
    case 'treasure': return (sec.treasure ?? PACE.treasureSec) + (enc && !measured(sec.treasure) ? PACE.treasureGuardSec * p.skill : 0);
    case 'transit': return (sec.transit ?? PACE.transitSec) + (measured(sec.transit) ? 0 : PACE.transitStragglerSec * defs);
    case 'entry': return sec.entry ?? PACE.entrySec;
    case 'exit': return sec.exit ?? PACE.exitSec;
    case 'font': return sec.font ?? PACE.fontSec;
    case 'antechamber': return sec.antechamber ?? PACE.exitSec;
    default: return sec[r.role] ?? PACE.transitSec;
  }
}

/** One Ossuary floor of the expedition walked room by room; returns its result. */
function ossuaryFloor(p: SimPlayer, layout: DungeonLayout, run: number, d: number, f: 1 | 2 | 3, firstRuns: boolean, urn: { pending: boolean }, pace: PaceCalibration): FloorResult {
  const area = ossuaryArea(d, f);
  const where: Where = { areaId: 'ossuary', area, descent: d, floor: f, firstRuns };
  const t0 = p.playSec;
  const vk = `${d}:${f}`;
  const secretFound = p.rng.next() < (p.visited.has(vk) ? FLOOR_PROFILE.secretLater : FLOOR_PROFILE.secretFirst);
  p.visited.add(vk);
  p.floor = { start: { ...p.equipped }, mixed: false, competing: new Map() };
  const res: FloorResult = { descent: d, floor: f, sec: 0, elites: 0, chests: 0, secret: secretFound, kills: 0, mixed: false, competing: false };
  const rooms = walkOrder(layout);
  const R = rooms.length;
  const deg = new Map<number, number>();
  for (const edge of layout.edges) {
    if (edge.kind !== 'door' || edge.a === layout.boss || edge.b === layout.boss) continue;
    deg.set(edge.a, (deg.get(edge.a) ?? 0) + 1);
    deg.set(edge.b, (deg.get(edge.b) ?? 0) + 1);
  }
  const leaves = rooms.filter((r) => r.id !== layout.entry && (deg.get(r.id) ?? 0) <= 1).length;
  const branch = rooms.filter((r) => !r.critical).length;
  const doorSec = ((R - 1) + (R - leaves)) * PACE.doorSec / Math.max(1, R);
  const died = p.rng.next() < PACE.deathChance;
  function clearEncounter(room: RoomInstance): void {
    let s = 0;
    for (const pack of room.encounter?.packs ?? []) for (const def of pack.defs) {
      const elite = def.elite !== undefined;
      const xp = (ENEMIES[def.defId]?.xp ?? 0) * (elite ? ELITE_XP_MULT : 1);
      roll(p, { kind: elite ? 'elite' : 'kill', key: ossuarySpawnKey(run, d, f, room.id, s++), pos, roomId: room.id }, where, xp);
      res.kills++;
      if (elite) res.elites++;
    }
  }
  for (const r of rooms) {
    p.playSec += doorSec + roomSec(p, r, pace) * (died ? PACE.deathMult : 1);
    const enc = r.encounter;
    if (enc) {
      clearEncounter(r);
      // The opening urn breaks on the expedition's first sealed-encounter clear (always on floor 1, SPEC §1.3, R13): the
      // director's and the session's rule (`sealsDoors`: combat, elite and guarded treasure; never a transit's stragglers).
      if (urn.pending && sealsDoors(r.role, enc)) {
        urn.pending = false;
        roll(p, { kind: 'urn', key: ossuaryUrnKey(run, d), pos, roomId: r.id }, where);
      }
    }
    if (r.role === 'treasure') {
      for (const c of r.chests) { roll(p, { kind: 'chest', key: ossuaryChestKey(run, d, f, r.id, c.id), pos, roomId: r.id }, where); res.chests++; }
    }
    if (secretFound && r.id === layout.secret.hostId) {
      p.playSec += PACE.secretDetourSec;
      const secret = layout.rooms.find(room => room.id === layout.secret.roomId)!;
      clearEncounter(secret);
      roll(p, { kind: 'secret', key: ossuarySecretKey(run, d, f), pos, roomId: layout.secret.roomId }, where);
    }
  }
  p.playSec += branch * PACE.backtrackSec + PACE.floorSummarySec;
  res.sec = p.playSec - t0;
  res.mixed = p.floor.mixed;
  res.competing = [...p.floor.competing.values()].some((n) => n >= 2);
  p.floor = null;
  if (area >= 16) p.ledger.mythicEligibleSec += res.sec;
  return res;
}

/** 'parity' policy: the highest unlocked Descent whose floor-3 elite / chest items (area + 1) the hero can equip. */
export function parityDescent(p: { unlocked: number; level: number }): number {
  let d = 1;
  for (let k = 2; k <= p.unlocked; k++) if (ossuaryArea(k, 3) + 1 - REQ_LEVEL_SLACK <= p.level) d = k;
  return d;
}

function expedition(p: SimPlayer, layouts: LayoutSource, vigil: boolean, pace: PaceCalibration): void {
  p.ledger = beginRun(p.ledger);
  const run = p.ledger.run;
  const runSeed = expeditionSeed(p.ledger.seed, run);
  const d = p.parity ? parityDescent(p) : p.unlocked;
  if (p.playSec <= 1800) p.res.descents30.push(d);
  const firstRuns = p.runs < URN_MAGIC_RUNS;
  const urn = { pending: true };
  const session: SessionResult = { sec: 0, elites: 0, ash: 0 };
  let vigilRoomId = 0;
  for (const f of [1, 2, 3] as const) {
    const ash0 = p.res.currency.ash;
    const layout = layouts(runSeed, d, f);
    if (f === 3) vigilRoomId = layout.boss ?? layout.exit;
    const fr = ossuaryFloor(p, layout, run, d, f, firstRuns, urn, pace);
    p.res.floors.push(fr);
    p.res.floorSecs.push(fr.sec);
    if (f <= 2) { session.sec += fr.sec; session.elites += fr.elites; session.ash += p.res.currency.ash - ash0; }
  }
  p.res.sessions.push(session);
  if (vigil) {
    const va = vigilArea(d);
    p.playSec += vigilSec(p.rng, p.skill);
    roll(p, { kind: 'boss', key: ossuaryVigilKey(run, d), pos, roomId: vigilRoomId, descent: d },
      { areaId: 'ossuary', area: va, descent: d, floor: 3, firstRuns }, VIGIL_XP);
    if (d < 5 && p.ledger.vigilFirstKills.includes(d)) p.unlocked = Math.max(p.unlocked, d + 1);
  } else if (d < 5) {
    // With the Vigil disabled, the sealed floor-3 gate unlocks the next Descent.
    p.unlocked = Math.max(p.unlocked, d + 1);
  }
  p.runs++;
  p.res.expeditions++;
}

/** One seeded player for `opts.hours` of played time. */
export function simulatePlayer(seed: number, opts: HarnessOpts): PlayerResult {
  const rng = new Rng(hash32(seed, 0x9ace));
  const skill = drawSkill(rng);
  const p: SimPlayer = {
    seed, skill, rng, ledger: createLedger(seed), level: 1, xp: 0, equipped: { weapon: starterWeapon(`starter${seed}`) },
    playSec: 0, runs: 0, unlocked: 1, visited: new Set(), pool: opts.pool ?? ACTIVE_POOL, anchors: opts.anchors ?? ANCHORS_LIVE, c7: opts.c7 ?? true, floor: null,
    parity: opts.descentPolicy === 'parity', bag: opts.bag ? [] : null,
    res: {
      seed, skill, playSec: 0, firstDrop: null, firstUpgrade: null, firstRare: null, firstInterestingRare: null, firstLegendary: null,
      legendaries: [], level: 1, level10At: null, level20At: null, floorSecs: [], floors: [], sessions: [], courtyardRuns: 0, expeditions: 0,
      rollsBySource: {}, report: emptyRollReport(), currency: { ash: 0, embers: 0, tears: 0 }, legendaryEligibleRolls: 0,
      items: 0, aboveLevel: 0, rares30: 0, rares30AboveLevel: 0, bagKept: 0, bagOffered: 0, descents30: [],
    },
  };
  const layouts = opts.layouts ?? generatorLayouts;
  const pace = opts.pace ?? roleSeconds();
  const end = opts.hours * 3600;
  const cyEnd = opts.profile === 'courtyardFirst' ? (opts.courtyardSec ?? 600) : 0;
  while (p.playSec < cyEnd) courtyardRun(p);
  while (p.playSec < end) expedition(p, layouts, opts.vigil ?? false, pace);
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

export type PctKey = 'floor' | 'firstDrop' | 'firstUpgrade' | 'firstRare' | 'firstInterestingRare' | 'firstLegendary' | 'laterLegendary' | 'level10' | 'level20';

export interface HarnessSummary {
  players: number; hours: number; profile: HarnessProfile; pool: LootPoolId; anchors: boolean; vigil: boolean;
  /** Sensitivities (HarnessOpts): the Descent policy and the bag of above-level items; bag items kept / offered again per player. */
  descentPolicy: 'highest' | 'parity'; bag: boolean; bagKeptPerPlayer: number; bagOfferedPerPlayer: number;
  /** Median Descent entered by the expeditions that started in the first 30 min of play. */
  descent30: number | null;
  /** Minutes of play (floor: minutes per floor). */
  pct: Record<PctKey, [number | null, number | null, number | null]>;
  pInterestingBy30: number;
  /** 2-minute guarantee: share of players with an item drop and an equipped upgrade within 120 s of play. */
  pDropAndUpgradeBy2Min: number;
  /** 5-minute floor: share of floors with ≥ 1 elite and ≥ 1 chest; C7 proxy shares. */
  floorEliteAndChest: number; floorC7: number; floorMixed: number; floorCompeting: number; floors: number;
  /** 15-minute session (floors 1–2 of an expedition): ≥ 2 elites; its Ash ≥ the Enhance +1 price; both; median minutes. */
  session2Elites: number; sessionEnhance1: number; sessionBoth: number; sessionMin: number | null;
  /** Share of picked-up items above the hero's level (all; Rares of the first 30 min); median Descent at 30 min. */
  aboveLevelShare: number; rares30AboveLevelShare: number;
  rollsPerHour: Record<string, number>; itemRollsPerHour: number; rarePerHour: number; legendaryPerHour: number; legendaryEligibleRollsPerHour: number;
  rarity: Record<Rarity, number>;
  pityPer10h: number; pityShareOfLegendaries: number; anchorFallbacks: number; anchorRare: number; anchorLegendary: number;
  ashPerHour: number; embersPerHour: number; tearsPerHour: number;
}

export function summarize(results: readonly PlayerResult[], opts: HarnessOpts): HarnessSummary {
  const min = (x: number | null): number | null => (x === null ? null : x / 60);
  const p3 = (xs: (number | null)[]): [number | null, number | null, number | null] => [min(percentile(xs, 0.1)), min(percentile(xs, 0.5)), min(percentile(xs, 0.9))];
  const hours = results.reduce((a, r) => a + r.playSec, 0) / 3600 || 1;
  const rolls: Record<string, number> = {};
  const rarity: Record<Rarity, number> = { common: 0, magic: 0, rare: 0, legendary: 0, set: 0, mythic: 0 };
  let pity = 0, fallbacks = 0, aRare = 0, aLeg = 0, leg = 0, ash = 0, embers = 0, tears = 0, items = 0, eligible = 0;
  let itemsAll = 0, above = 0, r30 = 0, r30a = 0, bagKept = 0, bagOffered = 0;
  for (const r of results) {
    for (const [k, v] of Object.entries(r.rollsBySource)) rolls[k] = (rolls[k] ?? 0) + v;
    for (const k of Object.keys(rarity) as Rarity[]) rarity[k] += r.report.byRarity[k];
    pity += r.report.pityForced; fallbacks += r.report.anchorFallbacks; aRare += r.report.anchorRare; aLeg += r.report.anchorLegendary;
    leg += r.report.byRarity.legendary; ash += r.currency.ash; embers += r.currency.embers; tears += r.currency.tears; items += r.report.rolls;
    eligible += r.legendaryEligibleRolls;
    itemsAll += r.items; above += r.aboveLevel; r30 += r.rares30; r30a += r.rares30AboveLevel; bagKept += r.bagKept; bagOffered += r.bagOffered;
  }
  for (const k of Object.keys(rolls)) rolls[k] /= hours;
  const floors = results.flatMap((r) => r.floors);
  const sessions = results.flatMap((r) => r.sessions);
  const share = <T>(xs: readonly T[], f: (x: T) => boolean): number => (xs.length > 0 ? xs.filter(f).length / xs.length : 0);
  const enhance1 = ENHANCE_COSTS[0].ash;
  return {
    players: results.length, hours: opts.hours, profile: opts.profile, pool: opts.pool ?? ACTIVE_POOL, anchors: opts.anchors ?? ANCHORS_LIVE, vigil: opts.vigil ?? false,
    descentPolicy: opts.descentPolicy ?? 'highest', bag: opts.bag ?? false,
    bagKeptPerPlayer: results.length > 0 ? bagKept / results.length : 0, bagOfferedPerPlayer: results.length > 0 ? bagOffered / results.length : 0,
    descent30: percentile(results.flatMap((r) => r.descents30), 0.5),
    pct: {
      floor: p3(results.flatMap((r) => r.floorSecs)),
      firstDrop: p3(results.map((r) => r.firstDrop)),
      firstUpgrade: p3(results.map((r) => r.firstUpgrade)),
      firstRare: p3(results.map((r) => r.firstRare)),
      firstInterestingRare: p3(results.map((r) => r.firstInterestingRare)),
      firstLegendary: p3(results.map((r) => r.firstLegendary)),
      laterLegendary: p3(results.flatMap((r) => r.legendaries.slice(1).map((t, i) => t - r.legendaries[i]))),
      level10: p3(results.map((r) => r.level10At)),
      level20: p3(results.map((r) => r.level20At)),
    },
    pInterestingBy30: share(results, (r) => r.firstInterestingRare !== null && r.firstInterestingRare <= 1800),
    pDropAndUpgradeBy2Min: share(results, (r) => r.firstDrop !== null && r.firstDrop <= 120 && r.firstUpgrade !== null && r.firstUpgrade <= 120),
    floorEliteAndChest: share(floors, (f) => f.elites >= 1 && f.chests >= 1),
    floorC7: share(floors, (f) => f.mixed || f.competing), floorMixed: share(floors, (f) => f.mixed), floorCompeting: share(floors, (f) => f.competing),
    floors: floors.length,
    session2Elites: share(sessions, (s) => s.elites >= 2), sessionEnhance1: share(sessions, (s) => s.ash >= enhance1),
    sessionBoth: share(sessions, (s) => s.elites >= 2 && s.ash >= enhance1), sessionMin: min(percentile(sessions.map((s) => s.sec), 0.5)),
    aboveLevelShare: itemsAll > 0 ? above / itemsAll : 0, rares30AboveLevelShare: r30 > 0 ? r30a / r30 : 0,
    rollsPerHour: rolls, itemRollsPerHour: items / hours, rarePerHour: rarity.rare / hours, legendaryPerHour: rarity.legendary / hours,
    legendaryEligibleRollsPerHour: eligible / hours, rarity,
    pityPer10h: (pity / hours) * 10, pityShareOfLegendaries: leg > 0 ? pity / leg : 0,
    anchorFallbacks: fallbacks, anchorRare: aRare, anchorLegendary: aLeg,
    ashPerHour: ash / hours, embersPerHour: embers / hours, tearsPerHour: tears / hours,
  };
}

const fmt = (x: number | null): string => (x === null ? '> horizon' : x.toFixed(1));
const pc = (x: number): string => `${(x * 100).toFixed(1)} %`;

/** One row of the tuning record (SPEC §4.13 knob order): a knob step and what the gating profile measured after it. */
export interface TuningStep {
  step: string; knob: string; change: string;
  /** First interesting Rare and first Legendary P10 / P50 / P90 (min of play); anchor fallbacks. */
  ir: readonly [number, number, number]; leg: readonly [number, number, number]; fallbacks: number;
}

export interface ReportMeta {
  date: string; wallSec: number; paceSource: string; layoutSource: string; commit?: string;
  /**
   * Why the verdicts are not final evidence yet (e.g. 'stub floors', 'fallback pace'): each verdict line is prefixed with
   * them (`provisionalTags`). Empty / absent = generator floors and the dungeon.sim pace.
   */
  provisional?: readonly string[];
  /** The tuning record (harness v2): how the knobs moved the C2 numbers, and on what runs it was measured. */
  tuning?: { rows: readonly TuningStep[]; measuredOn: string };
}

/**
 * C2 bands (SPEC §4.13 / GAME_BALANCE §8.6 rows 1–2 ± 15 %; M2_PLAN §4.7): P10 / P50 / P90 [lo, hi] in minutes of play.
 * The P50 bands are the PLAN's rounded 17–23 / 46–62.
 */
export const C2_BANDS: Readonly<Record<'firstInterestingRare' | 'firstLegendary', readonly [readonly [number, number], readonly [number, number], readonly [number, number]]>> = {
  firstInterestingRare: [[8.4, 11.4], [17, 23], [24.3, 32.9]],
  firstLegendary: [[23, 31], [46, 62], [59.5, 80.5]],
};
/** Pity must fire on fewer than this share of Legendaries; P(interesting Rare by 30 min) at least this. */
export const C2_PITY_MAX = 0.12;
export const C2_P30_MIN = 0.8;

/** C2 verdict of one summary (the gating profile): every band, pity, fallbacks, the 30-minute guarantee. */
export function c2Verdict(s: HarnessSummary): { pass: boolean; misses: string[] } {
  const misses: string[] = [];
  for (const k of ['firstInterestingRare', 'firstLegendary'] as const) {
    const names = ['P10', 'P50', 'P90'];
    C2_BANDS[k].forEach(([lo, hi], i) => {
      const v = s.pct[k][i];
      if (v === null || v < lo || v > hi) misses.push(`${k} ${names[i]} ${fmt(v)} outside ${lo}–${hi}`);
    });
  }
  if (!(s.pityShareOfLegendaries < C2_PITY_MAX)) misses.push(`pity ${pc(s.pityShareOfLegendaries)} of Legendaries ≥ 12 %`);
  if (s.anchorFallbacks !== 0) misses.push(`anchor fallbacks ${s.anchorFallbacks}`);
  if (!(s.pInterestingBy30 >= C2_P30_MIN)) misses.push(`P(interesting Rare by 30 min) ${pc(s.pInterestingBy30)} < 80 %`);
  return { pass: misses.length === 0, misses };
}

/** The provisional tags of a run: the W0 stub's authored floors (contentHash 'w0') and the SPEC fallback pace. */
export function provisionalTags(contentHash: string, paceMeasured: boolean): string[] {
  const tags: string[] = [];
  if (contentHash === 'w0') tags.push('stub floors');
  if (!paceMeasured) tags.push('fallback pace');
  return tags;
}

const policyText = (s: HarnessSummary): string => `Descent ${s.descentPolicy}${s.bag ? ' + bag' : ''}`;

/** Item rolls per floor of a summary (all sources; the urn counted once per expedition). */
export const itemRollsPerFloor = (s: HarnessSummary): number => (s.floors > 0 ? (s.itemRollsPerHour * s.players * s.hours) / s.floors : 0);

/** The generated reading of the model sensitivities: does a model variant close the C7 / 30-minute misses? */
export function modelReading(g: HarnessSummary, model: readonly HarnessSummary[]): string {
  const all = [g, ...model];
  const best = all.reduce((a, b) => (b.floorC7 > a.floorC7 ? b : a));
  const p30 = all.map((s) => s.pInterestingBy30);
  const c7 = best.floorC7 >= 0.8
    ? `the C7 proxy reaches ${pc(best.floorC7)} under ${policyText(best)}: the miss is a model artefact of the gating policy`
    : `the model variants move the C7 proxy from ${pc(g.floorC7)} to at most ${pc(best.floorC7)} (${policyText(best)}), still below 80 %: the miss is not the Descent policy or the missing bag alone but the per-floor item stream (${itemRollsPerFloor(g).toFixed(1)} item rolls per floor over 10 slots; mixed-delta items ${pc(best.floorMixed)}, competing upgrades ${pc(best.floorCompeting)} of floors at best)`;
  const r30 = Math.max(...p30) >= 0.8
    ? `P(interesting Rare by 30 min) reaches ${pc(Math.max(...p30))} in a model variant`
    : `P(interesting Rare by 30 min) stays between ${pc(Math.min(...p30))} and ${pc(Math.max(...p30))} without the anchors (parity lowers it: Rares need area ≥ 4, Descent I floor 3), so the 30-minute guarantee rests on the interesting-Rare anchor (SPEC §4.6, Inc 3; see the anchors-on sensitivity)`;
  return `Reading (generated): ${c7}; ${r30}.`;
}

/** Markdown report of one or more summaries (C2 bands and the §1.2 guarantees next to the measured values). */
export function renderReport(summaries: readonly HarnessSummary[], meta: ReportMeta): string {
  const out: string[] = [
    '# Loot harness report v2 (M2 Increment 3)', '',
    `Generated ${meta.date} by \`tests/balance/loot.sim.ts\` (\`npm run sim\`) in ${meta.wallSec.toFixed(1)} s${meta.commit ? ` at ${meta.commit}` : ''}.`, '',
    '**What is real:** the game\'s own `rollDrops` (cascade, gates, TF, floors, keyed streams, the first-runs urn, the',
    'played-time anchors, pity, the named pick with its discovery weight, the Vigil\'s first-kill bonus and Tears), the hero\'s',
    'ledger, the game\'s drop keys, C\'s `isInterestingRare` / `estimate`, A\'s equip rules, the XP curve, and the floors:',
    `${meta.layoutSource}, walked room by room with their encounter rosters, chests, the opening urn and the secret reliquary.`,
    `**What is a model:** the clock (per-role seconds: ${meta.paceSource}), skill (LogNormal 0.25), the secret-find chances`,
    '(0.6 first visit, 0.85 later [est]), deaths (5 % of floors × 1.5 time), no bag (items above the hero\'s level are',
    'discarded; the bag sensitivity keeps them), the highest-Descent policy (the parity sensitivity holds the Descent at the',
    'hero\'s level), a greedy equip policy, the C7 decision PROXY (mixed-delta item or two competing Magic+ upgrades for one',
    'slot on a floor; navigation never counts), and **the Ashen Vigil**: fought after floor 3 (8 s + 85 s × skill, 15 % need',
    'a second attempt × 1.6) at area min(16, area(d, 3) + 1); its drops are the game\'s (`ossuaryVigilKey`, source `boss`); its',
    'first kill per Descent unlocks the next one. The floor-3 antechamber counts as a regular room. The arena is timed once,',
    'as the Vigil fight. Discovered reliquaries pay their authored keeper XP and kill drops before the chest.',
    'The clock budgets 11 seconds for the whole secret detour, including these fights. Choir summons give no loot or XP.',
    'Named powers do not change this model’s combat times. The build and harness can select loot pools independently.', '',
    `Pace constants (SPEC §4.13): ${JSON.stringify(PACE)}`, '',
  ];
  const tag = meta.provisional && meta.provisional.length > 0 ? `[${meta.provisional.join(', ')}] ` : '';
  if (tag) {
    out.push(`**PROVISIONAL:** every verdict below is tagged ${tag.trim()}: ${meta.provisional!.includes('stub floors') ? 'the floors are the three AUTHORED W0 floors (generateFloor is still the W0 stub), not generated floors' : ''}${meta.provisional!.length > 1 ? '; ' : ''}${meta.provisional!.includes('fallback pace') ? 'the clock is the SPEC §4.13 constants, not the dungeon.sim measurement' : ''}. Re-run \`npm run sim\` on B\'s generator and DUNGEON_PACE before treating them as Inc 2 evidence (PLAN §3.7 "rates measured from real floors").`, '');
  }
  const g = summaries[0];
  if (g) {
    const c2 = c2Verdict(g);
    out.push(`## C2 (M2_PLAN §4.7): profile \`${g.profile}\` · pool \`${g.pool}\` · anchors ${g.anchors ? 'live' : 'off'} · Vigil ${g.vigil ? 'modelled' : 'none'} · ${g.players} players × ${g.hours} h — **${c2.pass ? 'PASS' : 'FAIL'}**`, '');
    out.push('| Measure (min of play) | P10 | P50 | P90 | Band P10 · P50 · P90 (± 15 %) | In band |', '|---|---|---|---|---|---|');
    for (const k of ['firstInterestingRare', 'firstLegendary'] as const) {
      const pv = g.pct[k], bd = C2_BANDS[k];
      const ok = pv.every((x, i) => x !== null && x >= bd[i][0] && x <= bd[i][1]);
      out.push(`| ${k === 'firstInterestingRare' ? 'First interesting Rare' : 'First Legendary'} | ${fmt(pv[0])} | ${fmt(pv[1])} | ${fmt(pv[2])} | ${bd.map(([lo, hi]) => `${lo}–${hi}`).join(' · ')} | ${ok ? 'yes' : '**no**'} |`);
    }
    out.push('');
    out.push(`- ${tag}Pity triggers: ${pc(g.pityShareOfLegendaries)} of Legendaries (${g.pityPer10h.toFixed(2)} per 10 h) — ${g.pityShareOfLegendaries < C2_PITY_MAX ? 'meets' : '**MISSES**'} < 12 %.`);
    out.push(`- ${tag}Anchor fallbacks ${g.anchorFallbacks} of ${g.anchorRare} interesting-Rare anchors (target 0); Legendary anchors ${g.anchorLegendary} (players ${g.players}).`);
    out.push(`- ${tag}P(an interesting Rare by 30 min of play): ${pc(g.pInterestingBy30)} — ${g.pInterestingBy30 >= C2_P30_MIN ? 'meets' : '**MISSES**'} ≥ 80 % (SPEC §1.2).`);
    if (!c2.pass) out.push(`- ${tag}C2 misses: ${c2.misses.join('; ')}.`);
    const cy = summaries.find((x) => x.profile === 'courtyardFirst' && x.anchors === g.anchors && x.descentPolicy === g.descentPolicy && x.bag === g.bag);
    if (cy) {
      out.push(`- ${tag}Courtyard-first sensitivity (reported, does not gate C2): first interesting Rare ${cy.pct.firstInterestingRare.map(fmt).join(' / ')} min, first Legendary ${cy.pct.firstLegendary.map(fmt).join(' / ')} min, P(interesting Rare by 30 min) ${pc(cy.pInterestingBy30)}.`);
    }
    out.push('');
    if (meta.tuning && meta.tuning.rows.length > 0) {
      out.push('### Tuning record (SPEC §4.13 knob order: P10 movers, then P90, then P50)', '');
      out.push('| Step | Knob | Change | First interesting Rare P10 / P50 / P90 | First Legendary P10 / P50 / P90 | Anchor fallbacks |', '|---|---|---|---|---|---|');
      for (const t of meta.tuning.rows) out.push(`| ${t.step} | ${t.knob} | ${t.change} | ${t.ir.map((x) => x.toFixed(1)).join(' / ')} | ${t.leg.map((x) => x.toFixed(1)).join(' / ')} | ${t.fallbacks} |`);
      out.push('', `Measured on: ${meta.tuning.measuredOn}`, '');
    }
    out.push('## Other verdicts (SPEC §1.2 session guarantees, C7 proxy, rates)', '');
    const v = (ok: boolean): string => (ok ? 'meets' : '**MISSES**');
    const flP50 = g.pct.floor[1], flP90 = g.pct.floor[2], ir = g.pct.firstInterestingRare[1];
    out.push(`### Verdicts (profile \`${g.profile}\`, anchors ${g.anchors ? 'on' : 'off'}, ${policyText(g)}; generated)`, '');
    out.push(`- ${tag}Floor time P50 ${fmt(flP50)} / P90 ${fmt(flP90)} min: ${v(flP50 !== null && flP50 <= 5 && flP90 !== null && flP90 <= 6.5)} ≤ 5.0 / ≤ 6.5 (pace model; dungeon.sim owns this gate).`);
    out.push(`- ${tag}2-minute guarantee (drop + equipped upgrade ≤ 120 s): ${pc(g.pDropAndUpgradeBy2Min)} — ${v(g.pDropAndUpgradeBy2Min >= 0.999)} every player.`);
    out.push(`- ${tag}5-minute floor, ≥ 1 elite and ≥ 1 chest: ${pc(g.floorEliteAndChest)} — ${v(g.floorEliteAndChest >= 0.999)} every floor.`);
    out.push(`- ${tag}C7 decision proxy: ${pc(g.floorC7)} of floors — ${v(g.floorC7 >= 0.8)} ≥ 80 %.`);
    out.push(`- ${tag}15-minute session: ≥ 2 elites ${pc(g.session2Elites)}, Enhance +1 from its own Ash ${pc(g.sessionEnhance1)} — ${v(g.session2Elites >= 0.999 && g.sessionEnhance1 >= 0.9)} (always / ≥ 90 %).`);
    out.push(`- ${tag}P(interesting Rare by 30 min): ${pc(g.pInterestingBy30)} — ${v(g.pInterestingBy30 >= 0.8)} ≥ 80 %${g.anchors ? '' : ' (anchors off; the anchors-on sensitivity below)'}.`);
    out.push(`- ${tag}First interesting Rare P50 ${fmt(ir)} min (C2 band 17–23): ${v(ir !== null && ir >= 17 && ir <= 23)} the band.`);
    out.push(`- ${tag}Items above the hero's level at pickup: ${pc(g.aboveLevelShare)} of all items (${pc(g.rares30AboveLevelShare)} of the first-30-min Rares): the highest-Descent policy (a new Descent after every first Vigil kill) outruns the XP curve, which lowers the upgrade, interesting-Rare and C7 numbers above.`);
    out.push(`- ${tag}Grave Ash ${g.ashPerHour.toFixed(0)} per hour of play (SPEC §4.12 estimate ≈ 240; calibration scheduled for Increment 5).`);
    out.push(`- ${tag}Anchor fallbacks ${g.anchorFallbacks}${g.anchors ? '' : ' (anchors off)'}; suppressed duplicates: not modelled (the runtime counts them; expected 0).`, '');
    const same = (s: HarnessSummary): boolean => s.descentPolicy === g.descentPolicy && s.bag === g.bag;
    for (const s of summaries.slice(1)) {
      if (s.profile === g.profile && s.anchors !== g.anchors && same(s)) {
        out.push(`${tag}Sensitivity, anchors ${s.anchors ? 'on' : 'off'}: P(interesting Rare by 30 min) ${pc(s.pInterestingBy30)}, first interesting Rare P10 / P50 / P90 ${s.pct.firstInterestingRare.map(fmt).join(' / ')} min, first Legendary ${s.pct.firstLegendary.map(fmt).join(' / ')} min, pity ${pc(s.pityShareOfLegendaries)} of Legendaries, Rare anchors ${s.anchorRare} with ${s.anchorFallbacks} fallbacks.`, '');
      }
    }
    const model = summaries.slice(1).filter((s) => s.profile === g.profile && s.anchors === g.anchors && !same(s));
    if (model.length > 0) {
      out.push('**Sensitivity of the C7 proxy and first-Rare timing**: the same profile with the Descent held at hero-level parity and / or a bag that keeps above-level items and offers them again on level-up.', '');
      out.push('| Run | C7 proxy (mixed · competing) | P(interesting Rare by 30 min) | first interesting Rare P50 | items above level | median Descent, first 30 min | bag kept / offered per player |', '|---|---|---|---|---|---|---|');
      for (const s of [g, ...model]) {
        out.push(`| ${policyText(s)} | ${pc(s.floorC7)} (${pc(s.floorMixed)} · ${pc(s.floorCompeting)}) | ${pc(s.pInterestingBy30)} | ${fmt(s.pct.firstInterestingRare[1])} min | ${pc(s.aboveLevelShare)} | ${s.descent30 ?? '—'} | ${s.bag ? `${s.bagKeptPerPlayer.toFixed(1)} / ${s.bagOfferedPerPlayer.toFixed(1)}` : '—'} |`);
      }
      out.push('', `${tag}${modelReading(g, model)}`, '');
    }
  }
  for (const s of summaries) {
    out.push(`## Profile \`${s.profile}\` · pool \`${s.pool}\` · anchors ${s.anchors ? 'on' : 'off'} · ${policyText(s)} · Vigil ${s.vigil ? 'modelled' : 'none'} · ${s.players} players × ${s.hours} h`, '');
    out.push('| Measure (min of play) | P10 | P50 | P90 | Target (SPEC §1.2 / §4.13) |', '|---|---|---|---|---|');
    const band: Partial<Record<PctKey, string>> = {
      floor: 'P50 ≤ 5.0 · P90 ≤ 6.5 (dungeon.sim gates it)', firstDrop: '≤ 2 (the opening urn)', firstUpgrade: '≤ 2',
      firstInterestingRare: 'C2: 8.4–11.4 · **17–23** · 24.3–32.9', firstLegendary: 'C2: 23–31 · **46–62** · 59.5–80.5',
    };
    for (const [k, v] of Object.entries(s.pct) as [PctKey, [number | null, number | null, number | null]][]) out.push(`| ${k} | ${fmt(v[0])} | ${fmt(v[1])} | ${fmt(v[2])} | ${band[k] ?? '—'} |`);
    out.push('', '**Session guarantees (SPEC §1.2)**', '', '| Guarantee | Measured | Target |', '|---|---|---|');
    out.push(`| 2 min: an item drop and an equipped upgrade within 120 s of play | ${pc(s.pDropAndUpgradeBy2Min)} of players | every run (the urn) |`);
    out.push(`| 5 min: floors with ≥ 1 elite and ≥ 1 chest | ${pc(s.floorEliteAndChest)} of ${s.floors} floors | 100 % |`);
    out.push(`| 5 min: floors with a C7 decision candidate (proxy) | ${pc(s.floorC7)} (mixed ${pc(s.floorMixed)} · competing ${pc(s.floorCompeting)}) | ≥ 80 % |`);
    out.push(`| 15 min (floors 1–2, median ${fmt(s.sessionMin)} min): ≥ 2 elites | ${pc(s.session2Elites)} | always |`);
    out.push(`| 15 min: the session's own Grave Ash ≥ Enhance +1 (${ENHANCE_COSTS[0].ash} Ash) | ${pc(s.sessionEnhance1)} (both: ${pc(s.sessionBoth)}) | ≥ 90 % [est] |`);
    out.push(`| 30 min: P(an interesting Rare by 30 min of play) | ${pc(s.pInterestingBy30)} | ≥ 80 % |`, '');
    out.push('| Source | item rolls / h |', '|---|---|');
    for (const [k, v] of Object.entries(s.rollsPerHour).sort()) out.push(`| ${k as DropSourceKind} | ${v.toFixed(1)} |`);
    out.push(`| **all** | **${s.itemRollsPerHour.toFixed(1)}** |`);
    const total = Object.values(s.rarity).reduce((a, b) => a + b, 0) || 1;
    out.push('', `Rarity histogram: ${Object.entries(s.rarity).filter(([, n]) => n > 0).map(([r, n]) => `${r} ${((n / total) * 100).toFixed(2)} %`).join(' · ')}`);
    out.push(`Rare per hour ${s.rarePerHour.toFixed(2)} · Legendary per hour ${s.legendaryPerHour.toFixed(2)} · Legendary-eligible item rolls per hour (Ossuary, area ≥ ${LEGENDARY_MIN_AREA}, ≥ ${LEGENDARY_MIN_PLAY_SEC / 60} min; the pool decides) ${s.legendaryEligibleRollsPerHour.toFixed(1)}`);
    out.push(`Items above the hero's level at pickup: ${pc(s.aboveLevelShare)} of all items, ${pc(s.rares30AboveLevelShare)} of the Rares found in the first 30 min (they cannot be equipped yet, so they are neither upgrades nor interesting; required level = item level − 3, and the highest-Descent policy unlocks a Descent per expedition)`);
    out.push(`Pity triggers per 10 h: ${s.pityPer10h.toFixed(2)} (${(s.pityShareOfLegendaries * 100).toFixed(1)} % of Legendaries; target < 12 %)`);
    out.push(`Anchors: Rare ${s.anchorRare}, Legendary ${s.anchorLegendary}, fallbacks ${s.anchorFallbacks} (target 0)`);
    out.push(`Grave Ash per hour ${s.ashPerHour.toFixed(1)} · Oath Embers per hour ${s.embersPerHour.toFixed(2)} · Martyr's Tears per hour ${s.tearsPerHour.toFixed(2)}`, '');
  }
  return out.join('\n') + '\n';
}
