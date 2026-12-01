/**
 * Preview scenes: a rig gallery (every rig and revenant tier), an animation sheet for one rig, and a
 * scripted arena fight that exercises map baking, lighting, telegraphs and every FX event type.
 */
import { VIGIL_EQUIPMENT, VIGIL_VIS_SCALE } from '../../content/dungeons/ossuary/boss';
import type { AnimName, EquipmentVisuals, RigId } from '../../sim/types';
import { emptyMap } from '../../sim/world';
import type { Renderer } from '../Renderer';
import { buildArena } from './arena';
import { buildDungeon } from './dungeon';
import { buildLoot } from './loot';
import { buildRealLoot } from './realLoot';
import { buildVigil } from './vigil';
import { playAnim, PreviewSim } from './sim';

export interface Scene { title: string; sim: PreviewSim; tick?: (dt: number) => void; setup?: (r: Renderer) => void }

const ALL_ANIMS: AnimName[] = ['idle', 'run', 'attack1', 'attack2', 'attack3', 'slam', 'leap', 'spin', 'cast', 'shout', 'dodge', 'hit', 'stagger', 'death', 'windup', 'charge', 'block', 'summon', 'rise', 'recover', 'drink'];

const TIERS: EquipmentVisuals[] = [
  { weapon: 'rusted_greatsword', chest: 'rags' },
  { weapon: 'risen_greatsword', helm: 'risen_helm', chest: 'risen_plate' },
  { weapon: 'ascendant_greatsword', helm: 'ascendant_crown', chest: 'ascendant_plate', aura: 'ascendant' },
];

/** Inc 2 gear sets (BaseDef.visual.equip ids). */
const GEAR: EquipmentVisuals[] = [
  { weapon: 'grave_maul', helm: 'bucket_greathelm', chest: 'scrap_plate' },
  { weapon: 'watch_halberd', helm: 'kettle_hat', chest: 'studded_jack' },
];

function galleryMap(): ReturnType<typeof emptyMap> {
  const m = emptyMap(24, 24);
  m.lights.push({ pos: { x: 12, y: 12 }, z: 2, radius: 14, color: 0xffe0c0, intensity: 1, flicker: false });
  return m;
}

function forcedLoop(sim: PreviewSim, anim: AnimName | null, u: number | null, dur: number): void {
  sim.add((w) => {
    for (const e of w.entities) {
      if ((e.kind === 'player' && !anim) || e.kind === 'projectile') continue;
      const a = anim ?? 'idle';
      if (u !== null) { playAnim(e, a, w.time - u * dur, dur); continue; }
      if (e.vis.anim !== a || w.time - e.vis.animStart > dur + 0.45) playAnim(e, a, w.time, dur);
    }
  });
}

function gallery(q: URLSearchParams): Scene {
  const sim = new PreviewSim(galleryMap());
  const anim = (q.get('anim') as AnimName | null) ?? null;
  const u = q.has('u') ? Number(q.get('u')) : null;
  const face = (Number(q.get('face') ?? 45) * Math.PI) / 180;
  const spin = q.get('spin') === '1';
  const rigs: { rig: RigId; eq?: EquipmentVisuals; elite?: boolean; tint?: number; scale?: number }[] = q.get('vigil') === '1'
    // Inc 3: the Grave Knight, then each Vigil part alone, then the full Vigil look at visScale 1.6 (SPEC §6.12).
    ? [
      { rig: 'grave_knight' }, { rig: 'grave_knight', eq: { helm: 'vigil_crest' } }, { rig: 'grave_knight', eq: { chest: 'vigil_cape' } },
      { rig: 'grave_knight', eq: { weapon: 'vigil_ember_blade' } }, { rig: 'grave_knight', eq: { helm: 'unknown_part' } },
      { rig: 'grave_knight', eq: { ...VIGIL_EQUIPMENT }, scale: VIGIL_VIS_SCALE },
    ]
    : q.get('gear') === '1'
    // M2 Inc 2 rig parts (SPEC §11.2): the Hollow look, then each new part, then the two full sets.
    ? [
      { rig: 'revenant', eq: TIERS[0] }, { rig: 'revenant', eq: { ...TIERS[0], weapon: 'grave_maul' } }, { rig: 'revenant', eq: { ...TIERS[0], weapon: 'watch_halberd' } },
      { rig: 'revenant', eq: { ...TIERS[0], helm: 'bucket_greathelm' } }, { rig: 'revenant', eq: { ...TIERS[0], helm: 'kettle_hat' } },
      { rig: 'revenant', eq: { ...TIERS[0], chest: 'scrap_plate' } }, { rig: 'revenant', eq: { ...TIERS[0], chest: 'studded_jack' } },
      { rig: 'revenant', eq: GEAR[0] }, { rig: 'revenant', eq: GEAR[1] }, { rig: 'revenant', eq: TIERS[1] },
    ]
    : [
      { rig: 'revenant', eq: TIERS[0] }, { rig: 'revenant', eq: TIERS[1] }, { rig: 'revenant', eq: TIERS[2] },
      { rig: 'husk' }, { rig: 'grave_knight' }, { rig: 'ash_cultist' }, { rig: 'bone_caller' }, { rig: 'gorehound' }, { rig: 'dummy' },
      { rig: 'husk', elite: true, tint: 0xff9a7a },
    ];
  const cx = 12, cy = 12;
  rigs.forEach((r, i) => {
    const row = i < 5 ? 0 : 1;
    const col = row === 0 ? i - 2 : i - 7;
    const x = cx + col * 1.75 + (row - 0.5) * 2.6, y = cy - col * 1.75 + (row - 0.5) * 2.6;
    const kind = r.rig === 'dummy' ? 'dummy' : 'enemy';
    sim.spawn(kind, 'enemy', x, y, { rig: r.rig, equipment: r.eq ?? {}, elite: !!r.elite, tint: r.tint ?? null, scale: r.scale ?? 1 }, { facing: face, name: r.elite ? 'Frenzied Husk' : '' });
  });
  // Projectiles orbiting the gallery so their bodies, glows and trails can be judged.
  const kinds = ['firebolt', 'bone_shard', 'blood_orb', 'spectral_blade'] as const;
  const shots = kinds.map((k, i) => sim.spawn('projectile', 'enemy', cx, cy, { rig: 'projectile', projectile: k }, { z: 1, radius: 0.2, solid: false, data: { 'preview.phase': i * Math.PI / 2 } }));
  sim.add((w) => {
    for (const p of shots) {
      const a = w.time * 0.9 + (p.data['preview.phase'] as number);
      const r = 5.4;
      p.pos.x = cx + 1.3 + Math.cos(a) * r; p.pos.y = cy + 1.3 + Math.sin(a) * r * 0.6;
      p.facing = a + Math.PI / 2;
    }
  });
  forcedLoop(sim, anim, u, anim === 'death' ? 1.2 : anim === 'rise' ? 1 : 0.9);
  if (anim === null) sim.add((w) => { for (const e of w.entities) if (e.kind !== 'projectile' && e.vis.anim !== 'idle') playAnim(e, 'idle', w.time, 1); });
  if (spin) sim.add((w, dt) => { for (const e of w.entities) e.facing += dt * 0.8; });
  return { title: `gallery · ${anim ?? 'idle'}${u !== null ? ` @ ${u}` : ''}`, sim };
}

function anims(q: URLSearchParams): Scene {
  const sim = new PreviewSim(galleryMap());
  const rig = (q.get('rig') as RigId | null) ?? 'revenant';
  const tier = Number(q.get('tier') ?? 0);
  const face = (Number(q.get('face') ?? 20) * Math.PI) / 180;
  const u = q.has('u') ? Number(q.get('u')) : null;
  const cols = 7;
  ALL_ANIMS.forEach((a, i) => {
    const r = Math.floor(i / cols), c = i % cols;
    const x = 12 + (c - 3) * 1.75 + (r - 1) * 1.9, y = 12 - (c - 3) * 1.75 + (r - 1) * 1.9;
    const e = sim.spawn('enemy', 'enemy', x, y, { rig, equipment: rig === 'revenant' ? TIERS[tier] : {} }, { facing: face });
    e.data['preview.anim'] = a;
  });
  sim.add((w) => {
    for (const e of w.entities) {
      const a = e.data['preview.anim'] as AnimName;
      const dur = a === 'death' ? 1.2 : 0.9;
      if (u !== null) { playAnim(e, a, w.time - u * dur, dur); continue; }
      if (e.vis.anim !== a || w.time - e.vis.animStart > dur + 0.5) playAnim(e, a, w.time, dur);
      if (a === 'leap') { const k = (w.time - e.vis.animStart) / dur; e.z = k > 0.15 && k < 0.65 ? Math.sin((k - 0.15) / 0.5 * Math.PI) * 1.4 : 0; }
    }
  });
  return { title: `anims · ${rig}`, sim };
}

/** Many enemies running and being hit, for CPU profiling (?scene=stress&n=60). */
function stress(q: URLSearchParams): Scene {
  const n = Number(q.get('n') ?? 60);
  const sim = new PreviewSim(galleryMap());
  const rigs: RigId[] = ['husk', 'husk', 'husk', 'grave_knight', 'ash_cultist', 'gorehound', 'bone_caller'];
  sim.spawn('player', 'player', 12, 12, { rig: 'revenant', equipment: TIERS[2] }, { health: { hp: 100, max: 100, barrier: 0, lastDamagedAt: -10 } });
  const ents = Array.from({ length: n }, (_, i) => sim.spawn('enemy', 'enemy', 12, 12, { rig: rigs[i % rigs.length] }, { health: { hp: 50, max: 50, barrier: 0, lastDamagedAt: -10 } }));
  sim.add((w) => {
    ents.forEach((e, i) => {
      const a = w.time * 0.4 + i * 2.39996, r = 2.5 + (i % 9) * 0.9;
      e.pos.x = 12 + Math.cos(a) * r; e.pos.y = 12 + Math.sin(a) * r;
      e.facing = a + Math.PI / 2;
      if (e.vis.anim !== 'run') playAnim(e, 'run', w.time, 1);
      if (Math.floor(w.time * 60) % 30 === i % 30) {
        e.vis.hitFlash = 0.08;
        if (e.health) e.health.lastDamagedAt = w.time;
        w.emitFx({ type: 'hit', pos: { ...e.pos }, targetId: e.id, sourceId: null, amount: 14, damageType: 'physical', crit: i % 7 === 0, blocked: false, killed: false, heavy: false, dir: { x: 1, y: 0 } });
        w.emitFx({ type: 'text', pos: { ...e.pos }, text: '14', kind: i % 7 === 0 ? 'crit' : 'damage' });
      }
    });
  });
  return { title: `stress · ${n} enemies`, sim };
}

export function buildScene(q: URLSearchParams): Scene {
  switch (q.get('scene')) {
    case 'stress': return stress(q);
    case 'gallery': return gallery(q);
    case 'anims': return anims(q);
    case 'loot': return buildLoot(q);
    case 'realloot': return buildRealLoot(q);
    case 'room': return buildDungeon(q, 'chamber');
    case 'floor': return buildDungeon(q, 'floor');
    case 'vigil': return buildVigil(q);
    default: return buildArena(q);
  }
}
