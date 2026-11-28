/**
 * Headless runners for the balance harness. Everything goes through the real simulation entry
 * points — `startLab` + `stepWorld` for full runs, `createPlayer` / `createEnemy` + `stepWorld` for
 * the controlled time-to-kill and DPS scenarios — at the fixed 60 Hz step. Hit-stop is a real-time
 * pause in the game loop (it does not advance sim time), so it is skipped here and every time is
 * simulation time.
 *
 * M2 Inc 1: `runCourtyard` runs Courtyard Spoils (createHero → startCourtyard → stepWorld) with a bot wrapped in
 * `withRoomNav`; the lab runners are unchanged.
 */
import { createArenaMap, startLab } from '../../src/sim/arena';
import { courtyardArea } from '../../src/sim/dungeon/courtyard';
import { startCourtyard } from '../../src/sim/dungeon/director';
import { LAST_COMBAT_KEY } from '../../src/sim/combat';
import { GRACE_KEY, createEnemy } from '../../src/sim/enemies/factory';
import type { EliteModifierId } from '../../src/sim/enemies/elites';
import { createHero } from '../../src/sim/hero/create';
import { starterWeapon } from '../../src/sim/items/roll';
import { createPlayer } from '../../src/sim/player';
import { SIM_DT, stepWorld } from '../../src/sim/step';
import { emptyIntent } from '../../src/sim/types';
import type { Entity, InputIntent, PowerTierId } from '../../src/sim/types';
import { World, emptyMap } from '../../src/sim/world';
import { makeBot, withRoomNav } from './bots';
import type { BotName } from './bots';

export const TIERS: readonly PowerTierId[] = ['hollow', 'risen', 'ascendant'];
export const BOTS: readonly BotName[] = ['naive', 'skilled', 'reactive'];

// ───────────────────────────── full lab runs ─────────────────────────────

export interface WaveStats {
  wave: number;
  /** Sim seconds from the wave starting to its last enemy dying (null if not cleared). */
  clearTime: number | null;
  /**
   * "Wave engagement time": sim seconds from the first enemy of the wave becoming active (its spawn
   * grace / rise over, first decision) to the last kill. Null if not cleared or nothing ever woke.
   */
  engagement: number | null;
  damageTaken: number;
  /** Damage taken as a fraction of max life. */
  damageFrac: number;
  potions: number;
  dodges: number;
  /** Lowest life fraction during the wave. */
  minLife: number;
  died: boolean;
}

export interface RunResult {
  tier: PowerTierId;
  bot: BotName;
  seed: number;
  victory: boolean;
  /** Wave the player died on (null on victory / timeout). */
  defeatWave: number | null;
  timedOut: boolean;
  waves: WaveStats[];
  kills: number;
  elapsed: number;
}

export interface LabRunOptions {
  /** Abort after this much sim time (default 900 s). */
  maxSeconds?: number;
  startWave?: number;
  /** Called once after startLab (subscribe to world.events here). */
  onStart?(w: World): void;
  /** Called after every step (acceptance tests hook invariants here). */
  onStep?(w: World): void;
}

/** One full combat-laboratory run of `bot` at `tier` with `seed`. */
export function runLab(tier: PowerTierId, botName: BotName, seed: number, opts: LabRunOptions = {}): RunResult {
  const w = new World(createArenaMap(), seed);
  startLab(w, { tier, seed, startWave: opts.startWave });
  const bot = makeBot(botName, seed);
  opts.onStart?.(w);
  const p = w.player()!;
  const st = p.player!;
  const maxLife = p.health!.max;
  const waves: WaveStats[] = [];
  let cur: WaveStats | null = null;
  let waveStart = 0, takenAt = 0, potionsAt = 0, dodgesAt = 0, activeAt = -1;
  const maxSteps = Math.round((opts.maxSeconds ?? 900) / SIM_DT);

  const closeWave = (cleared: boolean, died: boolean): void => {
    if (!cur) return;
    cur.clearTime = cleared ? w.time - waveStart : null;
    cur.engagement = cleared && activeAt >= 0 ? w.time - activeAt : null;
    cur.damageTaken = st.stats.damageTaken - takenAt;
    cur.damageFrac = cur.damageTaken / maxLife;
    cur.potions = st.stats.potionsUsed - potionsAt;
    cur.dodges = st.stats.dodges - dodgesAt;
    cur.died = died;
    waves.push(cur);
    cur = null;
  };

  let timedOut = true;
  for (let n = 0; n < maxSteps; n++) {
    const before = w.director.phase;
    stepWorld(w, bot.intent(w), SIM_DT);
    w.drainFx();
    w.hitstop = 0;
    opts.onStep?.(w);
    const d = w.director;
    if (d.phase === 'fighting' && (before !== 'fighting' || !cur)) {
      cur = { wave: d.wave, clearTime: null, engagement: null, damageTaken: 0, damageFrac: 0, potions: 0, dodges: 0, minLife: 1, died: false };
      waveStart = w.time; takenAt = st.stats.damageTaken; potionsAt = st.stats.potionsUsed; dodgesAt = st.stats.dodges;
      activeAt = -1;
    }
    if (cur && activeAt < 0) {
      // The step on which the first enemy of the wave makes its first decision.
      for (const e of w.entities) {
        if (e.kind !== 'enemy' || !e.ai || !e.alive) continue;
        if (w.time - SIM_DT >= (e.ai.mem[GRACE_KEY] ?? Infinity) - 1e-9) { activeAt = w.time - SIM_DT; break; }
      }
    }
    if (cur) cur.minLife = Math.min(cur.minLife, Math.max(0, p.health!.hp / maxLife));
    if (before === 'fighting' && (d.phase === 'intermission' || d.phase === 'victory')) closeWave(true, false);
    if (d.phase === 'defeat') { closeWave(false, true); timedOut = false; break; }
    if (d.phase === 'victory') { timedOut = false; break; }
  }
  if (timedOut) closeWave(false, false);
  return {
    tier, bot: botName, seed,
    victory: w.director.phase === 'victory',
    defeatWave: w.director.phase === 'defeat' ? Math.max(1, w.director.wave) : null,
    timedOut,
    waves,
    kills: st.stats.kills,
    elapsed: w.director.elapsed,
  };
}

// ───────────────────────────── controlled TTK / DPS scenarios ─────────────────────────────

export type TtkCase =
  | 'husk' | 'ash_cultist' | 'bone_caller' | 'gorehound' | 'knight_flanked' | 'knight_frontal' | 'knight_split'
  | 'elite_husk' | 'elite_knight_flanked';

interface CaseDef { defId: string; elite?: EliteModifierId; frontal: boolean; opener: boolean; label: string }

export const TTK_CASES: Readonly<Record<TtkCase, CaseDef>> = {
  husk: { defId: 'husk', frontal: false, opener: false, label: 'Husk (34/5)' },
  ash_cultist: { defId: 'ash_cultist', frontal: false, opener: false, label: 'Ash Cultist (55/10)' },
  bone_caller: { defId: 'bone_caller', frontal: false, opener: false, label: 'Bone Caller (70/8)' },
  gorehound: { defId: 'gorehound', frontal: false, opener: false, label: 'Gorehound (80/20)' },
  knight_flanked: { defId: 'grave_knight', frontal: false, opener: false, label: 'Grave Knight, flanked (120/30)' },
  knight_frontal: { defId: 'grave_knight', frontal: true, opener: false, label: 'Grave Knight, frontal (guard cycles)' },
  knight_split: { defId: 'grave_knight', frontal: true, opener: true, label: 'Knight, Earthsplitter opener then frontal' },
  elite_husk: { defId: 'husk', elite: 'frenzied', frontal: false, opener: false, label: 'Elite Husk (85/5)' },
  elite_knight_flanked: { defId: 'grave_knight', elite: 'ironclad', frontal: false, opener: false, label: 'Elite Ironclad Knight (300/60), flanked' },
};

export interface TtkResult { hits: number; seconds: number; killed: boolean }

function forceRage(w: World, p: Entity, v: number): void {
  p.resource!.current = v;
  p.data[LAST_COMBAT_KEY] = w.time;
}

/**
 * Time to kill one stationary enemy from the first swing (GAME_BALANCE.md §5 model): the enemy
 * never acts (endless spawn grace; flanked cases also never turn), the Revenant holds attack from
 * 1.5 u away. Rage is pinned to 0 ("cold") or 100 ("hot") every step; the Earthsplitter opener
 * starts with exactly its 35 Rage and is then cold.
 */
export function measureTtk(tier: PowerTierId, c: TtkCase, hot: boolean, seed: number): TtkResult {
  const def = TTK_CASES[c];
  const w = new World(emptyMap(40, 40), seed);
  const p = createPlayer(w, { x: 20, y: 20 }, tier);
  p.facing = 0;
  const e = createEnemy(w, def.defId, { x: 21.5, y: 20 }, {
    spawnStyle: 'none', elite: !!def.elite, modifier: def.elite, facing: def.frontal ? Math.PI : 0, announce: false,
  });
  if (def.frontal) e.ai!.mem[GRACE_KEY] = Infinity;
  else e.ai = undefined;
  let first = -1, hits = 0, deathAt = -1;
  w.events.on('attackStarted', (ev) => { if (ev.source === p && first < 0) first = w.time; });
  w.events.on('hitLanded', (ev) => { if (ev.source === p && ev.target === e) hits++; });
  w.events.on('killed', (ev) => { if (ev.target === e) deathAt = w.time; });
  const steps = Math.round(60 / SIM_DT);
  for (let n = 0; n < steps && deathAt < 0; n++) {
    forceRage(w, p, def.opener && n === 0 ? 35 : hot ? 100 : 0);
    const i: InputIntent = emptyIntent();
    const dx = e.pos.x - p.pos.x, dy = e.pos.y - p.pos.y;
    const d = Math.hypot(dx, dy);
    i.aim = { x: dx / d, y: dy / d };
    if (def.opener && n === 0) {
      i.abilityPressed[2] = true;
      i.abilityAim[2] = { x: dx / d, y: dy / d };
    } else {
      i.attackHeld = true;
      if (d > 1.8) i.move = { x: dx / d, y: dy / d };
    }
    stepWorld(w, i, SIM_DT);
    w.drainFx();
    w.hitstop = 0;
  }
  return { hits, seconds: deathAt >= 0 ? deathAt - first : Infinity, killed: deathAt >= 0 };
}

/** Sustained raw DPS of held Grave Cleave on the training dummy (armour 0) over `seconds`. */
export function measureDps(tier: PowerTierId, hot: boolean, seed: number, seconds = 20): number {
  const w = new World(emptyMap(40, 40), seed);
  const p = createPlayer(w, { x: 20, y: 20 }, tier);
  p.facing = 0;
  createEnemy(w, 'training_dummy', { x: 21.4, y: 20 }, { spawnStyle: 'none' });
  let first = -1;
  w.events.on('attackStarted', (ev) => { if (ev.source === p && first < 0) first = w.time; });
  const steps = Math.round(seconds / SIM_DT);
  const i = emptyIntent();
  i.attackHeld = true;
  i.aim = { x: 1, y: 0 };
  for (let n = 0; n < steps; n++) {
    forceRage(w, p, hot ? 100 : 0);
    stepWorld(w, i, SIM_DT);
    w.drainFx();
    w.hitstop = 0;
  }
  return p.player!.stats.damageDealt / (w.time - Math.max(0, first));
}

// ───────────────────────────── survival and sim cost (TEST_PLAN.md §2.3) ─────────────────────────────

/**
 * GAME_BALANCE.md §6 "time to die without dodging or flasks": an idle Hollow Revenant (no flask
 * charges) with three husks already in their ring slots. Returns seconds from the first claw that
 * lands to death (steady state, as §6 models it), or Infinity if it survives `limit` seconds.
 */
export function measureSurvival(seed: number, limit = 120): number {
  const w = new World(emptyMap(30, 30), seed);
  const p = createPlayer(w, { x: 15, y: 15 }, 'hollow');
  p.player!.potionCharges = 0;
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2;
    createEnemy(w, 'husk', { x: 15 + Math.cos(a) * 1.45, y: 15 + Math.sin(a) * 1.45 }, { spawnStyle: 'none', grace: 0 });
  }
  let first = -1;
  w.events.on('damageTaken', (ev) => { if (ev.target === p && first < 0 && ev.result.total > 0) first = w.time; });
  const idle = emptyIntent();
  for (let n = 0; n < Math.round(limit / SIM_DT) && p.alive; n++) {
    stepWorld(w, idle, SIM_DT);
    w.drainFx();
    w.hitstop = 0;
  }
  return p.alive || first < 0 ? Infinity : w.time - first;
}

/**
 * Simulation cost: 60 mixed enemies (plus their projectiles and summons) around a sturdy idle
 * Revenant in the arena, `steps` fixed steps. Returns the mean wall-clock milliseconds per step on
 * THIS machine (not an iPhone figure) and the peak entity count.
 */
export function measureSimCost(steps = 10000, seed = 1): { meanMs: number; peakEntities: number } {
  const w = new World(createArenaMap(), seed);
  const sp = w.map.playerSpawn;
  const p = createPlayer(w, { x: sp.x, y: sp.y }, 'hollow');
  p.health!.max = 1e9;
  p.health!.hp = 1e9;
  const mix: [string, number][] = [['husk', 30], ['grave_knight', 10], ['ash_cultist', 8], ['gorehound', 6], ['bone_caller', 6]];
  let k = 0;
  for (const [id, n] of mix) {
    for (let i = 0; i < n; i++, k++) {
      const a = k * 2.399963;
      const r = 3 + (k % 7) * 1.3;
      const x = Math.min(24, Math.max(2, sp.x + Math.cos(a) * r)), y = Math.min(24, Math.max(2, sp.y - 6 + Math.sin(a) * r));
      createEnemy(w, id, { x, y }, { spawnStyle: 'none', announce: false });
    }
  }
  const idle = emptyIntent();
  let peak = 0;
  const t0 = performance.now();
  for (let n = 0; n < steps; n++) {
    stepWorld(w, idle, SIM_DT);
    w.drainFx();
    w.hitstop = 0;
    if (w.entities.length > peak) peak = w.entities.length;
  }
  return { meanMs: (performance.now() - t0) / steps, peakEntities: peak };
}

// ───────────────────────────── Courtyard Spoils runs (M2 Inc 1, stream B) ─────────────────────────────

export interface CourtyardRunOptions {
  /** Hero level (default 1); the area defaults to `courtyardArea(heroLevel)`. */
  heroLevel?: number;
  areaLevel?: number;
  /** Ledger run number for the drop keys (default 1). */
  run?: number;
  /** Abort after this much sim time (default 600 s). */
  maxSeconds?: number;
  /** Pin the hero's life (sequencing and pacing probes: the run cannot be lost). */
  immortal?: boolean;
  /** Walk onto ground loot when calm (withRoomNav `loot`). */
  pickLoot?: boolean;
  /** Called once after startCourtyard (install the loot runtime, subscribe to world.events here). */
  onStart?(w: World): void;
  /** Called after every step. */
  onStep?(w: World): void;
}

export interface CourtyardRunResult {
  bot: BotName; seed: number; heroLevel: number; areaLevel: number;
  /** The run-end exit was reached (all six encounters and the reliquary). */
  cleared: boolean;
  defeated: boolean;
  timedOut: boolean;
  encountersCleared: number;
  /** Sim seconds at each encounter clear. */
  clearAt: number[];
  /** Sim second the reliquary opened (null if it never did). */
  chestOpenedAt: number | null;
  /** Sim second the run-end exit was set. */
  endAt: number | null;
  kills: number;
  /** Final `dungeon.checkpointSeq`. */
  checkpointSeq: number;
  damageTaken: number;
  potions: number;
}

/**
 * One Courtyard Spoils run (SPEC §6.11) of `botName` (wrapped in `withRoomNav`) with run seed = world seed =
 * `seed`, through the real entry points: `createHero` → `startCourtyard` → `stepWorld` at 60 Hz. The lab
 * director never runs. Hit-stop is skipped (a real-time pause in the game loop).
 */
export function runCourtyard(botName: BotName, seed: number, opts: CourtyardRunOptions = {}): CourtyardRunResult {
  const heroLevel = opts.heroLevel ?? 1;
  const areaLevel = opts.areaLevel ?? courtyardArea(heroLevel);
  const w = new World(createArenaMap(), seed);
  const sp = w.map.playerSpawn;
  // The starter Rusted Greatsword (the weapon slot is never empty, SPEC §3.2; integration, A request 1).
  const hero = createHero(w, { x: sp.x, y: sp.y }, { heroId: 'bot-hero', level: heroLevel, xp: 0, equipped: { weapon: starterWeapon('bot-hero:w0') }, carry: null });
  startCourtyard(w, { runSeed: seed, run: opts.run ?? 1, heroLevel, areaLevel });
  const bot = withRoomNav(makeBot(botName, seed), { loot: !!opts.pickLoot });
  opts.onStart?.(w);
  const clearAt: number[] = [];
  let chestOpenedAt: number | null = null;
  w.events.on('roomCleared', () => { clearAt.push(w.time); });
  w.events.on('interacted', (ev) => { if (ev.kind === 'chest' && chestOpenedAt === null) chestOpenedAt = w.time; });
  const maxSteps = Math.round((opts.maxSeconds ?? 600) / SIM_DT);
  let endAt: number | null = null;
  for (let n = 0; n < maxSteps; n++) {
    if (opts.immortal && hero.health) hero.health.hp = hero.health.max;
    stepWorld(w, bot.intent(w), SIM_DT);
    w.drainFx();
    w.hitstop = 0;
    opts.onStep?.(w);
    const hud = w.director.dungeon;
    if (hud?.exit && endAt === null) { endAt = w.time; break; }
    if (w.director.phase === 'defeat') break;
  }
  const st = hero.player!;
  return {
    bot: botName, seed, heroLevel, areaLevel,
    cleared: endAt !== null, defeated: w.director.phase === 'defeat', timedOut: endAt === null && w.director.phase !== 'defeat',
    encountersCleared: w.director.dungeon?.roomsCleared ?? 0, clearAt, chestOpenedAt, endAt,
    kills: st.stats.kills, checkpointSeq: w.director.dungeon?.checkpointSeq ?? 0,
    damageTaken: st.stats.damageTaken, potions: st.stats.potionsUsed,
  };
}
