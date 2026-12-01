/**
 * Enemy AI step (simulation step 2): for every living AI entity, run its behaviour state machine.
 *
 * Shared rules enforced here, before any behaviour code runs:
 *  - staggered or stunned enemies make no decisions and do not move (guards still update);
 *  - while an action runs (rise, wind-up, strike, recovery, stagger) the action's own callbacks
 *    drive the entity — behaviours never start a second move or steer mid-attack;
 *  - fresh spawns wait out a short grace (and husks their rise) before the first decision;
 *  - idle/run animations follow velocity once the behaviour has chosen it;
 *  - Inc 3 (R11): an UNSEEN hero (sim/stealth.ts `isUnseen(w, hero, enemy)`, King's Betrayal) is no target — the enemy's
 *    wind-up against it is cancelled; the Vigil (rank 'boss') never loses sight (the rule lives in stealth.ts).
 * Training dummies are ticked here too; the highest dummy DPS is published to world.director.
 */
import { ENEMIES } from '../../content/enemies';
import { interruptAction } from '../actions';
import { isUnseen } from '../stealth';
import type { EnemyBehaviour, Entity, EnemyDef, WorldLike } from '../types';
import { attackPhase, isAttacking } from './attack';
import { tickBossVigil, initBossVigil, watchBossVigil } from './behaviours/bossVigil';
import { tickCaster, initCaster } from './behaviours/caster';
import { tickCharger, initCharger } from './behaviours/charger';
import { tickDummy } from './behaviours/dummy';
import { tickGuardian, updateGuard } from './behaviours/guardian';
import { tickSummoner, initSummoner } from './behaviours/summoner';
import { tickSwarmer, initSwarmer } from './behaviours/swarmer';
import { GRACE_KEY } from './factory';
import { ensureEnemyHooks } from './hooks';
import { engageableTarget, facePoint, isDisabled, locomotionAnim, stop } from './kit';

type Tick = (w: WorldLike, e: Entity, def: EnemyDef, target: Entity | null, dt: number) => void;
type Init = (w: WorldLike, e: Entity, def: EnemyDef) => void;
interface BehaviourImpl { tick: Tick; init?: Init }

const BEHAVIOURS: Readonly<Record<Exclude<EnemyBehaviour, 'dummy'>, BehaviourImpl>> = {
  swarmer: { tick: tickSwarmer, init: initSwarmer },
  guardian: { tick: tickGuardian },
  caster: { tick: tickCaster, init: initCaster },
  charger: { tick: tickCharger, init: initCharger },
  summoner: { tick: tickSummoner, init: initSummoner },
  // Inc 3: The Ashen Vigil (SPEC §6.12; B's behaviours/bossVigil.ts, its phase script in sim/dungeon/vigil.ts).
  boss_vigil: { tick: tickBossVigil, init: initBossVigil },
};

/** ai.mem flag: behaviour init has run. */
const INIT_KEY = 'init';
/** Turn rate used while waiting out the spawn grace when a definition has none. */
const DEFAULT_TURN_RATE = 5;

/** Enemy decisions → velocity / actions / telegraphs. */
export function updateAI(w: WorldLike, dt: number): void {
  ensureEnemyHooks(w);
  const target = engageableTarget(w);
  let dps = 0;
  const ents = w.entities;
  const n = ents.length; // enemies raised during this pass act from the next step
  for (let i = 0; i < n; i++) {
    const e = ents[i];
    const ai = e.ai;
    if (!ai || !e.alive || e.remove) continue;
    const def = ENEMIES[ai.defId];
    if (!def) continue;
    ai.stateT += dt;

    if (def.behaviour === 'dummy') {
      dps = Math.max(dps, tickDummy(w, e, def, dt));
      continue;
    }
    // Inc 3 (R11, SPEC §3.8 / §6.12): an unseen hero (King's Betrayal) is no target for this enemy, and a wind-up already
    // aimed at it is cancelled (its telegraph removed, its token returned). `isUnseen` answers false for a 'boss' viewer,
    // so the Vigil keeps its target. Nothing in the lab makes the hero unseen: lab worlds take neither branch.
    const unseen = !!target && isUnseen(w, target, e);
    const seen = unseen ? null : target;
    ai.targetId = seen ? seen.id : null;
    if (unseen && e.action && isAttacking(e) && attackPhase(e.action) === 0 && e.action.targetId === target!.id) interruptAction(w, e);
    if (def.behaviour === 'guardian') updateGuard(w, e);
    if (def.behaviour === 'boss_vigil') watchBossVigil(w, e, seen);
    if (isDisabled(w, e) || e.action) {
      stop(e);
      continue;
    }

    const impl = BEHAVIOURS[def.behaviour];
    if (ai.mem[INIT_KEY] !== 1) {
      ai.mem[INIT_KEY] = 1;
      impl.init?.(w, e, def);
    }
    if (w.time < (ai.mem[GRACE_KEY] ?? 0)) {
      stop(e);
      if (seen) facePoint(e, seen.pos, def.tuning.turnRate ?? DEFAULT_TURN_RATE, dt);
      locomotionAnim(w, e);
      continue;
    }
    impl.tick(w, e, def, seen, dt);
    locomotionAnim(w, e);
  }
  w.director.dummyDps = dps;
}
