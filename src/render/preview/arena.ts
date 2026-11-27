/**
 * Scripted arena preview: the hand-built courtyard with the Revenant fighting every enemy type in an
 * 8-second loop that triggers each FX event (swings, hits, crits, blocks, slam / leap / fissure / fire
 * impacts, deaths with overkill bursts, rise spawns, dodge and charge trails, heal, statuses, text) and
 * every telegraph shape. Use ?tier=0|1|2 for gear, ?t=<s> to freeze a moment for screenshots,
 * ?still=1 to disable the choreography and ?px=&py= to place the player (e.g. behind a wall).
 */
import type { Entity, EquipmentVisuals, PlayerState } from '../../sim/types';
import type { World } from '../../sim/world';
import { arenaMap } from './arenaMap';
import { anim, face, hit, kill, status, telegraph, Timeline } from './choreo';
import type { Scene } from './scenes';
import { PreviewSim } from './sim';

const TIERS: EquipmentVisuals[] = [
  { weapon: 'rusted_greatsword', chest: 'rags' },
  { weapon: 'risen_greatsword', helm: 'risen_helm', chest: 'risen_plate' },
  { weapon: 'ascendant_greatsword', helm: 'ascendant_crown', chest: 'ascendant_plate', aura: 'ascendant' },
];

function playerState(): PlayerState {
  return {
    classId: 'revenant', level: 1, powerTier: 'hollow', primaryId: 'grave_cleave', slots: [null, null, null], comboStep: 0, comboTimer: 0,
    dodgeCharges: 2, dodgeMax: 2, dodgeRecharge: 0, potionCharges: 3, potionMax: 3, potionFill: 0, targetId: null, explicitTargetUntil: 0,
    buffered: null, stats: { kills: 0, damageDealt: 0, damageTaken: 0, highestHit: 0, potionsUsed: 0, dodges: 0 },
  };
}

interface Home { e: Entity; x: number; y: number; facing: number }

export function buildArena(q: URLSearchParams): Scene {
  const sim = new PreviewSim(arenaMap());
  const tier = Number(q.get('tier') ?? 0);
  const still = q.get('still') === '1';
  const hp = (max: number): Entity['health'] => ({ hp: max, max, barrier: 0, lastDamagedAt: -100 });
  const px = Number(q.get('px') ?? 13), py = Number(q.get('py') ?? 15.6);
  const P = sim.spawn('player', 'player', px, py, { rig: 'revenant', equipment: TIERS[tier] ?? TIERS[0] }, { facing: -Math.PI * 0.75, name: 'Revenant', health: hp(120), player: playerState() });
  const H1 = sim.spawn('enemy', 'enemy', 11.9, 13.9, { rig: 'husk' }, { facing: Math.PI * 0.3, health: hp(34), name: 'Husk' });
  const H2 = sim.spawn('enemy', 'enemy', 13.4, 13.6, { rig: 'husk', elite: true, tint: 0xffa08a }, { facing: Math.PI * 0.5, health: hp(85), name: 'Frenzied Husk' });
  const K = sim.spawn('enemy', 'enemy', 9.6, 12.6, { rig: 'grave_knight' }, { facing: 0.3, health: hp(120), name: 'Grave Knight' });
  const C = sim.spawn('enemy', 'enemy', 17.6, 13.4, { rig: 'ash_cultist' }, { facing: Math.PI, health: hp(55), name: 'Ash Cultist' });
  const B = sim.spawn('enemy', 'enemy', 15.6, 8.4, { rig: 'bone_caller' }, { facing: Math.PI * 0.55, health: hp(70), name: 'Bone Caller' });
  const G = sim.spawn('enemy', 'enemy', 18.4, 18.6, { rig: 'gorehound' }, { facing: -Math.PI * 0.8, health: hp(80), name: 'Gorehound' });
  sim.spawn('dummy', 'neutral', 20.2, 10.4, { rig: 'dummy' }, { facing: Math.PI * 0.75, name: 'Training Dummy' });
  (P.player as PlayerState).targetId = H2.id;
  const homes: Home[] = [P, H1, H2, K, C, B, G].map((e) => ({ e, x: e.pos.x, y: e.pos.y, facing: e.facing }));
  const summoned: Entity[] = [];
  let bolt: Entity | null = null;

  const reset = (w: World): void => {
    for (const h of homes) {
      const e = h.e;
      e.pos.x = h.x; e.pos.y = h.y; e.prevPos.x = h.x; e.prevPos.y = h.y; e.facing = h.facing; e.z = 0;
      e.alive = true; e.removeAt = Infinity; e.solid = true; e.statuses = [];
      if (e.health) { e.health.hp = e.health.max; e.health.lastDamagedAt = -100; }
      anim(w, e, 'idle', 1);
      if (!w.entities.includes(e)) w.spawn(e);
    }
    for (const s of summoned) s.remove = true;
    summoned.length = 0;
    if (bolt) bolt.remove = true;
    bolt = null;
    (P.player as PlayerState).targetId = H2.id;
  };

  const tl = new Timeline(8, reset);
  const swing = (w: World, style: 'sweep' | 'overhead' | 'spin' | 'thrust', half: number, r: number): void => {
    w.emitFx({ type: 'swing', ownerId: P.id, pos: { ...P.pos }, facing: P.facing, halfAngle: half, radius: r, style });
  };
  // Grave Cleave combo on the husks.
  tl.at(0.02, (w) => { face(P, H1.pos.x, H1.pos.y); anim(w, P, 'attack1', 0.48); });
  tl.at(0.17, (w) => swing(w, 'sweep', 75 * Math.PI / 180, 2.3));
  tl.at(0.22, (w) => { hit(w, P, H1, 12); hit(w, P, H2, 11); });
  tl.at(0.52, (w) => { face(P, H2.pos.x, H2.pos.y); anim(w, P, 'attack2', 0.46); });
  tl.at(0.66, (w) => swing(w, 'sweep', 75 * Math.PI / 180, 2.3));
  tl.at(0.71, (w) => { hit(w, P, H2, 31, { crit: true }); hit(w, P, H1, 13); status(w, H2, 'bleed', 3); });
  tl.at(1.0, (w) => { face(P, (H1.pos.x + H2.pos.x) / 2, (H1.pos.y + H2.pos.y) / 2); anim(w, P, 'attack3', 0.72); });
  tl.at(1.3, (w) => swing(w, 'overhead', 0.4, 2.2));
  tl.at(1.4, (w) => {
    const x = P.pos.x + Math.cos(P.facing) * 1.2, y = P.pos.y + Math.sin(P.facing) * 1.2;
    w.emitFx({ type: 'impact', pos: { x, y }, radius: 2, style: 'slam' });
    w.requestShake(0.35, 0.3);
    hit(w, P, H1, 34, { heavy: true, killed: true }); kill(w, P, H1, true);
    hit(w, P, H2, 25, { heavy: true }); anim(w, H2, 'stagger', 1.2);
  });
  // Knight heavy cleave telegraph, player dodges.
  tl.at(1.0, (w) => { face(K, P.pos.x, P.pos.y); anim(w, K, 'windup', 1.0); telegraph(w, K, { shape: 'line', pos: { ...K.pos }, dir: K.facing, radius: 3, length: 3.2, width: 1.2, duration: 1.0, team: 'enemy', danger: 'heavy' }); });
  tl.at(2.0, (w) => { anim(w, K, 'attack2', 0.5); w.emitFx({ type: 'swing', ownerId: K.id, pos: { ...K.pos }, facing: K.facing, halfAngle: 0.3, radius: 2.6, style: 'overhead' }); });
  tl.at(2.12, (w) => { const x = K.pos.x + Math.cos(K.facing) * 2.2, y = K.pos.y + Math.sin(K.facing) * 2.2; w.emitFx({ type: 'impact', pos: { x, y }, radius: 1, style: 'dust' }); });
  tl.at(1.85, (w) => {
    face(P, P.pos.x + 1.5, P.pos.y - 1.5); anim(w, P, 'dodge', 0.36);
    const from = { ...P.pos };
    tl.move(P, P.pos.x + 1.9, P.pos.y - 1.2, 1.85, 2.21);
    w.emitFx({ type: 'dodge', entityId: P.id, from, to: { x: from.x + 1.9, y: from.y - 1.2 } });
  });
  tl.at(2.55, (w) => { anim(w, K, 'recover', 0.9); });
  // Cultist ember bolt.
  tl.at(2.4, (w) => { face(C, P.pos.x, P.pos.y); anim(w, C, 'cast', 0.7); });
  tl.at(3.0, () => {
    bolt = sim.spawn('projectile', 'enemy', C.pos.x + Math.cos(C.facing) * 0.6, C.pos.y + Math.sin(C.facing) * 0.6, { rig: 'projectile', projectile: 'firebolt' }, { z: 1, radius: 0.2, solid: false });
    face(bolt, P.pos.x, P.pos.y);
    tl.move(bolt, P.pos.x, P.pos.y, 3.0, 3.0 + Math.hypot(P.pos.x - bolt.pos.x, P.pos.y - bolt.pos.y) / 9);
    bolt.z = 1;
  });
  tl.at(3.42, (w) => {
    if (bolt) { bolt.remove = true; bolt = null; }
    hit(w, C, P, 12, { type: 'fire' });
    w.emitFx({ type: 'impact', pos: { ...P.pos }, radius: 0.7, style: 'fire' });
    status(w, P, 'burn', 2);
  });
  // Gorehound charge.
  tl.at(2.8, (w) => { face(G, P.pos.x, P.pos.y); anim(w, G, 'windup', 0.8); telegraph(w, G, { shape: 'line', pos: { ...G.pos }, dir: G.facing, radius: 9, length: 7, width: 1.1, duration: 0.8, team: 'enemy', danger: 'normal' }); });
  tl.at(3.6, (w) => {
    anim(w, G, 'charge', 0.6);
    w.emitFx({ type: 'trail', entityId: G.id, style: 'charge', on: true });
    tl.move(G, G.pos.x + Math.cos(G.facing) * 6, G.pos.y + Math.sin(G.facing) * 6, 3.6, 4.05);
  });
  tl.at(4.06, (w) => { w.emitFx({ type: 'trail', entityId: G.id, style: 'charge', on: false }); anim(w, G, 'attack1', 0.5); });
  // Bone caller summons two husks.
  const spots = [{ x: 14.2, y: 10.2 }, { x: 16.8, y: 10.6 }];
  tl.at(3.3, (w) => { anim(w, B, 'summon', 1.2); for (const s of spots) telegraph(w, B, { shape: 'circle', pos: { ...s }, dir: 0, radius: 0.8, duration: 1.2, team: 'enemy', danger: 'normal' }); });
  tl.at(4.5, (w) => {
    for (const s of spots) {
      const e = sim.spawn('enemy', 'enemy', s.x, s.y, { rig: 'husk' }, { facing: Math.PI * 0.6, health: hp(34), name: 'Husk' });
      anim(w, e, 'rise', 1);
      w.emitFx({ type: 'spawn', entityId: e.id, pos: { ...s }, style: 'summon' });
      summoned.push(e);
    }
  });
  // Ruinous Leap onto the knight.
  tl.at(4.0, (w) => {
    face(P, K.pos.x, K.pos.y); anim(w, P, 'leap', 0.7);
    w.emitFx({ type: 'trail', entityId: P.id, style: 'leap', on: true });
    tl.move(P, K.pos.x + 0.9, K.pos.y + 0.6, 4.2, 4.455, 1.8);
  });
  tl.at(4.46, (w) => {
    w.emitFx({ type: 'trail', entityId: P.id, style: 'leap', on: false });
    w.emitFx({ type: 'impact', pos: { ...P.pos }, radius: 2.6, style: 'leap' });
    w.requestShake(0.5, 0.4);
    hit(w, P, K, 48, { heavy: true, crit: true }); anim(w, K, 'stagger', 1.2);
    (P.player as PlayerState).targetId = K.id;
    (P.player as PlayerState).explicitTargetUntil = w.time + 3;
  });
  // Reaping Gale tap.
  tl.at(5.0, (w) => { anim(w, P, 'spin', 0.45); w.emitFx({ type: 'swing', ownerId: P.id, pos: { ...P.pos }, facing: P.facing, halfAngle: Math.PI, radius: 2.4, style: 'spin' }); });
  tl.at(5.2, (w) => { hit(w, P, K, 22, { blocked: false }); status(w, K, 'bleed', 3); });
  // Earthsplitter toward the cultist.
  tl.at(5.6, (w) => { face(P, C.pos.x, C.pos.y); anim(w, P, 'slam', 0.6); });
  tl.at(5.9, (w) => {
    w.emitFx({ type: 'impact', pos: { x: P.pos.x + Math.cos(P.facing) * 0.6, y: P.pos.y + Math.sin(P.facing) * 0.6 }, radius: 0.9, style: 'fissure', dir: P.facing, length: 8 });
    w.requestShake(0.55, 0.4);
  });
  tl.at(6.1, (w) => { hit(w, P, C, 140, { heavy: true, killed: true }); kill(w, P, C, true); hit(w, P, K, 40, { blocked: true, text: true }); status(w, K, 'vulnerable', 4); });
  // Potion.
  tl.at(6.4, (w) => { anim(w, P, 'drink', 0.35); });
  tl.at(6.6, (w) => { w.emitFx({ type: 'heal', entityId: P.id, amount: 48 }); w.emitFx({ type: 'text', pos: { ...P.pos }, text: '+48', kind: 'heal' }); if (P.health) P.health.hp = P.health.max; });
  // Ash ring under the player.
  tl.at(6.5, (w) => { anim(w, B, 'cast', 0.8); telegraph(w, B, { shape: 'circle', pos: { ...P.pos }, dir: 0, radius: 1.8, duration: 1.2, team: 'enemy', danger: 'heavy' }); });
  tl.at(7.7, (w) => { w.emitFx({ type: 'impact', pos: { ...P.pos }, radius: 1.8, style: 'fire' }); });
  // Husk claw cone at the player.
  tl.at(5.2, (w) => { const h = summoned[0]; if (!h) return; face(h, P.pos.x, P.pos.y); anim(w, h, 'windup', 0.55); telegraph(w, h, { shape: 'cone', pos: { ...h.pos }, dir: h.facing, radius: 1.4, halfAngle: 0.7, duration: 0.55, team: 'enemy', danger: 'normal' }); });
  tl.at(5.75, (w) => { const h = summoned[0]; if (h) anim(w, h, 'attack1', 0.45); });

  if (!still) {
    sim.add((w) => tl.step(w));
    sim.add((w, dt) => {
      for (const e of w.entities) {
        if (e.statuses.length) e.statuses = e.statuses.filter((s) => (s.remaining -= dt) > 0);
        if (e.alive && e.kind !== 'projectile' && e.vis.anim !== 'idle' && e.vis.anim !== 'run' && w.time - e.vis.animStart > e.vis.animDur) anim(w, e, 'idle', 1);
      }
    });
  }
  return { title: `arena · tier ${tier}`, sim };
}
