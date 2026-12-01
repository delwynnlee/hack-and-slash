/**
 * The Ashen Vigil's boss parts on the Grave Knight rig (SPEC §6.12 "Body", §11.2 Inc 3; Inc 3 hand-off R15). Owner:
 * stream D. PROCEDURAL PLACEHOLDER art (Canvas2D, painted at start-up like every rig part; no generated or hand-made
 * asset — STATUS lists it as such).
 *
 * B's factory sets `vis.equipment = VIGIL_EQUIPMENT` on the boss; render/rig/specs.ts maps the part ids to these keys
 * (an unknown id keeps the knight's own part):
 *   - `vigil.head.{f,b}`  'vigil_crest'       — the knight's flat-topped great helm under a tall iron crest fin with an
 *                                               ash-white horsehair comb (reads above the boss's silhouette from every
 *                                               facing); cold spectral eye slit (ember eyes are the player's, ART §1);
 *   - `vigil.cape.{f,b}`  'vigil_cape'        — a banner cape on a shoulder crossbar: soot cloth, an ash-bone vigil
 *                                               sigil (an open eye in a ring), a burnt hem with an ember edge;
 *   - `vigil.weapon`      'vigil_ember_blade' — a long blackened blade with ember cracks down the fuller and a hot
 *                                               edge near the point; its glow is an additive GlowDef (specs.ts), not a
 *                                               baked bright (ART §3).
 * No crimson-and-gold combination (the player's, ART §1 / QA 9): the boss is soot, iron, ash-bone and ember.
 * Painted at the knight's nominal lengths (weapon 1.22 u, cape 1 u), so the rig stretches them like the knight's parts.
 */
import type { AtlasBuilder } from '../paint/atlas';
import { artRng, blob, createPaint, ellipsePath, folds, linear, poly, radial, raggedEdge, speckle, volume, type Paint } from '../paint/canvas';
import { addBillboard, addBone, band, bonePaint, MAT, plate } from './kit';
import { PAL } from './palette';

/** Atlas keys of the three Vigil parts (specs.ts maps VIGIL_EQUIPMENT ids onto them). */
export const VIGIL_PART_KEYS = { head: 'vigil.head', cape: 'vigil.cape', weapon: 'vigil.weapon' } as const;

/** Design size and anchor of the crested helm billboard (the helm sits where the knight's does; the crest rises above). */
export const VIGIL_HEAD_PAINT = { w: 20, h: 34, ax: 8, ay: 25.4 } as const;
/** Height the crest adds above the knight's helm (world units at vis.scale 1): rig height for bars and labels. */
export const VIGIL_CREST_U = 0.45;

const ASH_HAIR = { base: '#8f8a84', hi: '#cfc8bc', lo: '#3c3936', rim: PAL.rimCool, rimAlpha: 0.4, grain: 6, grainColor: 'rgba(30,28,26,0.4)' };
const BANNER = { base: '#26221f', hi: '#3d3632', lo: '#0f0d0c', rim: PAL.rimCool, rimAlpha: 0.35, grain: 4 };
const EMBER_EDGE = 'rgba(255,122,42,0.85)';

function head(view: 'f' | 'b'): Paint {
  const { w, h } = VIGIL_HEAD_PAINT;
  const p = createPaint(w, h);
  const { ctx } = p;
  const rng = artRng(`vigil.head.${view}`);
  const oy = 16; // the knight's helm is painted 16 pt lower than in its own 16 × 18 texture
  const ox = 1;
  const rnd = artRng(`vigil.crest.${view}`);
  // Crest fin (blackened iron) rising from the crown; drawn first so the helm overlaps its root.
  const fin = poly([ox + 6, oy + 3.4, ox + 6.2, 8, ox + 7.2, 3, ox + 8.8, 2.2, ox + 9.6, 6, ox + 9.4, oy + 3.4]);
  plate(ctx, fin, [ox + 6, 2.2, 3.6, oy + 1.2], 'black', rng);
  // Ash-white horsehair comb: a fan over the fin (front), sweeping down the back (back view); ragged tufts on top.
  const tufts: number[] = [];
  const top = view === 'f' ? [ox + 2.6, ox + 13.4] : [ox + 1.6, ox + 15.6];
  for (let i = 0; i <= 8; i++) {
    const x = top[0] + ((top[1] - top[0]) * i) / 8;
    const arch = Math.sin((i / 8) * Math.PI);
    tufts.push(x, 5.5 - arch * 5 + (i % 2 === 0 ? rnd.range(-0.6, 0.2) : rnd.range(0.6, 1.6)));
  }
  const combPts = view === 'f'
    ? [ox + 5.8, oy + 1.6, ox + 3.6, 11, ...tufts, ox + 12.4, 11, ox + 10, oy + 1.6]
    : [ox + 5.4, oy + 2, ox + 2.2, 12, ...tufts, ox + 15.8, 13, ox + 14.2, oy + 6, ox + 11.6, oy + 3.4, ox + 10.4, oy + 1.8];
  const comb = blob(combPts);
  volume(ctx, comb, ASH_HAIR, [ox + 1.6, 0, 14, oy + 6], rng);
  folds(ctx, comb, [[ox + 5, 2, ox + 5.4, 9, ox + 6.2, oy], [ox + 8, 0.6, ox + 8, 8, ox + 8, oy], [ox + 11, 2, ox + 10.8, 9, ox + 9.8, oy]], 'rgba(20,18,16,0.55)', 'rgba(240,236,228,0.3)', 0.5);
  // A soot tip on the comb (ash, not gold: ART §1 keeps crimson-and-gold for the player).
  ctx.save(); ctx.clip(comb);
  ctx.fillStyle = linear(ctx, 0, 0, 0, 6, [[0, 'rgba(40,36,34,0.55)'], [1, 'rgba(40,36,34,0)']]);
  ctx.fillRect(0, 0, VIGIL_HEAD_PAINT.w, 6);
  ctx.restore();
  // The great helm (the Grave Knight's, re-painted 12 pt lower).
  const helm = blob([ox + 2, oy + 2.2, ox + 2, oy + 2.2, ox + 12, oy + 2.2, ox + 12, oy + 2.2, ox + 12.8, oy + 6, ox + 12.6, oy + 14.6, ox + 7, oy + 17, ox + 1.4, oy + 14.6, ox + 1.2, oy + 6]);
  plate(ctx, helm, [ox + 1.2, oy + 2.2, 11.6, 14.8], 'iron', rng);
  speckle(ctx, helm, rng, 26, 'rgba(30,26,24,0.5)', 0.2, 0.45, [ox + 1, oy + 2, 12, 15]);
  // A soot band across the brow with a bone stud (the vigil's mark).
  band(ctx, helm, ox + 1, ox + 13, oy + 4.6, 1.8, PAL.sootLo, PAL.sootHi);
  if (view === 'f') {
    const slit = poly([ox + 2.4, oy + 7.6, ox + 11.8, oy + 7.6, ox + 11.8, oy + 9, ox + 7.7, oy + 9, ox + 7.7, oy + 14, ox + 6.3, oy + 14, ox + 6.3, oy + 9, ox + 2.4, oy + 9]);
    ctx.fillStyle = '#040506';
    ctx.fill(slit);
    for (const x of [ox + 4.4, ox + 9.6]) {
      ctx.fillStyle = radial(ctx, x, oy + 8.3, 0, 2, [[0, 'rgba(170,200,230,0.7)'], [1, 'rgba(140,180,220,0)']]);
      ctx.beginPath(); ctx.arc(x, oy + 8.3, 2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#dceaf4';
      ctx.beginPath(); ctx.ellipse(x, oy + 8.3, 0.7, 0.4, 0, 0, Math.PI * 2); ctx.fill();
    }
    volume(ctx, ellipsePath(ox + 7, oy + 4.6, 0.9, 0.8), MAT.bone, [ox + 6, oy + 3.7, 2, 1.8]);
  } else {
    ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = 0.6;
    ctx.beginPath(); ctx.moveTo(ox + 7, oy + 2.6); ctx.lineTo(ox + 7, oy + 16.4); ctx.stroke();
  }
  return p;
}

function cape(view: 'f' | 'b'): ReturnType<typeof bonePaint> {
  const W = 32;
  const b = bonePaint(1, W, 4, 4);
  const { ctx } = b.p;
  const rng = artRng(`vigil.cape.${view}`);
  const bottom = b.y1 + 2;
  const edge = raggedEdge(rng, W - 1.5, 1.5, bottom - 1.5, 14, 4.5);
  const shape = poly([7, 3, W - 7, 3, W - 2.4, 7, W - 1, 20, ...edge, 1, 20, 2.4, 7]);
  volume(ctx, shape, view === 'b' ? BANNER : { ...BANNER, base: '#1a1716', hi: '#2a2523', lo: '#080707' }, [1, 3, W - 2, bottom], rng);
  folds(ctx, shape, [[9, 6, 7, 22, 5, bottom], [16, 5, 16, 22, 15.6, bottom], [23, 6, 25, 22, 27, bottom]], 'rgba(0,0,0,0.5)', 'rgba(230,220,210,0.08)', 1);
  if (view === 'b') {
    // Ash-bone band and the vigil sigil: an open eye inside a ring, faded into the cloth.
    ctx.save(); ctx.clip(shape);
    ctx.fillStyle = 'rgba(150,140,124,0.22)';
    ctx.fillRect(W / 2 - 5, 3, 10, bottom);
    const cy = 14;
    ctx.lineWidth = 1.3; ctx.strokeStyle = 'rgba(207,196,168,0.7)';
    ctx.beginPath(); ctx.arc(W / 2, cy, 5.2, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(W / 2 - 4, cy); ctx.quadraticCurveTo(W / 2, cy - 3.2, W / 2 + 4, cy); ctx.quadraticCurveTo(W / 2, cy + 3.2, W / 2 - 4, cy); ctx.stroke();
    ctx.fillStyle = 'rgba(207,196,168,0.8)';
    ctx.beginPath(); ctx.arc(W / 2, cy, 1.1, 0, Math.PI * 2); ctx.fill();
    // Ash streaks.
    speckle(ctx, shape, rng, 50, 'rgba(120,112,104,0.25)', 0.3, 0.8, [1, 3, W - 2, bottom]);
    ctx.restore();
  } else {
    ctx.save(); ctx.clip(shape); ctx.fillStyle = 'rgba(0,0,0,0.3)'; ctx.fillRect(0, 0, W, bottom + 4); ctx.restore();
  }
  // Burnt hem: a charred band and an ember edge along the tatters.
  ctx.save(); ctx.clip(shape);
  ctx.fillStyle = linear(ctx, 0, bottom - 9, 0, bottom + 3, [[0, 'rgba(10,8,7,0)'], [0.7, 'rgba(10,8,7,0.75)'], [1, 'rgba(10,8,7,0.9)']]);
  ctx.fillRect(0, bottom - 9, W, 13);
  ctx.restore();
  ctx.save();
  ctx.lineWidth = 0.7; ctx.strokeStyle = EMBER_EDGE;
  ctx.beginPath(); ctx.moveTo(edge[0], edge[1] - 0.4);
  for (let i = 2; i < edge.length; i += 2) ctx.lineTo(edge[i], edge[i + 1] - 0.4);
  ctx.stroke();
  ctx.restore();
  // Crossbar the banner hangs from (reads across the shoulders from behind).
  const bar = poly([1, 2.2, W - 1, 2.2, W - 1, 4.4, 1, 4.4]);
  plate(ctx, bar, [1, 2.2, W - 2, 2.2], 'black');
  for (const x of [1.6, W - 1.6]) volume(ctx, ellipsePath(x, 3.3, 1.3, 1.3), MAT.iron, [x - 1.3, 2, 2.6, 2.6]);
  return b;
}

function weapon(atlas: AtlasBuilder): void {
  // The knight's nominal weapon length (HUMANOID_BODIES.knight.weaponLen 1.22): the rig stretches grip → tip.
  const b = bonePaint(1.22, 16, 8, 1.5);
  const { ctx } = b.p;
  const rng = artRng('vigil.weapon');
  const cx = b.cx, gy = b.y0 + 2.4;
  // Long straight blade with a fuller; blackened steel.
  const blade = poly([cx - 2.6, gy + 0.6, cx + 2.6, gy + 0.6, cx + 2.8, b.y1 - 6, cx + 0.2, b.y1, cx - 2.6, b.y1 - 6]);
  ctx.fillStyle = linear(ctx, cx - 2.8, 0, cx + 2.8, 0, [[0, PAL.blackHi], [0.4, PAL.black], [0.6, PAL.blackLo], [1, PAL.black]]);
  ctx.fill(blade);
  speckle(ctx, blade, rng, 26, 'rgba(10,8,8,0.6)', 0.2, 0.5, [cx - 3, gy, 6, b.y1 - gy]);
  // Ember cracks down the fuller (painted mid-bright; the additive glow is a GlowDef).
  ctx.save(); ctx.clip(blade);
  ctx.strokeStyle = 'rgba(255,110,40,0.85)'; ctx.lineWidth = 0.55;
  let x = cx, y = gy + 3;
  ctx.beginPath(); ctx.moveTo(x, y);
  while (y < b.y1 - 4) { x = cx + rng.range(-0.9, 0.9); y += rng.range(2, 3.6); ctx.lineTo(x, y); }
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255,200,120,0.75)'; ctx.lineWidth = 0.25; ctx.stroke();
  // Hot edge near the point.
  ctx.fillStyle = linear(ctx, 0, b.y1 - 14, 0, b.y1, [[0, 'rgba(255,120,40,0)'], [1, 'rgba(255,150,70,0.65)']]);
  ctx.fillRect(cx - 3, b.y1 - 14, 6, 14);
  ctx.restore();
  ctx.save(); ctx.lineWidth = 0.7; ctx.strokeStyle = PAL.outline; ctx.stroke(blade); ctx.restore();
  // Grip, down-swept quillons and a ringed pommel.
  const grip = poly([cx - 1, 2, cx + 1, 2, cx + 1, gy - 0.6, cx - 1, gy - 0.6]);
  volume(ctx, grip, MAT.leather, [cx - 1, 2, 2, gy - 2.6], rng);
  const guard = blob([cx - 6.4, gy + 1.8, cx - 5, gy - 0.9, cx + 5, gy - 0.9, cx + 6.4, gy + 1.8, cx + 4.6, gy + 0.9, cx - 4.6, gy + 0.9]);
  plate(ctx, guard, [cx - 6.4, gy - 0.9, 12.8, 2.7], 'black');
  plate(ctx, ellipsePath(cx, 1.6, 1.8, 1.6), [cx - 1.8, 0, 3.6, 3.2], 'iron');
  addBone(atlas, VIGIL_PART_KEYS.weapon, b);
}

/** Register the Vigil's parts (sprite atlas, with silhouette twins for hit flashes). */
export function paintVigil(atlas: AtlasBuilder): void {
  const hp = VIGIL_HEAD_PAINT;
  for (const v of ['f', 'b'] as const) {
    addBillboard(atlas, `${VIGIL_PART_KEYS.head}.${v}`, head(v), hp.ax, hp.ay);
    addBone(atlas, `${VIGIL_PART_KEYS.cape}.${v}`, cape(v));
  }
  weapon(atlas);
}
