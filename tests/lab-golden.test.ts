/**
 * Lab golden hashes (SPEC §12.2, M2 quality gate "the Laboratory stays unchanged").
 *
 * The M1 combat laboratory, driven by the frozen scripted bot below, must reach exactly these world hashes
 * (tests/helpers/simHash.ts `worldHash`: time, RNG state, director, every entity, telegraphs) at 10 / 30 / 60 s
 * of simulation for seeds 1, 2, 3 × Hollow / Risen / Ascendant.
 *
 * Captured by the M2 W0 lead AFTER the SPEC-mandated lab changes (wave 10 "The Last Watch" / "Watch Captain"
 * and the GAME_BALANCE §7 enemy XP data, which the lab never reads). Any change must be justified in its PR and
 * re-captured by the lead only (a failing run with HC_GOLDEN_PRINT=1 prints the current values). The bot lives in
 * this file on purpose: changing another bot (autoplay.ts, tests/balance/bots.ts) must not move these hashes.
 */
import { describe, expect, it } from 'vitest';
import { createArenaMap, startLab } from '../src/sim/arena';
import { potionUsable, slotUsable } from '../src/sim/player';
import { SIM_DT, stepWorld } from '../src/sim/step';
import { emptyIntent, type Entity, type InputIntent, type PowerTierId } from '../src/sim/types';
import { World } from '../src/sim/world';
import { env } from './helpers/node';
import { worldHash } from './helpers/simHash';

const SEEDS = [1, 2, 3] as const;
const TIERS: readonly PowerTierId[] = ['hollow', 'risen', 'ascendant'];
const CHECKPOINTS_SEC = [10, 30, 60] as const;

/**
 * Golden values `${tier}:${seed}` → [hash@10 s, hash@30 s, hash@60 s]. Re-captured only by the lead.
 * GOLDEN_START
 */
const GOLDEN: Readonly<Record<string, readonly [string, string, string]>> = {
  'hollow:1': ['77fbfda2:1283', 'd9c4db54:896', '30fbfaba:1639'],
  'hollow:2': ['a1291055:1288', 'b62d761c:1287', 'ef89a121:1283'],
  'hollow:3': ['cd245463:1287', 'ca9a8b55:1093', '74e206c8:1512'],
  'risen:1': ['d12b2b8d:1096', 'ff8ce68d:1699', 'c87e5691:979'],
  'risen:2': ['6c043ccf:1104', '938889a7:1855', 'c2f0b62b:1419'],
  'risen:3': ['b83e77ba:1104', '30e97f5a:1575', '0d1064de:894'],
  'ascendant:1': ['4373ab1e:1650', 'dfad71bd:1940', 'b4f8c1ce:3443'],
  'ascendant:2': ['89ace7f6:1619', 'acdc4029:1956', '8e65b874:2857'],
  'ascendant:3': ['fca6ff3e:1595', 'a174ca57:1974', 'f46cd0b0:2672'],
  // Extra W0 case: wave 10 ("The Last Watch" with its elite "Watch Captain", whose name is part of the hash).
  'ascendant:1:wave10': ['3cecf409:3632', 'fdc48ed9:431', 'bf862125:431'],
};
/* GOLDEN_END */

/**
 * Frozen scripted bot: walk to the nearest living foe, hold Grave Cleave in reach, press each ability on a
 * fixed cadence while a foe is near, Grave Step every 2.5 s when a foe is close, a flask below 40 % life.
 * A pure function of the world state and the step index (no RNG, no wall clock).
 */
function scriptedIntent(w: World, step: number, out: InputIntent): InputIntent {
  const p = w.player();
  out.move.x = 0; out.move.y = 0;
  out.attackHeld = false; out.attackPressed = false;
  out.abilityPressed[0] = out.abilityPressed[1] = out.abilityPressed[2] = false;
  out.abilityHeld[0] = out.abilityHeld[1] = out.abilityHeld[2] = false;
  out.abilityAim[0] = out.abilityAim[1] = out.abilityAim[2] = null;
  out.dodgePressed = false; out.potionPressed = false; out.selectAt = null;
  out.pickupId = null; out.pickupNearest = false; out.aim = null;
  if (!p || !p.alive) return out;
  let best: Entity | null = null;
  let bestD = Infinity;
  for (const e of w.entities) {
    if (e.kind !== 'enemy' || !e.alive || e.remove) continue;
    const d = Math.hypot(e.pos.x - p.pos.x, e.pos.y - p.pos.y);
    if (d < bestD) { bestD = d; best = e; }
  }
  if (best) {
    const dx = best.pos.x - p.pos.x, dy = best.pos.y - p.pos.y;
    const len = Math.hypot(dx, dy) || 1;
    if (bestD > 1.6) { out.move.x = dx / len; out.move.y = dy / len; }
    if (bestD < 2.4) { out.attackHeld = true; if (step % 20 === 0) out.attackPressed = true; }
    if (bestD < 6) {
      for (let s = 0; s < 3; s++) if (step % 90 === s * 30 && slotUsable(p, s)) out.abilityPressed[s] = true;
    }
    if (bestD < 2.2 && step % 150 === 75) out.dodgePressed = true;
  }
  const h = p.health;
  if (h && h.hp < h.max * 0.4 && step % 60 === 0 && potionUsable(p)) out.potionPressed = true;
  return out;
}

function runLab(tier: PowerTierId, seed: number, startWave?: number): [string, string, string] {
  const w = new World(createArenaMap(), seed);
  startLab(w, startWave === undefined ? { tier, seed } : { tier, seed, startWave });
  const intent = emptyIntent();
  const out: string[] = [];
  const last = CHECKPOINTS_SEC[CHECKPOINTS_SEC.length - 1] * 60;
  for (let step = 1; step <= last; step++) {
    stepWorld(w, scriptedIntent(w, step, intent), SIM_DT);
    if (CHECKPOINTS_SEC.includes((step / 60) as (typeof CHECKPOINTS_SEC)[number])) out.push(worldHash(w));
  }
  return out as [string, string, string];
}

describe('lab golden hashes (the M1 Laboratory is unchanged)', () => {
  for (const tier of TIERS) {
    for (const seed of SEEDS) {
      const key = `${tier}:${seed}`;
      it(`${key} at 10 / 30 / 60 s`, () => {
        const got = runLab(tier, seed);
        if (env.HC_GOLDEN_PRINT) console.log(`GOLDEN ${JSON.stringify(key)}: ${JSON.stringify(got)},`);
        expect(GOLDEN[key], `no golden value for ${key} (capture with HC_GOLDEN_PRINT=1)`).toBeDefined();
        expect(got).toEqual(GOLDEN[key]);
      });
    }
  }

  it('ascendant:1:wave10 (The Last Watch, Watch Captain) at 10 / 30 / 60 s', () => {
    const got = runLab('ascendant', 1, 10);
    if (env.HC_GOLDEN_PRINT) console.log(`GOLDEN "ascendant:1:wave10": ${JSON.stringify(got)},`);
    expect(got).toEqual(GOLDEN['ascendant:1:wave10']);
  });

  it('is deterministic: the same seed and tier give the same hashes twice', () => {
    expect(runLab('hollow', 1)).toEqual(runLab('hollow', 1));
  });
});
