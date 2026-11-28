/**
 * Loot never shifts combat (SPEC §2.7 "Loot never shifts the combat sequence"; M2_PLAN §2.8 A
 * `loot-combat-isolation`). The same Courtyard Spoils run is stepped twice from the same seed with the same bot:
 * once with the loot runtime installed (drops, scatter, landing, walk-over, gather, magnet, the step-6a sweep)
 * and once without it (stream B still registers sources; `dropFrom` is a no-op). Every step, `world.rng`, every
 * entity's position / life / alive flag and every non-loot FX must be identical. The hero is level 20, so XP
 * (granted by the loot runtime, and a level-up refills life by design, SPEC §5.3) is inert here; the bot never
 * walks to loot. A loot draw from `world.rng`, a loot entity, or a loot event that a combat listener reacted to
 * would all show up as a divergence.
 */
import { describe, expect, it } from 'vitest';
import { createArenaMap } from '../src/sim/arena';
import { startCourtyard } from '../src/sim/dungeon/director';
import { createHero } from '../src/sim/hero/create';
import { starterWeapon } from '../src/sim/items/roll';
import { createLedger } from '../src/sim/loot/ledger';
import { installLoot, lootStats, lootView } from '../src/sim/loot/runtime';
import { SIM_DT, stepWorld } from '../src/sim/step';
import type { Entity, FxEvent } from '../src/sim/types';
import { World } from '../src/sim/world';
import { makeBot, withRoomNav } from './balance/bots';
import { FakeLootSink } from './helpers/fakeLootSink';

interface Run { w: World; hero: Entity; step(): FxEvent[] }

function makeRun(seed: number, loot: boolean): Run {
  const w = new World(createArenaMap(), seed);
  const sp = w.map.playerSpawn;
  const hero = createHero(w, { x: sp.x, y: sp.y }, { heroId: 'iso', level: 20, xp: 0, equipped: { weapon: starterWeapon('isostarter0001') }, carry: null });
  startCourtyard(w, { runSeed: seed, run: 1, heroLevel: 20, areaLevel: 4 });
  if (loot) {
    installLoot(w, {
      ledger: createLedger(seed), sink: new FakeLootSink(40), filter: { commonBelow: 0, magicBelow: 0 }, gather: true, autoPickup: true,
      ctx: { areaId: 'courtyard', areaLevel: 4, descent: 0, floor: 1, classId: 'revenant', playSecAtWorldStart: 0, knownVerses: [], firstRuns: true, debugForce: 'rare' },
    });
  }
  const bot = withRoomNav(makeBot('skilled', seed));
  return {
    w, hero,
    step(): FxEvent[] {
      if (hero.health) hero.health.hp = hero.health.max;
      stepWorld(w, bot.intent(w), SIM_DT);
      w.hitstop = 0;
      return w.drainFx().filter((f) => f.type !== 'loot' && f.type !== 'currency');
    },
  };
}

/** Everything combat can observe, rounded only to kill -0 / float print noise (bitwise equality expected). */
function snapshot(w: World): string {
  const parts: string[] = [String(w.rng.state), String(w.entities.length), w.director.phase ?? '', String(w.director.dungeon?.roomsCleared ?? -1)];
  for (const e of w.entities) {
    parts.push(`${e.id}:${e.kind}:${e.alive ? 1 : 0}:${e.pos.x}:${e.pos.y}:${e.health?.hp ?? ''}:${e.poise?.current ?? ''}:${e.resource?.current ?? ''}`);
  }
  return parts.join('|');
}

describe('loot-combat isolation', () => {
  it.each([5, 23])('seed %i: the run with the loot runtime is step-for-step identical to the run without', (seed) => {
    const a = makeRun(seed, true);
    const b = makeRun(seed, false);
    const MAX = 240 * 60;
    let n = 0;
    for (; n < MAX && !a.w.director.dungeon?.exit; n++) {
      const fa = a.step();
      const fb = b.step();
      const sa = snapshot(a.w), sb = snapshot(b.w);
      if (sa !== sb) expect(sa, `diverged at step ${n}`).toBe(sb);
      if (fa.length !== fb.length) expect(fa, `FX diverged at step ${n}`).toEqual(fb);
    }
    expect(a.w.director.dungeon?.exit?.kind).toBe('runEnd'); // the whole run: six encounters, urn and reliquary
    expect(b.w.director.dungeon?.exit ?? null).toEqual(a.w.director.dungeon?.exit ?? null);
    // The loot runtime really was busy in run A.
    const st = lootStats(a.w)!;
    expect(st.roll.rolls).toBeGreaterThan(3);
    expect(st.roll.byRarity.rare).toBeGreaterThanOrEqual(1);
    expect(st.pickups.walk + st.pickups.gather + st.pickups.tap).toBeGreaterThan(0);
    expect(lootView(b.w)).toBeNull();
    expect(n).toBeGreaterThan(60 * 30);
  });
});
