/**
 * The Ashen Vigil runner for `boss.sim` and tests/boss-*.test.ts (SPEC §6.12; M2_PLAN §4.3 B, §4.7). Owner: stream B.
 *
 * ON-CURVE HERO (SPEC §6.12 [est]: "the curve harness's hero at level L = a + 1 with best-of-12 gear"): C's shared hero
 * (tests/balance/curveHero.ts `curveHero(area, seed)`: level a + 1, best-of-12 real-roller gear ranked by Strike and the
 * physical effective life) against the Vigil's area `vigilArea(d)`; `vigilCurveHero(descent, seed)` turns it into the
 * HeroSpec `createHero` takes. `tests/boss-data.test.ts` reads C's `curveSheet` (the median over 7 gear seeds) for the
 * share-of-life table and this concrete hero for the real-pipeline check.
 *
 * The fight (`runVigil`): the arena chamber of a generated floor 3 (GEN_VERSION 2) built the way F's session builds it —
 * `roomMap` → `new World(chamberSeed)` → `createHero` → `startDungeonRoom` with `vigil: true`, the hero arriving through
 * the antechamber's door, `bossPhase` as asked — then a bot (any BotName; dungeon nav is not needed: the arena is one
 * room) at 60 Hz until the Vigil's defeat presentation ends, the hero dies, or `maxSeconds`. Hit-stop is skipped.
 * Recorded: the fight time (FxEvent 'boss' 'enter' → 'defeated'), the phase-2 start, damage the hero took per attack id
 * (`DamageSpec.abilityId`; choir claws are 'husk.claw', lanes 'vigil.ember_lane'), flasks, telegraph counts.
 */
import { vigilArea } from '../../src/content/dungeons/ossuary/descents';
import { dungeonHud, startDungeonRoom } from '../../src/sim/dungeon/director';
import { chamberSeed } from '../../src/sim/dungeon/flow';
import { generateFloor } from '../../src/sim/dungeon/generate';
import { roomOf } from '../../src/sim/dungeon/layout';
import { roomMap } from '../../src/sim/dungeon/stamp';
import type { DungeonLayout, RoomStart } from '../../src/sim/dungeon/types';
import { createHero } from '../../src/sim/hero/create';
import type { HeroSpec } from '../../src/sim/hero/types';
import { SIM_DT, stepWorld } from '../../src/sim/step';
import type { Entity } from '../../src/sim/types';
import { World } from '../../src/sim/world';
import { makeBot } from './bots';
import type { BotName } from './bots';
import { curveHero } from './curveHero';

/** The on-curve hero at the Vigil of Descent `d` (C's `curveHero(vigilArea(d), seed)`) as a HeroSpec. */
export function vigilCurveHero(descent: number, seed = 1): HeroSpec {
  const h = curveHero(vigilArea(descent), seed);
  return { heroId: `vigil-curve-${descent}`, level: h.level, xp: 0, equipped: { ...h.equipped }, carry: null };
}

/** A generated GEN_VERSION 2 floor 3 of Descent `d` (its arena is `layout.boss`). */
export function vigilFloor(descent: number, seed: number): DungeonLayout {
  return generateFloor(5000 + seed, descent, 3);
}

/** The RoomStart F builds for the arena entered from the antechamber (C's roomStartOf + F's `vigil` flag). */
export function arenaStart(l: DungeonLayout, o: { bossPhase?: 1 | 2; visit?: number; cleared?: boolean; vigil?: boolean } = {}): RoomStart {
  const arena = roomOf(l, l.boss as number);
  return {
    layout: l, room: arena, run: 1, fromDoor: arena.doors[0].id, arrival: 'door', presentation: 'chamber', areaLevel: l.areaLevel,
    cleared: !!o.cleared, killedSpawns: [], chestsOpened: [], fontsUsed: [], secretRevealed: false,
    clearedRooms: l.rooms.filter((r) => r.role !== 'secret' && r.role !== 'boss').map((r) => r.id).concat(o.cleared ? [arena.id] : []),
    urnPending: false, visit: o.visit ?? 1, ...(o.bossPhase ? { bossPhase: o.bossPhase } : {}), vigil: o.vigil ?? true,
  };
}

/** An arena world with the hero arriving through its door (F's recipe). */
export function arenaWorld(l: DungeonLayout, hero: HeroSpec, o: Parameters<typeof arenaStart>[1] = {}, attempt = 0): { w: World; hero: Entity; start: RoomStart } {
  const start = arenaStart(l, o);
  const map = roomMap(l, start.room.id);
  const w = new World(map, chamberSeed(l, start.room.id, start.visit, attempt));
  const h = createHero(w, { x: map.playerSpawn.x, y: map.playerSpawn.y }, hero);
  startDungeonRoom(w, start);
  return { w, hero: h, start };
}

export interface VigilRunOptions { bossPhase?: 1 | 2; maxSeconds?: number; immortal?: boolean; hero?: HeroSpec }

export interface VigilRunResult {
  bot: BotName; descent: number; seed: number; heroLevel: number; heroLife: number;
  /** The Vigil broken and the defeat presentation over. */
  won: boolean; died: boolean; timedOut: boolean;
  /** Seconds from 'enter' to the kill (NaN unless won). */
  fightSec: number;
  /** Seconds from 'enter' to the 50 % transition (NaN if not reached). */
  phase1Sec: number;
  /** Damage the hero took per attack id, hits per attack id. */
  damage: Record<string, number>;
  hits: Record<string, number>;
  /** Telegraphs the Vigil and its choir raised, by danger. */
  telegraphs: { normal: number; heavy: number };
  flasks: number;
  /** Life lost over the fight as a fraction of max life (immortal runs keep counting). */
  lifeLost: number;
}

/** One fight of `botName` against the Vigil of Descent `descent` (see the module doc). Deterministic. */
export function runVigil(botName: BotName, descent: number, seed: number, opts: VigilRunOptions = {}): VigilRunResult {
  const l = vigilFloor(descent, seed);
  const spec = opts.hero ?? vigilCurveHero(descent, seed);
  const { w, hero } = arenaWorld(l, spec, { bossPhase: opts.bossPhase });
  const bot = makeBot(botName, seed);
  const res: VigilRunResult = {
    bot: botName, descent, seed, heroLevel: spec.level, heroLife: hero.health?.max ?? 0, won: false, died: false, timedOut: false,
    fightSec: NaN, phase1Sec: NaN, damage: {}, hits: {}, telegraphs: { normal: 0, heavy: 0 }, flasks: 0, lifeLost: 0,
  };
  let enteredAt = NaN, killedAt = NaN;
  const seenTg = new Set<number>();
  w.events.on('damageTaken', (ev) => {
    if (ev.target !== hero || ev.result.total <= 0) return;
    const id = ev.spec.abilityId ?? (ev.spec.tags.includes('dot') ? 'dot' : 'other');
    res.damage[id] = (res.damage[id] ?? 0) + ev.result.total;
    res.hits[id] = (res.hits[id] ?? 0) + 1;
    res.lifeLost += ev.result.total / Math.max(1, hero.health?.max ?? 1);
  });
  w.events.on('potionDrunk', (ev) => { if (ev.entity === hero) res.flasks++; });
  const maxSec = opts.maxSeconds ?? 360;
  for (let n = 0; n < Math.round(maxSec / SIM_DT); n++) {
    if (opts.immortal && hero.health) hero.health.hp = hero.health.max;
    stepWorld(w, bot.intent(w), SIM_DT);
    w.hitstop = 0;
    for (const f of w.drainFx()) {
      if (f.type !== 'boss') continue;
      if (f.event === 'enter') enteredAt = w.time;
      else if (f.event === 'phase') res.phase1Sec = w.time - enteredAt;
      else if (f.event === 'defeated') killedAt = w.time;
    }
    for (const t of w.telegraphs) if (!seenTg.has(t.id)) { seenTg.add(t.id); res.telegraphs[t.danger]++; }
    if (w.director.phase === 'defeat') { res.died = true; break; }
    const hud = dungeonHud(w);
    if (Number.isFinite(killedAt) && hud && !hud.boss) { res.won = true; break; }
  }
  if (!res.won && !res.died) res.timedOut = true;
  if (Number.isFinite(killedAt)) res.fightSec = killedAt - enteredAt;
  return res;
}
