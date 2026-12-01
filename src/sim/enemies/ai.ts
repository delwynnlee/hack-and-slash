/**
 * Enemy AI step (simulation step 2): for every living AI entity, run its behaviour state machine.
 *
 * Shared rules enforced here, before any behaviour code runs:
 *  - staggered or stunned enemies make no decisions and do not move (guards still update);
 *  - while an action runs (rise, wind-up, strike, recovery, stagger) the action's own callbacks
 *    drive the entity — behaviours never start a second move or steer mid-attack;
 *  - fresh spawns wait out a short grace (and husks their rise) before the first decision;
 *  - idle/run animations follow velocity once the behaviour has chosen it.
 * Training dummies are ticked here too; the highest dummy DPS is published to world.director.
 */
import { ENEMIES } from '../../content/enemies';
import type { EnemyBehaviour, Entity, EnemyDef, WorldLike } from '../types';
import { tickBossVigil, initBossVigil } from './behaviours/bossVigil';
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
  // Inc 3 W0: The Ashen Vigil (SPEC §6.12); a stub that holds its ground until B's behaviour lands.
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
    ai.targetId = target ? target.id : null;
    if (def.behaviour === 'guardian') updateGuard(w, e);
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
      if (target) facePoint(e, target.pos, def.tuning.turnRate ?? DEFAULT_TURN_RATE, dt);
      locomotionAnim(w, e);
      continue;
    }
    impl.tick(w, e, def, target, dt);
    locomotionAnim(w, e);
  }
  w.director.dummyDps = dps;
}
