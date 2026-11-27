/**
 * Grave Knight painter: bulky blackened-iron plate streaked with rust, a faded crimson tabard, a
 * flat-topped great helm with cold spectral eyes, a heavy cleaver and a tower shield bearing a bone
 * skull. Keys `knight.*`.
 */
import type { AtlasBuilder } from '../paint/atlas';
import { artRng, blob, createPaint, ellipsePath, folds, linear, poly, radial, raggedEdge, speckle, volume, type Paint } from '../paint/canvas';
import { addBillboard, addBone, band, bonePaint, boot, capsule, fist, MAT, plate } from './kit';
import { PAL } from './palette';

const RUST = 'rgba(120,60,30,0.45)';

function rustStreaks(ctx: CanvasRenderingContext2D, clip: Path2D, rng: ReturnType<typeof artRng>, x0: number, x1: number, y0: number, y1: number, n: number): void {
  ctx.save();
  ctx.clip(clip);
  for (let i = 0; i < n; i++) {
    const x = rng.range(x0, x1), y = rng.range(y0, y1);
    ctx.fillStyle = linear(ctx, 0, y, 0, y + 4, [[0, RUST], [1, 'rgba(120,60,30,0)']]);
    ctx.fillRect(x, y, rng.range(0.4, 1), rng.range(2, 5));
  }
  ctx.restore();
}

function torso(view: 'f' | 'b'): Paint {
  const p = createPaint(34, 27);
  const { ctx } = p;
  const rng = artRng(`knight.torso.${view}`);
  const body = blob([12, 4, 22, 4, 28, 6, 32.5, 9, 31.5, 13, 26.6, 14.4, 25, 23.4, 17, 24.6, 9, 23.4, 7.4, 14.4, 2.5, 13, 1.5, 9, 6, 6]);
  volume(ctx, body, MAT.black, [1.5, 4, 31, 20.6], rng);
  speckle(ctx, body, rng, 70, 'rgba(150,150,160,0.22)', 0.25, 0.45, [1, 4, 32, 21]);
  const chest = view === 'f'
    ? blob([10, 6, 24, 6, 26, 12, 23.6, 20.6, 17, 22.4, 10.4, 20.6, 8, 12])
    : blob([9.6, 6, 24.4, 6, 25.6, 13, 23.6, 21.4, 17, 22.6, 10.4, 21.4, 8.4, 13]);
  plate(ctx, chest, [8, 6, 18, 16.4], 'iron', rng);
  rustStreaks(ctx, chest, rng, 9, 25, 7, 18, 9);
  if (view === 'f') {
    // Faded tabard down the front.
    const edge = raggedEdge(rng, 20.6, 13.4, 25.8, 3, 1.6);
    const tab = poly([13.6, 10, 20.4, 10, 20.8, 22, ...edge]);
    volume(ctx, tab, { ...MAT.crimson, base: '#5a1618', hi: '#7e2a26', lo: '#280809' }, [13.4, 10, 7.4, 16], rng);
    folds(ctx, tab, [[15.5, 11, 15, 25], [18.6, 11, 19, 25]], 'rgba(0,0,0,0.45)', 'rgba(255,220,200,0.12)', 0.6);
    // Bone sigil.
    ctx.fillStyle = PAL.bone;
    ctx.beginPath(); ctx.arc(17, 14.6, 1.6, 0, Math.PI * 2); ctx.fill();
    ctx.fillRect(16.6, 15.6, 0.8, 3);
    ctx.fillStyle = '#1a0a0a';
    ctx.fillRect(16.1, 14.2, 0.7, 0.6); ctx.fillRect(17.3, 14.2, 0.7, 0.6);
    // Mail collar.
    const collar = blob([12.5, 3.6, 21.5, 3.6, 21, 7, 17, 8, 13, 7]);
    volume(ctx, collar, MAT.iron, [12.5, 3.6, 9, 4.4], rng);
    speckle(ctx, collar, rng, 30, 'rgba(10,10,12,0.6)', 0.25, 0.4, [12, 3, 10, 5]);
  }
  // Belt.
  band(ctx, body, 6, 28, 22.4, 2.2, PAL.leatherLo, PAL.leather);
  // Huge pauldrons with ridges.
  for (const [cx, flip] of [[6.6, 1], [27.4, -1]] as const) {
    const pd = blob([cx - 6 * flip, 10.6, cx - 4.6 * flip, 5.4, cx + 0.5 * flip, 3.6, cx + 5.4 * flip, 6.2, cx + 5.6 * flip, 10.4, cx + 0.4 * flip, 12.6]);
    plate(ctx, pd, [cx - 6, 3.6, 12, 9], 'iron', rng);
    rustStreaks(ctx, pd, rng, cx - 5, cx + 5, 5, 10, 3);
    for (let i = 0; i < 2; i++) {
      const lame = blob([cx - 5.2 * flip, 11 + i * 1.8, cx + 4.8 * flip, 11 + i * 1.8, cx + 4.4 * flip, 12.9 + i * 1.8, cx - 4.8 * flip, 13.2 + i * 1.8]);
      plate(ctx, lame, [cx - 5.2, 11 + i * 1.8, 10.4, 2.2], 'iron');
    }
    ctx.strokeStyle = 'rgba(220,225,235,0.45)'; ctx.lineWidth = 0.5;
    ctx.beginPath(); ctx.moveTo(cx - 3.6 * flip, 5.4); ctx.quadraticCurveTo(cx, 4, cx + 4.4 * flip, 6.6); ctx.stroke();
  }
  return p;
}


function head(view: 'f' | 'b'): Paint {
  const p = createPaint(16, 18);
  const { ctx } = p;
  const rng = artRng(`knight.head.${view}`);
  const helm = blob([3, 2.2, 3, 2.2, 13, 2.2, 13, 2.2, 13.8, 6, 13.6, 14.6, 8, 17, 2.4, 14.6, 2.2, 6]);
  plate(ctx, helm, [2.2, 2.2, 11.6, 14.8], 'iron', rng);
  rustStreaks(ctx, helm, rng, 3, 13, 3, 13, 6);
  // Crown ridge and small horns.
  for (const [x, f] of [[3, -1], [13, 1]] as const) {
    const horn = poly([x, 4.4, x + f * 2.6, 1.2, x + f * 3.4, 0, x + f * 1.4, 2.8, x - f * 0.2, 5.6]);
    volume(ctx, horn, MAT.bone, [Math.min(x, x + f * 3.4), 0, 3.6, 5.6], rng);
  }
  if (view === 'f') {
    const slit = poly([3.4, 7.6, 12.8, 7.6, 12.8, 9, 8.7, 9, 8.7, 14, 7.3, 14, 7.3, 9, 3.4, 9]);
    ctx.fillStyle = '#040506';
    ctx.fill(slit);
    for (const x of [5.4, 10.6]) {
      ctx.fillStyle = radial(ctx, x, 8.3, 0, 2.2, [[0, 'rgba(160,230,255,0.85)'], [1, 'rgba(120,200,255,0)']]);
      ctx.beginPath(); ctx.arc(x, 8.3, 2.2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#e8f8ff';
      ctx.beginPath(); ctx.ellipse(x, 8.3, 0.8, 0.45, 0, 0, Math.PI * 2); ctx.fill();
    }
    speckle(ctx, helm, rng, 8, 'rgba(0,0,0,0.85)', 0.25, 0.35, [9.5, 10, 3, 4]);
  } else {
    ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = 0.6;
    ctx.beginPath(); ctx.moveTo(8, 2.6); ctx.lineTo(8, 16.4); ctx.stroke();
  }
  return p;
}

function cape(view: 'f' | 'b'): ReturnType<typeof bonePaint> {
  const b = bonePaint(1, 28, 3, 3);
  const { ctx } = b.p;
  const rng = artRng(`knight.cape.${view}`);
  const bottom = b.y1;
  const edge = raggedEdge(rng, 27, 1, bottom - 1, 12, 4);
  const shape = poly([8, 2, 20, 2, 24.6, 5.6, 26.6, 18, ...edge, 1.4, 18, 3.4, 5.6]);
  const m = view === 'b' ? MAT.soot : { ...MAT.crimson, base: '#3a0c0e', hi: '#561618', lo: '#160405', rim: undefined };
  volume(ctx, shape, m, [1, 2, 26, bottom], rng);
  folds(ctx, shape, [[9, 5, 7, 20, 5, bottom], [14, 4, 14, 20, 13.6, bottom], [19, 5, 21, 20, 23, bottom]], 'rgba(0,0,0,0.5)', 'rgba(255,240,220,0.1)', 1);
  if (view === 'f') { ctx.save(); ctx.clip(shape); ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(0, 0, 28, bottom + 3); ctx.restore(); }
  return b;
}

function hips(view: 'f' | 'b'): ReturnType<typeof bonePaint> {
  const b = bonePaint(0.34, 22, 2, 1.5);
  const { ctx } = b.p;
  const rng = artRng(`knight.hips.${view}`);
  const skirt = poly([3.5, b.y0, 18.5, b.y0, 19.6, b.y1, 2.4, b.y1]);
  volume(ctx, skirt, MAT.iron, [2.4, b.y0, 17.2, b.y1 - b.y0], rng);
  speckle(ctx, skirt, rng, 70, 'rgba(10,10,12,0.55)', 0.25, 0.4, [2, b.y0, 18, b.y1 - b.y0]);
  for (const sx of [1, -1]) {
    const cx = 11 + sx * 5;
    const t = blob([cx - 3.8, b.y0 + 0.4, cx + 3.8, b.y0 + 0.4, cx + 4.2, b.y1 - 1.5, cx - 4.2, b.y1 - 1.5]);
    plate(ctx, t, [cx - 4.2, b.y0, 8.4, b.y1 - b.y0], 'iron', rng);
  }
  if (view === 'f') {
    const e = raggedEdge(rng, 14, 8, b.y1 + 1.4, 3, 1.4);
    const tab = poly([8, b.y0, 14, b.y0, ...e]);
    volume(ctx, tab, { ...MAT.crimson, base: '#5a1618', hi: '#7e2a26', lo: '#280809' }, [8, b.y0, 6, b.y1 - b.y0 + 1], rng);
  }
  band(ctx, poly([3, b.y0 - 1.2, 19, b.y0 - 1.2, 19, b.y0 + 1.4, 3, b.y0 + 1.4]), 3, 19, b.y0, 2.4, PAL.leatherLo, PAL.leather);
  return b;
}

function shield(view: 'f' | 'b'): Paint {
  const p = createPaint(22, 32);
  const { ctx } = p;
  const rng = artRng(`knight.shield.${view}`);
  const outer = blob([2, 3, 2, 3, 11, 1, 20, 3, 20, 3, 20.4, 22, 11, 31, 1.6, 22]);
  if (view === 'f') {
    volume(ctx, outer, { base: '#3a2c24', hi: '#5c4637', lo: '#18110d', rim: PAL.rimCool, rimAlpha: 0.4, grain: 5 }, [1.6, 1, 18.8, 30], rng);
    // Planks.
    ctx.save(); ctx.clip(outer);
    ctx.strokeStyle = 'rgba(0,0,0,0.45)'; ctx.lineWidth = 0.6;
    for (const x of [6.5, 11, 15.5]) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 32); ctx.stroke(); }
    ctx.restore();
    // Iron rim.
    ctx.save(); ctx.lineWidth = 2.2; ctx.strokeStyle = linear(ctx, 0, 0, 22, 32, [[0, PAL.ironHi], [0.5, PAL.iron], [1, PAL.ironLo]]); ctx.stroke(outer); ctx.restore();
    // Boss band and skull.
    const bandP = poly([2, 12.5, 20.2, 12.5, 20.2, 15, 2, 15]);
    plate(ctx, bandP, [2, 12.5, 18.2, 2.5], 'iron');
    const skull = blob([11, 7.4, 14.4, 9, 14.6, 13, 13, 15.6, 9, 15.6, 7.4, 13, 7.6, 9]);
    volume(ctx, skull, MAT.bone, [7.4, 7.4, 7.2, 8.2], rng);
    ctx.fillStyle = '#120a0a';
    ctx.beginPath(); ctx.ellipse(9.6, 11.4, 1.1, 1.2, 0, 0, Math.PI * 2); ctx.ellipse(12.4, 11.4, 1.1, 1.2, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillRect(10.6, 13.2, 0.8, 1.2);
    for (const [x, y] of [[4, 5], [18, 5], [4, 24], [18, 24], [11, 28]]) {
      volume(ctx, ellipsePath(x, y, 0.8, 0.8), MAT.iron, [x - 1, y - 1, 2, 2]);
    }
    rustStreaks(ctx, outer, rng, 2, 20, 2, 26, 6);
  } else {
    volume(ctx, outer, { base: '#2c211b', hi: '#463428', lo: '#120c09', grain: 6 }, [1.6, 1, 18.8, 30], rng);
    ctx.save(); ctx.clip(outer);
    ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = 0.6;
    for (const y of [7, 13, 19, 25]) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(22, y); ctx.stroke(); }
    ctx.restore();
    for (const y of [10, 20]) band(ctx, outer, 3, 19, y, 2, PAL.leatherLo, PAL.leather);
    ctx.save(); ctx.lineWidth = 1.6; ctx.strokeStyle = PAL.ironLo; ctx.stroke(outer); ctx.restore();
  }
  return p;
}

function weapon(atlas: AtlasBuilder): void {
  const b = bonePaint(1.22, 14, 7, 1.5);
  const { ctx } = b.p;
  const rng = artRng('knight.weapon');
  const cx = b.cx, gy = b.y0 + 2;
  const blade = poly([cx - 2.4, gy + 0.8, cx + 2.4, gy + 0.8, cx + 3.6, b.y1 - 7, cx + 3, b.y1 - 1, cx - 0.5, b.y1, cx - 2.8, b.y1 - 5]);
  ctx.fillStyle = linear(ctx, cx - 3, 0, cx + 3.6, 0, [[0, PAL.ironHi], [0.45, PAL.iron], [0.55, PAL.ironLo], [1, PAL.iron]]);
  ctx.fill(blade);
  speckle(ctx, blade, rng, 30, 'rgba(90,40,20,0.5)', 0.2, 0.6, [cx - 3, gy, 7, b.y1 - gy]);
  ctx.save(); ctx.clip(blade); ctx.strokeStyle = 'rgba(235,240,250,0.6)'; ctx.lineWidth = 0.5;
  ctx.beginPath(); ctx.moveTo(cx + 3.2, gy + 4); ctx.lineTo(cx + 3.4, b.y1 - 6); ctx.stroke(); ctx.restore();
  ctx.save(); ctx.lineWidth = 0.7; ctx.strokeStyle = PAL.outline; ctx.stroke(blade); ctx.restore();
  const grip = capsule(cx, 1.6, gy - 0.3, 2, 2);
  volume(ctx, grip, MAT.leather, [cx - 1, 1, 2, gy - 1], rng);
  const guard = blob([cx - 5, gy - 0.8, cx + 5, gy - 0.8, cx + 5, gy + 1.2, cx - 5, gy + 1.2]);
  plate(ctx, guard, [cx - 5, gy - 0.8, 10, 2], 'iron');
  plate(ctx, ellipsePath(cx, 1.4, 1.6, 1.4), [cx - 1.6, 0, 3.2, 2.8], 'iron');
  addBone(atlas, 'knight.weapon', b);
}

/** Register grave knight parts. */
export function paintKnight(atlas: AtlasBuilder): void {
  const rng = artRng('knight.limbs');
  for (const v of ['f', 'b'] as const) {
    addBillboard(atlas, `knight.torso.${v}`, torso(v), 17, 4.5);
    addBillboard(atlas, `knight.head.${v}`, head(v), 8, 9.4);
    addBone(atlas, `knight.cape.${v}`, cape(v));
    addBone(atlas, `knight.hips.${v}`, hips(v));
    addBillboard(atlas, `knight.shield.${v}`, shield(v), 11, 15);
  }
  {
    const b = bonePaint(0.48, 10, 2, 2);
    const c = capsule(b.cx, b.y0, b.y1, 7.4, 6.2);
    plate(b.p.ctx, c, [1, b.y0, 8, b.y1 - b.y0], 'iron', rng);
    rustStreaks(b.p.ctx, c, rng, 2, 8, b.y0, b.y1, 3);
    addBone(atlas, 'knight.thigh', b);
  }
  {
    const b = bonePaint(0.49, 10, 2, 3.8);
    const c = capsule(b.cx, b.y0, b.y1 - 1, 6.4, 5.4);
    plate(b.p.ctx, c, [1, b.y0, 8, b.y1 - b.y0], 'iron', rng);
    boot(b.p.ctx, b.cx, b.y1, 7, MAT.iron, rng);
    plate(b.p.ctx, ellipsePath(b.cx, b.y0 + 0.4, 3.6, 3), [b.cx - 3.6, b.y0 - 2.6, 7.2, 6], 'iron');
    addBone(atlas, 'knight.shin', b);
  }
  {
    const b = bonePaint(0.32, 9, 2, 2);
    plate(b.p.ctx, capsule(b.cx, b.y0, b.y1, 6.4, 5.4), [1, b.y0, 7, b.y1 - b.y0], 'iron', rng);
    addBone(atlas, 'knight.uarm', b);
  }
  {
    const b = bonePaint(0.33, 9, 1.6, 3.6);
    plate(b.p.ctx, capsule(b.cx, b.y0, b.y1 - 1, 5.8, 5.4), [1, b.y0, 7, b.y1 - b.y0], 'iron', rng);
    fist(b.p.ctx, b.cx, b.y1 + 0.4, 2.8, MAT.iron, rng);
    addBone(atlas, 'knight.farm', b);
  }
  weapon(atlas);
}
