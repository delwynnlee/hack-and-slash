/**
 * Husk painter: an emaciated, hunched corpse — pallid green-grey skin over ribs, rotting patches,
 * a tattered loincloth, stringy hair and long dark claws. Keys `husk.*`.
 */
import type { AtlasBuilder } from '../paint/atlas';
import { artRng, blob, createPaint, ellipsePath, folds, linear, poly, radial, raggedEdge, speckle, volume, type Paint } from '../paint/canvas';
import { addBillboard, addBone, bonePaint, limb, MAT } from './kit';
import { PAL } from './palette';

const ROT = 'rgba(48,58,32,0.55)';

function ribs(ctx: CanvasRenderingContext2D, clip: Path2D, cx: number, y0: number, n: number, w: number, gap: number): void {
  ctx.save();
  ctx.clip(clip);
  for (let i = 0; i < n; i++) {
    const y = y0 + i * gap;
    const half = w * (1 - i * 0.06);
    ctx.strokeStyle = 'rgba(30,32,24,0.75)';
    ctx.lineWidth = 0.9;
    ctx.beginPath(); ctx.moveTo(cx - half, y + 1.4); ctx.quadraticCurveTo(cx, y - 0.8, cx + half, y + 1.4); ctx.stroke();
    ctx.strokeStyle = 'rgba(210,205,170,0.4)';
    ctx.lineWidth = 0.5;
    ctx.beginPath(); ctx.moveTo(cx - half, y + 0.6); ctx.quadraticCurveTo(cx, y - 1.6, cx + half, y + 0.6); ctx.stroke();
  }
  ctx.restore();
}

function torso(view: 'f' | 'b'): Paint {
  const p = createPaint(20, 20);
  const { ctx } = p;
  const rng = artRng(`husk.torso.${view}`);
  // Neck at y 3, waist at y 3 + 0.46·32 ≈ 17.7.
  const body = blob([7.6, 2.6, 12.4, 2.6, 16.6, 4.2, 18.2, 6.6, 16.4, 9, 14, 12, 13, 18.6, 10, 19.4, 7, 18.6, 6, 12, 3.6, 9, 1.8, 6.6, 3.4, 4.2]);
  volume(ctx, body, MAT.pallid, [1.8, 2.6, 16.4, 16.8], rng);
  if (view === 'f') {
    ribs(ctx, body, 10, 7, 4, 4.6, 2);
    // Sunken belly shadow.
    ctx.save(); ctx.clip(body);
    ctx.fillStyle = radial(ctx, 10, 15.5, 0, 4, [[0, 'rgba(20,22,16,0.55)'], [1, 'rgba(20,22,16,0)']]);
    ctx.fillRect(4, 11, 12, 9);
    ctx.restore();
    // Collar bones.
    ctx.strokeStyle = 'rgba(220,215,180,0.45)'; ctx.lineWidth = 0.6;
    ctx.beginPath(); ctx.moveTo(5, 4.6); ctx.quadraticCurveTo(10, 6.2, 15, 4.6); ctx.stroke();
  } else {
    // Spine and shoulder blades.
    ctx.save(); ctx.clip(body);
    for (let y = 4; y < 18; y += 1.6) {
      ctx.fillStyle = 'rgba(215,210,175,0.5)';
      ctx.beginPath(); ctx.ellipse(10, y, 0.9, 0.55, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(20,22,16,0.5)';
      ctx.beginPath(); ctx.ellipse(10.3, y + 0.6, 0.9, 0.35, 0, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = 'rgba(25,28,20,0.45)';
    ctx.beginPath(); ctx.ellipse(6.4, 7.5, 2.6, 2, 0.4, 0, Math.PI * 2); ctx.ellipse(13.6, 7.5, 2.6, 2, -0.4, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }
  speckle(ctx, body, rng, 22, ROT, 0.5, 1.4, [2, 3, 16, 16]);
  speckle(ctx, body, rng, 8, 'rgba(90,20,18,0.5)', 0.3, 0.8, [2, 3, 16, 16]);
  // Rag strip over a shoulder.
  const edge = raggedEdge(rng, 9, 3, 12, 3, 2);
  const rag = poly([2.6, 4, 8.4, 3, 9.4, 6, ...edge]);
  volume(ctx, rag, MAT.rag, [2.6, 3, 7, 10], rng);
  return p;
}

function head(view: 'f' | 'b'): Paint {
  const p = createPaint(13, 14);
  const { ctx } = p;
  const rng = artRng(`husk.head.${view}`);
  const skull = blob([6.5, 1, 10.6, 2.4, 12, 6.4, 11, 10, 8.6, 13, 5, 13, 2.4, 10.4, 1.4, 6.4, 2.8, 2.4]);
  volume(ctx, skull, MAT.pallid, [1.4, 1, 10.6, 12], rng);
  if (view === 'f') {
    for (const x of [5.1, 8.9]) {
      ctx.fillStyle = radial(ctx, x, 6.4, 0, 2, [[0, '#050505'], [1, 'rgba(20,20,16,0.8)']]);
      ctx.beginPath(); ctx.ellipse(x, 6.4, 1.7, 1.5, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = 'rgba(255,90,50,0.95)';
      ctx.beginPath(); ctx.arc(x + 0.2, 6.5, 0.42, 0, Math.PI * 2); ctx.fill();
    }
    // Gaping mouth with teeth.
    const mouth = ellipsePath(7.1, 10.4, 2.1, 1.5);
    ctx.fillStyle = '#120808'; ctx.fill(mouth);
    ctx.fillStyle = 'rgba(210,200,160,0.85)';
    for (let i = 0; i < 4; i++) ctx.fillRect(5.6 + i * 0.85, 9, 0.5, 0.9);
    // Nose cavity.
    ctx.fillStyle = 'rgba(15,12,10,0.8)';
    ctx.beginPath(); ctx.moveTo(7, 7.4); ctx.lineTo(6.4, 8.8); ctx.lineTo(7.6, 8.8); ctx.fill();
  }
  // Stringy hair.
  ctx.strokeStyle = 'rgba(18,16,14,0.9)';
  ctx.lineWidth = 0.55;
  for (let i = 0; i < 9; i++) {
    const x = rng.range(2.5, 10.5);
    ctx.beginPath();
    ctx.moveTo(x, rng.range(1.2, 3));
    ctx.quadraticCurveTo(x + rng.range(-2, 2), 6, x + rng.range(-2.5, 1), view === 'f' ? rng.range(5, 9) : rng.range(8, 13));
    ctx.stroke();
  }
  speckle(ctx, skull, rng, 8, ROT, 0.4, 1, [1, 1, 11, 12]);
  return p;
}

function hips(view: 'f' | 'b'): ReturnType<typeof bonePaint> {
  const b = bonePaint(0.34, 14, 2, 1.5);
  const { ctx } = b.p;
  const rng = artRng(`husk.hips.${view}`);
  const pelvis = blob([3, b.y0 - 1, 11, b.y0 - 1, 12, b.y0 + 4, 7, b.y0 + 6, 2, b.y0 + 4]);
  volume(ctx, pelvis, MAT.pallid, [2, b.y0 - 1, 10, 7], rng);
  const edge = raggedEdge(rng, 11.5, 2.5, b.y1, 5, 2.4);
  const cloth = poly([2.4, b.y0 + 0.5, 11.6, b.y0 + 0.5, ...edge]);
  volume(ctx, cloth, MAT.rag, [2.4, b.y0, 9.2, b.y1 - b.y0 + 2], rng);
  folds(ctx, cloth, [[5, b.y0 + 1, 4.5, b.y1], [9, b.y0 + 1, 9.6, b.y1]], 'rgba(0,0,0,0.5)', 'rgba(255,240,210,0.15)', 0.6);
  ctx.strokeStyle = PAL.leatherLo; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(2.4, b.y0 + 0.6); ctx.lineTo(11.6, b.y0 + 0.6); ctx.stroke();
  return b;
}

/** Register husk parts. */
export function paintHusk(atlas: AtlasBuilder): void {
  const rng = artRng('husk.limbs');
  for (const v of ['f', 'b'] as const) {
    addBillboard(atlas, `husk.torso.${v}`, torso(v), 10, 3);
    addBillboard(atlas, `husk.head.${v}`, head(v), 6.5, 7.4);
    addBone(atlas, `husk.hips.${v}`, hips(v));
  }
  {
    const b = bonePaint(0.41, 6, 1.6, 1.6);
    const path = limb(b.p.ctx, b, 4.6, 3.4, MAT.pallid, rng);
    speckle(b.p.ctx, path, rng, 5, ROT, 0.4, 0.9, [1, 0, 5, b.p.h]);
    addBone(atlas, 'husk.thigh', b);
  }
  {
    const b = bonePaint(0.41, 7, 1.4, 3);
    const ctx = b.p.ctx;
    limb(ctx, b, 3.4, 2.7, MAT.pallid, rng);
    // Knobbly knee and long foot.
    volume(ctx, ellipsePath(b.cx, b.y0 + 0.4, 1.9, 1.6), MAT.pallid, [b.cx - 2, b.y0 - 1.5, 4, 3.5], rng);
    const foot = blob([b.cx - 1.6, b.y1 - 1, b.cx + 1.8, b.y1 - 1, b.cx + 2.6, b.y1 + 2.2, b.cx - 2.4, b.y1 + 2.2]);
    volume(ctx, foot, MAT.pallid, [b.cx - 2.4, b.y1 - 1, 5, 3.4], rng);
    ctx.fillStyle = '#141010';
    for (let i = 0; i < 3; i++) ctx.fillRect(b.cx - 2 + i * 1.6, b.y1 + 1.9, 0.6, 1);
    addBone(atlas, 'husk.shin', b);
  }
  {
    const b = bonePaint(0.32, 5, 1.6, 1.6);
    limb(b.p.ctx, b, 3.6, 2.9, MAT.pallid, rng);
    addBone(atlas, 'husk.uarm', b);
  }
  {
    const b = bonePaint(0.36, 8, 1.4, 5.4);
    const ctx = b.p.ctx;
    limb(ctx, b, 3, 2.4, MAT.pallid, rng);
    // Clawed hand.
    const hand = blob([b.cx - 1.6, b.y1 - 1, b.cx + 1.6, b.y1 - 1, b.cx + 2, b.y1 + 1.4, b.cx - 2, b.y1 + 1.4]);
    volume(ctx, hand, MAT.pallid, [b.cx - 2, b.y1 - 1, 4, 2.6], rng);
    for (let i = 0; i < 4; i++) {
      const x = b.cx - 1.8 + i * 1.2;
      const claw = poly([x - 0.4, b.y1 + 1, x + 0.4, b.y1 + 1, x + 0.1 + (i - 1.5) * 0.4, b.y1 + 5]);
      ctx.fillStyle = linear(ctx, 0, b.y1 + 1, 0, b.y1 + 5, [[0, '#2a2420'], [1, '#c8bfa8']]);
      ctx.fill(claw);
    }
    addBone(atlas, 'husk.farm', b);
  }
}
