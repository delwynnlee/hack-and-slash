/**
 * Canonical fingerprint of a simulation World for determinism tests (ROADMAP M1 criterion 11).
 *
 * Covers everything gameplay-relevant: time, RNG state, director, every entity's identity, kind,
 * position, velocity, push, facing, life / barrier, poise, resource, statuses, current action and
 * animation, player run statistics and slots, AI state / cooldowns, plus live telegraphs. Numbers
 * are serialised at full precision (shortest round-trip form), so any divergence shows.
 * FNV-1a (32 bit) over the canonical string, returned as hex together with the string length.
 */
import type { Entity } from '../../src/sim/types';
import type { World } from '../../src/sim/world';

function num(v: number): string {
  return Object.is(v, -0) ? '0' : String(v);
}

function entityKey(e: Entity): string {
  const parts: string[] = [
    String(e.id), e.kind, e.team, e.name, num(e.pos.x), num(e.pos.y), num(e.vel.x), num(e.vel.y),
    num(e.push.x), num(e.push.y), num(e.z), num(e.facing), e.alive ? 'A' : 'D', num(e.invulnerableUntil),
    e.vis.anim, num(e.vis.animStart),
  ];
  if (e.health) parts.push(`h${num(e.health.hp)}/${num(e.health.max)}/${num(e.health.barrier)}`);
  if (e.poise) parts.push(`p${num(e.poise.current)}/${num(e.poise.staggeredUntil)}`);
  if (e.resource) parts.push(`r${num(e.resource.current)}`);
  if (e.guard) parts.push(`g${e.guard.active ? 1 : 0}`);
  for (const s of e.statuses) parts.push(`s${s.id}:${s.stacks}:${num(s.remaining)}:${num(s.magnitude)}`);
  if (e.action) parts.push(`a${e.action.spec.id}:${num(e.action.t)}:${num(e.action.duration)}`);
  if (e.player) {
    const st = e.player;
    parts.push(`P${st.comboStep}:${num(st.comboTimer)}:${st.dodgeCharges}:${num(st.dodgeRecharge)}:${st.potionCharges}:${num(st.potionFill)}:${st.targetId}`);
    for (const s of st.slots) if (s) parts.push(`c${s.abilityId}:${num(s.cooldown)}`);
    const k = st.stats;
    parts.push(`S${k.kills}:${num(k.damageDealt)}:${num(k.damageTaken)}:${num(k.highestHit)}:${k.potionsUsed}:${k.dodges}`);
  }
  if (e.ai) {
    parts.push(`I${e.ai.state}:${num(e.ai.stateT)}`);
    for (const k of Object.keys(e.ai.cooldowns).sort()) parts.push(`${k}=${num(e.ai.cooldowns[k])}`);
  }
  return parts.join(',');
}

/** Canonical string of the world state (exposed for debugging diffs). */
export function worldStateString(w: World): string {
  const d = w.director;
  const head = [
    num(w.time), String(w.rng.state), d.phase, String(d.wave), num(d.countdown), String(d.enemiesAlive),
    String(d.enemiesRemainingInWave), num(d.elapsed), String(w.entities.length),
  ].join('|');
  const tgs = w.telegraphs.map((t) => `${t.ownerId}:${t.shape}:${num(t.pos.x)}:${num(t.pos.y)}:${num(t.dir)}:${num(t.start)}:${num(t.duration)}`);
  return [head, ...w.entities.map(entityKey), ...tgs].join('\n');
}

/** FNV-1a 32-bit hash of the canonical world state. */
export function worldHash(w: World): string {
  const s = worldStateString(w);
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `${h.toString(16).padStart(8, '0')}:${s.length}`;
}
