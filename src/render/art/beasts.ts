/**
 * Gorehound (`hound.*`): a low, flayed quadruped — mangy hide over corded muscle, exposed ribs, a ridge
 * of bone spines, an elongated skull-like head with ember eyes and a maw that opens to bite.
 * Training dummy (`dummy.*`): wooden post, crossbar and a burlap sack body with a painted target.
 */
import type { AtlasBuilder } from '../paint/atlas';
import { artRng, blob, createPaint, folds, poly, radial, speckle, volume, type Paint } from '../paint/canvas';
import { addBillboard, addBone, bonePaint, capsule, MAT } from './kit';
import { PAL } from './palette';

const GORE = 'rgba(120,24,20,0.6)';

function spines(ctx: CanvasRenderingContext2D, pts: readonly number[], h: number, rng: ReturnType<typeof artRng>): void {
  for (let i = 0; i < pts.length; i += 2) {
    const x = pts[i], y = pts[i + 1];
    const s = poly([x - 1, y + 0.8, x + rng.range(-0.8, 0.4), y - h * rng.range(0.7, 1.1), x + 1, y + 0.8]);
    volume(ctx, s, MAT.bone, [x - 1, y - h, 2, h + 1], rng);
  }
}

function headSide(open: boolean): Paint {
  const p = createPaint(21, 15);
  const { ctx } = p;
  const rng = artRng(`hound.head.s${open ? 'o' : ''}`);
  // Lower jaw (drawn first, rotates down when open).
  ctx.save();
  ctx.translate(7, 8.4);
  ctx.rotate(open ? 0.42 : 0.05);
  const jaw = blob([-1, -0.6, 10.5, 0.2, 12, 1.4, 9, 3, 0, 3.2, -2.4, 1.6]);
  volume(ctx, jaw, MAT.hide, [-2.4, -0.6, 14.4, 3.8], rng);
  ctx.fillStyle = PAL.boneHi;
  for (let i = 0; i < 5; i++) { const x = 2 + i * 2; ctx.beginPath(); ctx.moveTo(x, 0.1); ctx.lineTo(x + 0.6, -1.4); ctx.lineTo(x + 1.2, 0.1); ctx.fill(); }
  ctx.restore();
  if (open) {
    ctx.fillStyle = '#2a0606';
    ctx.beginPath(); ctx.moveTo(8, 8); ctx.lineTo(19, 8.4); ctx.lineTo(17, 11.6); ctx.lineTo(8.6, 10.6); ctx.fill();
  }
  // Skull.
  const skull = blob([1.4, 4.4, 5, 1.6, 10, 2.2, 15.6, 4.4, 20, 6.4, 19.6, 8.4, 14, 8.8, 8, 9.6, 2.6, 9.2, 0.6, 7]);
  volume(ctx, skull, MAT.hide, [0.6, 1.6, 19.4, 8], rng);
  // Exposed bone along the muzzle.
  const muzzle = blob([10.5, 3.6, 16, 4.8, 19.6, 6.6, 17, 7.4, 11, 6.2]);
  volume(ctx, muzzle, { ...MAT.bone, line: null }, [10.5, 3.6, 9.1, 3.8], rng);
  ctx.fillStyle = PAL.boneHi;
  for (let i = 0; i < 5; i++) { const x = 10 + i * 1.9; ctx.beginPath(); ctx.moveTo(x, 8.4); ctx.lineTo(x + 0.6, 10); ctx.lineTo(x + 1.2, 8.4); ctx.fill(); }
  // Swept horns / ears.
  const ear = poly([3.2, 3.2, -0.2, 0.4, 1.4, 0, 6.6, 2.4]);
  volume(ctx, ear, MAT.bone, [-0.2, 0, 6.8, 3.4], rng);
  // Ember eye.
  ctx.fillStyle = radial(ctx, 9.4, 5, 0, 2.6, [[0, 'rgba(255,140,40,0.8)'], [1, 'rgba(255,80,20,0)']]);
  ctx.beginPath(); ctx.arc(9.4, 5, 2.6, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ffd080';
  ctx.beginPath(); ctx.ellipse(9.4, 5, 0.9, 0.55, -0.2, 0, Math.PI * 2); ctx.fill();
  speckle(ctx, skull, rng, 10, GORE, 0.3, 0.8, [0, 1, 20, 9]);
  return p;
}

function headFront(open: boolean, back: boolean): Paint {
  const p = createPaint(16, 16);
  const { ctx } = p;
  const rng = artRng(`hound.head.${back ? 'b' : open ? 'fo' : 'f'}`);
  for (const f of [-1, 1]) {
    const ear = poly([8 + f * 3, 4.6, 8 + f * 7.4, 0.4, 8 + f * 6.6, 3.6, 8 + f * 5, 6.6]);
    volume(ctx, ear, MAT.bone, [f < 0 ? 0.6 : 8, 0.4, 7.4, 6.2], rng);
  }
  const skull = blob([8, 2.4, 12.6, 4, 13.4, 8.6, 11, 13.6, 8, 15, 5, 13.6, 2.6, 8.6, 3.4, 4]);
  volume(ctx, skull, MAT.hide, [2.6, 2.4, 10.8, 12.6], rng);
  if (!back) {
    const muzzle = blob([8, 7.6, 10.6, 9, 10, 13.4, 8, 14.6, 6, 13.4, 5.4, 9]);
    volume(ctx, muzzle, { ...MAT.bone, line: null }, [5.4, 7.6, 5.2, 7], rng);
    if (open) {
      ctx.fillStyle = '#2a0606';
      ctx.beginPath(); ctx.ellipse(8, 13.6, 2.6, 2, 0, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = PAL.boneHi;
    for (let i = 0; i < 4; i++) { const x = 5.8 + i * 1.3; ctx.beginPath(); ctx.moveTo(x, 12.2); ctx.lineTo(x + 0.45, 13.8 + (open ? 0.6 : 0)); ctx.lineTo(x + 0.9, 12.2); ctx.fill(); }
    for (const x of [5.2, 10.8]) {
      ctx.fillStyle = radial(ctx, x, 6.8, 0, 2.2, [[0, 'rgba(255,140,40,0.8)'], [1, 'rgba(255,80,20,0)']]);
      ctx.beginPath(); ctx.arc(x, 6.8, 2.2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffd080';
      ctx.beginPath(); ctx.ellipse(x, 6.8, 0.75, 0.5, 0, 0, Math.PI * 2); ctx.fill();
    }
  } else {
    spines(ctx, [6.6, 8, 8, 7, 9.4, 8], 3, rng);
  }
  return p;
}

function bodyBlob(label: string, w: number, h: number, spineXs: number[], ribs: boolean): Paint {
  const p = createPaint(w, h);
  const { ctx } = p;
  const rng = artRng(label);
  const cx = w / 2, cy = h / 2 + 1;
  const pts: number[] = [];
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    pts.push(cx + Math.cos(a) * w * 0.42 * rng.range(0.92, 1.05), cy + Math.sin(a) * h * 0.36 * rng.range(0.92, 1.05));
  }
  const body = blob(pts);
  volume(ctx, body, MAT.hide, [cx - w * 0.42, cy - h * 0.36, w * 0.84, h * 0.72], rng);
  speckle(ctx, body, rng, 14, GORE, 0.5, 1.3, [0, 0, w, h]);
  speckle(ctx, body, rng, 30, 'rgba(10,6,6,0.5)', 0.2, 0.5, [0, 0, w, h]);
  if (ribs) folds(ctx, body, [[cx - 3, cy - 3, cx - 4, cy + 4], [cx, cy - 3.5, cx - 0.6, cy + 4.5], [cx + 3, cy - 3, cx + 3.4, cy + 4]], 'rgba(40,10,8,0.6)', 'rgba(230,210,180,0.35)', 0.8);
  spines(ctx, spineXs.flatMap((x) => [x, cy - h * 0.34 + Math.abs(x - cx) * 0.18]), 3.6, rng);
  return p;
}

function ribsBone(): ReturnType<typeof bonePaint> {
  // Vertical layout: top = chest end, bottom = rump end; spine on the left edge, belly on the right.
  const b = bonePaint(0.74, 18, 3, 3);
  const { ctx } = b.p;
  const rng = artRng('hound.ribs');
  const body = blob([4, b.y0 - 2, 12, b.y0 - 1, 15.6, b.y0 + 6, 14.6, b.y1 - 6, 11, b.y1 + 2, 4, b.y1 + 2, 2.6, b.y1 - 6, 2.4, b.y0 + 6]);
  volume(ctx, body, MAT.hide, [2.4, b.y0 - 2, 13.2, b.y1 - b.y0 + 4], rng, -1);
  // Exposed ribs over raw flesh.
  const flank = blob([6, b.y0 + 3, 12.8, b.y0 + 5, 13, b.y1 - 7, 7, b.y1 - 4]);
  volume(ctx, flank, { ...MAT.gore, line: null }, [6, b.y0 + 3, 7, b.y1 - b.y0 - 7], rng);
  ctx.save(); ctx.clip(flank);
  for (let y = b.y0 + 4; y < b.y1 - 4; y += 2.4) {
    ctx.strokeStyle = PAL.bone; ctx.lineWidth = 1.1;
    ctx.beginPath(); ctx.moveTo(5, y); ctx.quadraticCurveTo(11, y + 0.6, 14, y + 2.4); ctx.stroke();
    ctx.strokeStyle = 'rgba(40,10,8,0.7)'; ctx.lineWidth = 0.5;
    ctx.beginPath(); ctx.moveTo(5, y + 0.9); ctx.quadraticCurveTo(11, y + 1.5, 14, y + 3.3); ctx.stroke();
  }
  ctx.restore();
  // Spine ridge along the left edge.
  for (let y = b.y0; y < b.y1; y += 3) {
    const s = poly([3.2, y - 1, -0.4 + rng.range(-0.4, 0.4), y + 0.6, 3.2, y + 1.6]);
    volume(ctx, s, MAT.bone, [0, y - 1, 3.4, 2.6], rng);
  }
  return b;
}

function legBone(len: number, w: number, w0: number, w1: number, paw: boolean, label: string): ReturnType<typeof bonePaint> {
  const b = bonePaint(len, w, 1.6, paw ? 3 : 1.6);
  const { ctx } = b.p;
  const rng = artRng(label);
  const path = capsule(b.cx, b.y0, b.y1, w0, w1);
  volume(ctx, path, MAT.hide, [b.cx - w0 / 2, b.y0, w0, b.y1 - b.y0], rng);
  folds(ctx, path, [[b.cx - w0 * 0.2, b.y0 + 1, b.cx - w1 * 0.1, b.y1 - 1]], 'rgba(30,8,6,0.55)', 'rgba(220,160,140,0.2)', 0.6);
  if (paw) {
    const pw = blob([b.cx - 2, b.y1 - 0.8, b.cx + 2, b.y1 - 0.8, b.cx + 2.6, b.y1 + 1.8, b.cx - 2.6, b.y1 + 1.8]);
    volume(ctx, pw, MAT.hide, [b.cx - 2.6, b.y1 - 0.8, 5.2, 2.6], rng);
    ctx.fillStyle = PAL.boneHi;
    for (let i = 0; i < 3; i++) { const x = b.cx - 1.8 + i * 1.6; ctx.beginPath(); ctx.moveTo(x, b.y1 + 1.4); ctx.lineTo(x + 0.4, b.y1 + 3); ctx.lineTo(x + 0.8, b.y1 + 1.4); ctx.fill(); }
  }
  return b;
}

function dummyParts(atlas: AtlasBuilder): void {
  const rng = artRng('dummy');
  {
    const p = createPaint(18, 54);
    const { ctx } = p;
    // Cross-foot base.
    for (const [x0, y0, x1, y1] of [[2, 50, 16, 53], [5, 53.5, 13, 48.5]]) {
      const plank = poly([x0, y0 - 1, x1, y1 - 1, x1, y1 + 0.6, x0, y0 + 0.6]);
      volume(ctx, plank, MAT.wood, [Math.min(x0, x1), Math.min(y0, y1) - 1, Math.abs(x1 - x0), 4], rng);
    }
    const post = poly([7.6, 2, 10.4, 2, 10.6, 51, 7.4, 51]);
    volume(ctx, post, MAT.wood, [7.4, 2, 3.2, 49], rng);
    folds(ctx, post, [[8.4, 4, 8.6, 50], [9.6, 10, 9.4, 46]], 'rgba(0,0,0,0.4)', 'rgba(255,220,170,0.15)', 0.4);
    addBillboard(atlas, 'dummy.post', p, 9, 51.5);
  }
  {
    const p = createPaint(28, 6);
    const bar = poly([1, 1.6, 27, 1.2, 27, 4.4, 1, 4.6]);
    volume(p.ctx, bar, MAT.wood, [1, 1.2, 26, 3.4], rng);
    for (const x of [3, 25]) { p.ctx.fillStyle = PAL.strawLo; p.ctx.fillRect(x - 1, 0.6, 2, 4.8); }
    addBillboard(atlas, 'dummy.bar', p, 14, 3);
  }
  {
    const p = createPaint(17, 21);
    const { ctx } = p;
    const sack = blob([4, 1.4, 13, 1.4, 15.6, 6, 15.2, 15, 12.6, 19.6, 4.4, 19.6, 1.8, 15, 1.4, 6]);
    volume(ctx, sack, { base: '#8a7350', hi: '#b39a6e', lo: '#4a3a24', rim: PAL.rimCool, rimAlpha: 0.25, grain: 9, grainColor: 'rgba(60,40,20,0.45)' }, [1.4, 1.4, 14.2, 18.2], rng);
    // Painted crimson target.
    ctx.save(); ctx.clip(sack);
    ctx.strokeStyle = 'rgba(140,24,24,0.85)'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(8.6, 10.6, 4.4, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = 'rgba(150,26,26,0.9)';
    ctx.beginPath(); ctx.arc(8.6, 10.6, 1.6, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    // Stitches and straw.
    ctx.strokeStyle = 'rgba(40,28,14,0.8)'; ctx.lineWidth = 0.4;
    for (let y = 3; y < 19; y += 2) { ctx.beginPath(); ctx.moveTo(14.2, y); ctx.lineTo(15.4, y + 0.8); ctx.stroke(); }
    ctx.strokeStyle = PAL.strawHi; ctx.lineWidth = 0.45;
    for (let i = 0; i < 7; i++) { const x = rng.range(3, 14); ctx.beginPath(); ctx.moveTo(x, 19); ctx.lineTo(x + rng.range(-1.5, 1.5), 20.8); ctx.stroke(); }
    addBillboard(atlas, 'dummy.body', p, 8.5, 10.5);
  }
  {
    const p = createPaint(12, 12);
    const { ctx } = p;
    const h = blob([6, 1, 10, 2.4, 11, 6.4, 9.6, 10.6, 2.4, 10.6, 1, 6.4, 2, 2.4]);
    volume(ctx, h, { base: '#8a7350', hi: '#b39a6e', lo: '#4a3a24', grain: 8, grainColor: 'rgba(60,40,20,0.45)' }, [1, 1, 10, 9.6], rng);
    ctx.strokeStyle = 'rgba(30,18,10,0.9)'; ctx.lineWidth = 0.6;
    for (const x of [4.2, 7.8]) { ctx.beginPath(); ctx.moveTo(x - 0.9, 4.6); ctx.lineTo(x + 0.9, 6.4); ctx.moveTo(x + 0.9, 4.6); ctx.lineTo(x - 0.9, 6.4); ctx.stroke(); }
    ctx.strokeStyle = PAL.strawLo; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(2.6, 10); ctx.lineTo(9.4, 10); ctx.stroke();
    addBillboard(atlas, 'dummy.head', p, 6, 6);
  }
}

/** Register gorehound and dummy parts. */
export function paintBeasts(atlas: AtlasBuilder): void {
  addBillboard(atlas, 'hound.head.s', headSide(false), 8, 6.6);
  addBillboard(atlas, 'hound.head.so', headSide(true), 8, 6.6);
  addBillboard(atlas, 'hound.head.f', headFront(false, false), 8, 8.6);
  addBillboard(atlas, 'hound.head.fo', headFront(true, false), 8, 8.6);
  addBillboard(atlas, 'hound.head.b', headFront(false, true), 8, 8.6);
  addBillboard(atlas, 'hound.rump', bodyBlob('hound.rump', 22, 18, [7, 11, 15], false), 11, 9.5);
  addBillboard(atlas, 'hound.chest', bodyBlob('hound.chest', 22, 20, [6, 9.5, 13, 16.5], true), 11, 10.5);
  addBone(atlas, 'hound.ribs', ribsBone());
  addBone(atlas, 'hound.fleg.u', legBone(0.34, 8, 5.6, 3.8, false, 'hound.fleg.u'));
  addBone(atlas, 'hound.fleg.l', legBone(0.38, 7, 3.2, 2.4, true, 'hound.fleg.l'));
  addBone(atlas, 'hound.hleg.u', legBone(0.34, 9, 6.6, 3.8, false, 'hound.hleg.u'));
  addBone(atlas, 'hound.hleg.l', legBone(0.38, 7, 3, 2.2, true, 'hound.hleg.l'));
  {
    const b = bonePaint(0.45, 7, 1.6, 1.6);
    const rng = artRng('hound.tail');
    const path = capsule(b.cx, b.y0, b.y1, 3.6, 1.2);
    volume(b.p.ctx, path, MAT.hide, [b.cx - 2, b.y0, 4, b.y1 - b.y0], rng);
    for (let y = b.y0 + 2; y < b.y1 - 1; y += 3) {
      const s = poly([b.cx - 0.8, y, b.cx - 3.2, y + 1.6, b.cx - 0.6, y + 1.4]);
      volume(b.p.ctx, s, MAT.bone, [b.cx - 3.2, y, 2.6, 1.6]);
    }
    addBone(atlas, 'hound.tail', b);
  }
  dummyParts(atlas);
}
