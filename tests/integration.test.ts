/**
 * Whole-simulation integration: the real player, AI, combat and wave director stepped through
 * stepWorld exactly as the app shell does (createLabWorld + fixed steps), no fakes.
 *
 *  - Husks that surround an idle Revenant actually attack (regression: they used to settle just
 *    outside their claw reach and wait forever). Every other enemy type engages an idle Revenant.
 *  - A scripted Revenant (walk at the nearest foe, hold attack) clears the first waves at every
 *    power tier; higher tiers kill faster; nothing goes non-finite.
 *  - Results bookkeeping (runRecord / runSummary) reflects the run.
 */
import { describe, expect, it } from 'vitest';
import { createLabWorld, isRunOver, runRecord, runSummary } from '../src/app/run';
import { createArenaMap } from '../src/sim/arena';
import { createEnemy } from '../src/sim/enemies/factory';
import { createPlayer } from '../src/sim/player';
import { SIM_DT, stepWorld } from '../src/sim/step';
import { emptyIntent, type Entity, type InputIntent, type PowerTierId } from '../src/sim/types';
import { World } from '../src/sim/world';

function nearestEnemy(w: World, p: Entity): Entity | null {
  let best: Entity | null = null, bd = Infinity;
  for (const e of w.entities) {
    if (e.kind !== 'enemy' || !e.alive || e.remove) continue;
    const d = Math.hypot(e.pos.x - p.pos.x, e.pos.y - p.pos.y);
    if (d < bd) { bd = d; best = e; }
  }
  return best;
}

/** Walk at the nearest enemy, hold attack in reach. */
function botIntent(w: World): InputIntent {
  const intent = emptyIntent();
  const p = w.player();
  if (!p || !p.alive) return intent;
  const e = nearestEnemy(w, p);
  if (!e) return intent;
  const dx = e.pos.x - p.pos.x, dy = e.pos.y - p.pos.y;
  const d = Math.hypot(dx, dy);
  if (d > 1.6) intent.move = { x: dx / d, y: dy / d };
  intent.attackHeld = d < 3;
  return intent;
}

function allFinite(w: World): boolean {
  for (const e of w.entities) {
    if (!Number.isFinite(e.pos.x) || !Number.isFinite(e.pos.y)) return false;
    if (e.health && Number.isNaN(e.health.hp)) return false;
  }
  return true;
}

/** Step until `done` or `seconds` of game time pass; returns the game time used. */
function run(w: World, seconds: number, intent: (w: World) => InputIntent, done: (w: World) => boolean = () => false): number {
  const steps = Math.round(seconds / SIM_DT);
  for (let i = 0; i < steps; i++) {
    stepWorld(w, intent(w), SIM_DT);
    w.drainFx();
    w.hitstop = 0;
    if (done(w)) break;
  }
  return w.time;
}

describe('integration: full stepWorld pipeline', () => {
  it('husks surrounding an idle Revenant attack it', () => {
    const w = createLabWorld('hollow', 7);
    run(w, 20, () => emptyIntent());
    const p = w.player()!;
    expect(p.player!.stats.damageTaken).toBeGreaterThan(0);
    expect(p.health!.hp).toBeLessThan(p.health!.max);
  });

  for (const id of ['grave_knight', 'ash_cultist', 'gorehound', 'bone_caller'] as const) {
    it(`a lone ${id} engages and damages an idle Revenant (directly or through its summons)`, () => {
      const w = new World(createArenaMap(), 5);
      const p = createPlayer(w, { ...w.map.playerSpawn }, 'risen');
      createEnemy(w, id, { x: p.pos.x, y: p.pos.y - 6 }, { spawnStyle: 'none' });
      run(w, 25, () => emptyIntent(), () => p.player!.stats.damageTaken > 0);
      expect(p.player!.stats.damageTaken).toBeGreaterThan(0);
    });
  }

  it('an idle Hollow Revenant eventually falls: defeat, with a consistent summary', () => {
    const w = createLabWorld('hollow', 11);
    run(w, 240, () => emptyIntent(), (x) => isRunOver(x.director));
    expect(w.director.phase).toBe('defeat');
    const rec = runRecord(w, 'hollow');
    expect(rec.victory).toBe(false);
    expect(rec.wave).toBeGreaterThanOrEqual(1);
    const sum = runSummary(w, 'hollow', false);
    expect(sum.outcome).toBe('defeat');
    expect(sum.damageTaken).toBeGreaterThanOrEqual(w.player()!.health!.max);
  });

  const waveTwoTime: Partial<Record<PowerTierId, number>> = {};
  for (const tier of ['hollow', 'risen', 'ascendant'] as const) {
    it(`a scripted ${tier} Revenant clears wave 1 and keeps every position finite`, () => {
      const w = createLabWorld(tier, 3);
      const t = run(w, 90, botIntent, (x) => x.director.wave >= 2);
      expect(w.director.wave).toBeGreaterThanOrEqual(2);
      expect(w.player()!.player!.stats.kills).toBeGreaterThanOrEqual(3);
      expect(allFinite(w)).toBe(true);
      waveTwoTime[tier] = t;
    });
  }

  it('higher power tiers clear wave 1 faster', () => {
    const { hollow, risen, ascendant } = waveTwoTime;
    expect(hollow && risen && ascendant).toBeTruthy();
    expect(ascendant!).toBeLessThan(hollow!);
    expect(risen!).toBeLessThanOrEqual(hollow!);
  });
});
