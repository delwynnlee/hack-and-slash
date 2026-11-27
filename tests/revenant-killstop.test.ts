/**
 * Kill hit-stop (creative-director decision D7, M1 polish round 2): a Grave Cleave SWEEP (steps 1–2)
 * that lands a killing blow requests 18 ms of hit-stop, at most once per 0.25 s; non-lethal light
 * sweeps keep 0 ms, and the slam keeps its own 70 ms.
 */
import { describe, expect, it } from 'vitest';
import { updateActions } from '../src/sim/actions';
import { GRAVE_CLEAVE } from '../src/sim/abilities/revenant';
import { updateVitals } from '../src/sim/combat';
import { GRACE_KEY, createEnemy } from '../src/sim/enemies/factory';
import { updatePhysics } from '../src/sim/physics';
import { createPlayer, updatePlayer } from '../src/sim/player';
import { emptyIntent } from '../src/sim/types';
import type { Entity, InputIntent } from '../src/sim/types';
import type { World } from '../src/sim/world';
import { DT, makeWorld } from './helpers/combatHarness';

function step(w: World, intent: InputIntent): void {
  for (const e of w.entities) { e.prevPos.x = e.pos.x; e.prevPos.y = e.pos.y; }
  updatePlayer(w, intent, DT);
  updateActions(w, DT);
  updatePhysics(w, DT);
  updateVitals(w, DT);
  w.time += DT;
  w.cleanup();
  w.rebuildSpatial();
}

const swing = (): InputIntent => ({ ...emptyIntent(), attackPressed: true, attackHeld: true, aim: { x: 1, y: 0 } });

/** Revenant at (10,10) facing +x, crits off; `hp` dormant husks stacked in its cone. */
function setup(hps: number[]): { w: World; p: Entity; husks: Entity[] } {
  const w = makeWorld(30, 30, 9);
  const p = createPlayer(w, { x: 10, y: 10 }, 'hollow');
  p.facing = 0;
  p.stats!.setBase('critChance', 0);
  const husks = hps.map((hp, k) => {
    const h = createEnemy(w, 'husk', { x: 11.3, y: 9.4 + k * 0.6 }, { facing: Math.PI });
    h.ai!.mem[GRACE_KEY] = Infinity;
    h.health!.hp = hp;
    return h;
  });
  return { w, p, husks };
}

/** Swing until the first hit of the swing lands; returns the hit-stop requested on that step (s). */
function firstHitStop(w: World, p: Entity, limit = 0.6): number {
  let stop = -1;
  w.events.on('hitLanded', (ev) => { if (ev.source === p && stop < 0) stop = -2; });
  for (let i = 0; i < Math.round(limit / DT); i++) {
    w.hitstop = 0;
    step(w, swing());
    if (stop === -2) return w.hitstop;
  }
  return stop;
}

describe('kill hit-stop', () => {
  it('a sweep killing blow requests 18 ms (light sweeps are otherwise 0 ms)', () => {
    expect(GRAVE_CLEAVE.killHitstopMs).toBe(18);
    expect(GRAVE_CLEAVE.killHitstopInterval).toBe(0.25);
    const kill = setup([1]);
    expect(firstHitStop(kill.w, kill.p)).toBeCloseTo(0.018, 9);
    expect(kill.husks[0].alive).toBe(false);
    const nonLethal = setup([500]);
    expect(firstHitStop(nonLethal.w, nonLethal.p)).toBe(0);
  });

  it('a sweep killing several foes still requests one 18 ms stop', () => {
    const { w, p, husks } = setup([1, 1, 1]);
    let requests = 0;
    const req = w.requestHitstop.bind(w);
    w.requestHitstop = (ms) => { if (ms > 0) requests++; req(ms); };
    expect(firstHitStop(w, p)).toBeCloseTo(0.018, 9);
    expect(husks.every((h) => !h.alive)).toBe(true);
    expect(requests).toBe(1);
  });

  it('is rate-limited to one per 0.25 s', () => {
    const { w, p } = setup([1]);
    // Very fast swings so two sweeps connect < 0.25 s apart.
    p.stats!.setBase('attackSpeed', 2.5);
    const kills: { t: number; stop: number }[] = [];
    let respawned = 0;
    w.events.on('killed', (ev) => { if (ev.killer === p) kills.push({ t: w.time, stop: -1 }); });
    for (let i = 0; i < Math.round(1.2 / DT) && kills.length < 3; i++) {
      w.hitstop = 0;
      const before = kills.length;
      step(w, swing());
      if (kills.length > before) {
        kills[kills.length - 1].stop = w.hitstop;
        if (respawned < 2) {
          // A fresh 1-life husk in front for the next sweep.
          const h = createEnemy(w, 'husk', { x: 11.3, y: 10 }, { facing: Math.PI });
          h.ai!.mem[GRACE_KEY] = Infinity;
          h.health!.hp = 1;
          respawned++;
        }
      }
    }
    expect(kills.length).toBeGreaterThanOrEqual(2);
    expect(kills[0].stop).toBeCloseTo(0.018, 9);
    expect(kills[1].t - kills[0].t).toBeLessThan(0.25);
    expect(kills[1].stop).toBe(0);
  });

  it('the slam keeps its own 70 ms (no kill bonus on step 3)', () => {
    const { w, p } = setup([1]);
    p.player!.comboStep = 2;
    expect(firstHitStop(w, p, 0.8)).toBeCloseTo(GRAVE_CLEAVE.steps[2].hitstopMs / 1000, 9);
  });
});
