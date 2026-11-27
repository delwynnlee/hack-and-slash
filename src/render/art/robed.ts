/**
 * Robed casters:
 *  - Ash Cultist (`cult.*`): ash-grey hooded robe with a charred hem and ember sigil; the face is a
 *    darkness lit by two embers; sleeves end in smouldering hands (glow sprites add the emissive part).
 *  - Bone Caller (`caller.*`): tall gaunt figure in a near-black tattered robe hung with bone charms,
 *    a skull face under a bone crown, and a gnarled staff topped by a skull.
 */
import type { AtlasBuilder } from '../paint/atlas';
import { artRng, blob, createPaint, ellipsePath, folds, linear, poly, radial, raggedEdge, speckle, volume, type Material, type Paint } from '../paint/canvas';
import { addBillboard, addBone, bonePaint, capsule, emberEyes, limb, MAT, voidFace } from './kit';

const CALLER_ROBE: Material = { base: '#221a20', hi: '#3a2d36', lo: '#0c080b', rim: 'rgba(170,200,190,0.9)', rimAlpha: 0.4, grain: 3 };

function skirt(prefix: 'cult' | 'caller', view: 'f' | 'b', len: number, w: number): ReturnType<typeof bonePaint> {
  const b = bonePaint(len, w, 1.5, 2.5);
  const { ctx } = b.p;
  const rng = artRng(`${prefix}.skirt.${view}`);
  const cx = b.cx;
  const bottom = b.y1 + 1.6;
  const edge = raggedEdge(rng, w - 0.8, 0.8, bottom, prefix === 'caller' ? 9 : 7, prefix === 'caller' ? 3 : 1.8);
  const shape = poly([cx - w * 0.26, b.y0 - 0.5, cx + w * 0.26, b.y0 - 0.5, w - 1.2, bottom - 6, ...edge, 1.2, bottom - 6]);
  const mat = prefix === 'cult' ? MAT.ashRobe : CALLER_ROBE;
  volume(ctx, shape, mat, [0.8, b.y0, w - 1.6, bottom - b.y0], rng);
  folds(ctx, shape, [[cx - 2, b.y0 + 3, cx - 4, bottom - 2, cx - 6, bottom], [cx + 1, b.y0 + 3, cx + 1.5, bottom - 2, cx + 2, bottom], [cx + 3.5, b.y0 + 4, cx + 6, bottom - 3, cx + 7, bottom]], 'rgba(0,0,0,0.5)', 'rgba(255,240,230,0.1)', 0.9);
  if (prefix === 'cult') {
    // Charred hem with smouldering specks.
    ctx.save(); ctx.clip(shape);
    ctx.fillStyle = linear(ctx, 0, bottom - 9, 0, bottom, [[0, 'rgba(10,8,8,0)'], [1, 'rgba(10,8,8,0.85)']]);
    ctx.fillRect(0, bottom - 9, w, 9);
    ctx.restore();
    speckle(ctx, shape, rng, 10, 'rgba(255,110,40,0.85)', 0.2, 0.45, [1, bottom - 4, w - 2, 4]);
    if (view === 'f') {
      const sash = poly([cx - 1.6, b.y0, cx + 1.6, b.y0, cx + 1.2, b.y0 + 12, cx - 1.4, b.y0 + 12]);
      volume(ctx, sash, MAT.soot, [cx - 1.6, b.y0, 3.2, 12], rng);
    }
  } else {
    // Hanging bone charms.
    for (let i = 0; i < 5; i++) {
      const x = 3 + i * (w - 6) / 4 + rng.range(-1, 1);
      const y = b.y0 + rng.range(2, 8);
      ctx.strokeStyle = 'rgba(40,30,20,0.9)'; ctx.lineWidth = 0.4;
      ctx.beginPath(); ctx.moveTo(x, b.y0); ctx.lineTo(x, y); ctx.stroke();
      volume(ctx, ellipsePath(x, y + 1, 0.7, 1.3), MAT.bone, [x - 0.7, y, 1.4, 2.6]);
    }
  }
  return b;
}

function cultTorso(view: 'f' | 'b'): Paint {
  const p = createPaint(20, 22);
  const { ctx } = p;
  const rng = artRng(`cult.torso.${view}`);
  const body = blob([6.8, 3, 13.2, 3, 17, 5.4, 17.6, 9, 15, 12, 14.4, 20.6, 10, 21.4, 5.6, 20.6, 5, 12, 2.4, 9, 3, 5.4]);
  volume(ctx, body, MAT.ashRobe, [2.4, 3, 15.2, 18.4], rng);
  folds(ctx, body, [[7, 8, 7.6, 20], [13, 8, 12.4, 20]], 'rgba(0,0,0,0.45)', 'rgba(255,240,230,0.1)', 0.7);
  // Hood mantle.
  const edge = raggedEdge(rng, 18, 2, 9.6, 6, 1.6);
  const mantle = poly([4.6, 4, 10, 2.4, 15.4, 4, 18.2, 7, ...edge, 1.8, 7]);
  volume(ctx, mantle, { ...MAT.ashRobe, base: '#2e2828', hi: '#4c4442', lo: '#141010' }, [1.8, 2.4, 16.4, 8], rng);
  if (view === 'f') {
    // Ember sigil: an eye within a flame.
    ctx.save();
    ctx.translate(10, 14);
    ctx.strokeStyle = '#ff8a3a'; ctx.lineWidth = 0.5;
    ctx.beginPath(); ctx.moveTo(0, -3); ctx.quadraticCurveTo(2.2, -0.5, 0, 2.4); ctx.quadraticCurveTo(-2.2, -0.5, 0, -3); ctx.stroke();
    ctx.fillStyle = '#ffb060'; ctx.beginPath(); ctx.arc(0, 0, 0.55, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    ctx.strokeStyle = 'rgba(20,16,14,0.9)'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(5.4, 19.6); ctx.lineTo(14.6, 19.6); ctx.stroke();
  }
  return p;
}

function cultHead(view: 'f' | 'b'): Paint {
  const p = createPaint(14, 17);
  const { ctx } = p;
  const rng = artRng(`cult.head.${view}`);
  const hood = blob([5, 0.2, 9, 2.4, 12.6, 7.4, 13, 13, 11.2, 16.4, 2.8, 16.4, 1, 13, 1.2, 7.4, 2.8, 2.6]);
  volume(ctx, hood, MAT.ashRobe, [1, 0.2, 12, 16.2], rng);
  if (view === 'f') {
    const face = voidFace(ctx, 7.6, 10, 3.3, 4.2);
    ctx.save(); ctx.clip(face);
    ctx.fillStyle = radial(ctx, 7.6, 12.6, 0, 3.4, [[0, 'rgba(255,100,30,0.55)'], [1, 'rgba(255,60,20,0)']]);
    ctx.fillRect(3, 6, 10, 9);
    ctx.restore();
    emberEyes(ctx, 7.8, 9.6, 2.5, 0.55);
  } else {
    folds(ctx, hood, [[6.6, 1.5, 7.2, 9, 6.6, 16]], 'rgba(0,0,0,0.5)', 'rgba(255,240,230,0.12)', 0.7);
  }
  return p;
}

function callerTorso(view: 'f' | 'b'): Paint {
  const p = createPaint(20, 25);
  const { ctx } = p;
  const rng = artRng(`caller.torso.${view}`);
  const body = blob([7, 3, 13, 3, 16.4, 5, 17, 8.6, 14.4, 11, 13.6, 24, 10, 24.8, 6.4, 24, 5.6, 11, 3, 8.6, 3.6, 5]);
  volume(ctx, body, CALLER_ROBE, [3, 3, 14, 21.8], rng);
  folds(ctx, body, [[7.4, 9, 7.8, 24], [12.6, 9, 12.2, 24], [10, 12, 10, 24]], 'rgba(0,0,0,0.5)', 'rgba(220,230,225,0.1)', 0.7);
  // Bone mantle: rib-like collar plates.
  for (let i = 0; i < 5; i++) {
    const a = -0.9 + i * 0.45;
    const x = 10 + Math.sin(a) * 5.6, y = 5.4 + Math.cos(a) * 1.4;
    const rib = blob([x - 1, y - 1.2, x + 1, y - 1.2, x + 0.8 + Math.sin(a) * 1.4, y + 3.4, x - 0.8 + Math.sin(a) * 1.4, y + 3.4]);
    volume(ctx, rib, MAT.bone, [x - 1.6, y - 1.2, 3.6, 4.8], rng);
  }
  if (view === 'f') {
    // Vertebrae necklace.
    for (let i = 0; i < 4; i++) volume(ctx, ellipsePath(10, 10 + i * 2, 1, 0.75), MAT.bone, [9, 9 + i * 2, 2, 1.6]);
    ctx.fillStyle = radial(ctx, 10, 18.6, 0, 1.6, [[0, '#d8fff0'], [0.4, 'rgba(140,230,200,0.8)'], [1, 'rgba(100,200,170,0)']]);
    ctx.beginPath(); ctx.arc(10, 18.6, 1.6, 0, Math.PI * 2); ctx.fill();
  }
  return p;
}

function callerHead(view: 'f' | 'b'): Paint {
  const p = createPaint(16, 19);
  const { ctx } = p;
  const rng = artRng(`caller.head.${view}`);
  const hood = blob([8, 4, 13.6, 6, 15, 11, 14, 17.4, 2, 17.4, 1, 11, 2.4, 6]);
  volume(ctx, hood, CALLER_ROBE, [1, 4, 14, 13.4], rng);
  if (view === 'f') {
    const skull = blob([8, 5, 11.6, 6.6, 12.2, 10.6, 10.8, 13.6, 9.4, 16, 6.6, 16, 5.2, 13.6, 3.8, 10.6, 4.4, 6.6]);
    volume(ctx, skull, MAT.bone, [3.8, 5, 8.4, 11], rng);
    for (const x of [6.4, 9.8]) {
      ctx.fillStyle = '#060807';
      ctx.beginPath(); ctx.ellipse(x, 10, 1.45, 1.3, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = radial(ctx, x, 10, 0, 1.8, [[0, 'rgba(190,255,230,1)'], [0.35, 'rgba(120,230,200,0.8)'], [1, 'rgba(80,200,170,0)']]);
      ctx.beginPath(); ctx.arc(x, 10, 1.8, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = '#0c0a08';
    ctx.beginPath(); ctx.moveTo(8.1, 11.6); ctx.lineTo(7.4, 13); ctx.lineTo(8.8, 13); ctx.fill();
    ctx.fillStyle = 'rgba(40,34,26,0.9)';
    for (let i = 0; i < 4; i++) ctx.fillRect(6.6 + i * 0.95, 14.3, 0.5, 1.2);
  }
  // Bone crown: antler-like spikes.
  const spikes = [[2.6, 6.4, 1.2, -0.6], [5, 5, 4.2, -1.8], [8, 4.4, 8, -2.6], [11, 5, 11.8, -1.8], [13.4, 6.4, 14.8, -0.6]];
  for (const [x0, y0, x1, y1] of spikes) {
    const sp = poly([x0 - 0.9, y0 + 0.6, x1, y1 + 2, x0 + 0.9, y0 + 0.6]);
    volume(ctx, sp, MAT.bone, [Math.min(x0, x1) - 1, y1 + 2, 3, y0 - y1], rng);
  }
  const band = blob([2.2, 5.4, 13.8, 5.4, 13.6, 7.2, 2.4, 7.2]);
  volume(ctx, band, MAT.bone, [2.2, 5.4, 11.6, 1.8], rng);
  return p;
}

function staff(atlas: AtlasBuilder): void {
  // Anchor (grip) near the top; the staff runs downward toward the skull at the tip joint.
  const b = bonePaint(1.25, 14, 17.6, 6);
  const { ctx } = b.p;
  const rng = artRng('caller.staff');
  const cx = b.cx;
  const shaft = new Path2D();
  shaft.moveTo(cx - 0.9, 0.6);
  for (let y = 4; y <= b.y1; y += 4) shaft.lineTo(cx - 1 + Math.sin(y * 0.7) * 0.5, y);
  shaft.lineTo(cx + 1.2 + Math.sin(b.y1 * 0.7) * 0.5, b.y1);
  for (let y = b.y1 - 4; y >= 0; y -= 4) shaft.lineTo(cx + 1 + Math.sin(y * 0.7) * 0.5, y);
  shaft.closePath();
  volume(ctx, shaft, MAT.wood, [cx - 1.2, 0, 2.4, b.y1], rng);
  // Bone bindings.
  for (const y of [b.y0 - 2, b.y0 + 3, b.y1 - 8]) volume(ctx, poly([cx - 1.6, y, cx + 1.6, y, cx + 1.6, y + 1.2, cx - 1.6, y + 1.2]), MAT.bone, [cx - 1.6, y, 3.2, 1.2]);
  // Prongs cradling the skull.
  for (const f of [-1, 1]) {
    const prong = poly([cx + f * 0.6, b.y1 - 6, cx + f * 4.6, b.y1 - 1, cx + f * 4.2, b.y1 + 4.5, cx + f * 3.2, b.y1 + 0.2, cx + f * 0.4, b.y1 - 3]);
    volume(ctx, prong, MAT.bone, [cx - 5, b.y1 - 6, 10, 10], rng);
  }
  const skull = blob([cx, b.y1 - 2.6, cx + 3, b.y1 - 1, cx + 3, b.y1 + 2.4, cx + 1.6, b.y1 + 4.4, cx - 1.6, b.y1 + 4.4, cx - 3, b.y1 + 2.4, cx - 3, b.y1 - 1]);
  volume(ctx, skull, MAT.bone, [cx - 3, b.y1 - 2.6, 6, 7], rng);
  ctx.fillStyle = '#060807';
  ctx.beginPath(); ctx.ellipse(cx - 1.2, b.y1 + 0.8, 0.9, 0.8, 0, 0, Math.PI * 2); ctx.ellipse(cx + 1.2, b.y1 + 0.8, 0.9, 0.8, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(160,240,210,0.9)';
  ctx.beginPath(); ctx.arc(cx - 1.2, b.y1 + 0.8, 0.35, 0, Math.PI * 2); ctx.arc(cx + 1.2, b.y1 + 0.8, 0.35, 0, Math.PI * 2); ctx.fill();
  addBone(atlas, 'caller.staff', b);
}

/** Register cultist and bone caller parts. */
export function paintRobed(atlas: AtlasBuilder): void {
  const rng = artRng('robed.limbs');
  for (const v of ['f', 'b'] as const) {
    addBone(atlas, `cult.skirt.${v}`, skirt('cult', v, 0.86, 20));
    addBillboard(atlas, `cult.torso.${v}`, cultTorso(v), 10, 3.5);
    addBillboard(atlas, `cult.head.${v}`, cultHead(v), 7, 9.2);
    addBone(atlas, `caller.skirt.${v}`, skirt('caller', v, 1.02, 22));
    addBillboard(atlas, `caller.torso.${v}`, callerTorso(v), 10, 3.5);
    addBillboard(atlas, `caller.head.${v}`, callerHead(v), 8, 10.6);
  }
  // Cultist sleeves: bell-shaped, charred cuffs, smouldering hands.
  {
    const b = bonePaint(0.3, 8, 2, 2);
    limb(b.p.ctx, b, 4.6, 5.6, MAT.ashRobe, rng);
    addBone(atlas, 'cult.uarm', b);
  }
  {
    const b = bonePaint(0.3, 9, 1.6, 3.4);
    const ctx = b.p.ctx;
    const sleeve = poly([b.cx - 2.8, b.y0 - 0.5, b.cx + 2.8, b.y0 - 0.5, b.cx + 3.8, b.y1 - 1, b.cx - 3.8, b.y1 - 1]);
    volume(ctx, sleeve, MAT.ashRobe, [b.cx - 3.8, b.y0, 7.6, b.y1 - b.y0], rng);
    ctx.fillStyle = 'rgba(10,8,8,0.8)'; ctx.fillRect(b.cx - 3.8, b.y1 - 2.4, 7.6, 1.4);
    const hand = ellipsePath(b.cx, b.y1 + 0.6, 1.9, 2.1);
    ctx.fillStyle = radial(ctx, b.cx, b.y1 + 0.6, 0, 2.4, [[0, '#fff0c0'], [0.4, '#ff9a3a'], [1, '#5a1a08']]);
    ctx.fill(hand);
    addBone(atlas, 'cult.farm', b);
  }
  // Caller sleeves: thin, ragged; bony hands.
  {
    const b = bonePaint(0.36, 7, 2, 2);
    limb(b.p.ctx, b, 4, 3.8, CALLER_ROBE, rng);
    addBone(atlas, 'caller.uarm', b);
  }
  {
    const b = bonePaint(0.38, 8, 1.6, 3.6);
    const ctx = b.p.ctx;
    const edge = raggedEdge(rng, b.cx + 3.4, b.cx - 3.4, b.y1 - 1, 4, 1.6);
    const sleeve = poly([b.cx - 2.2, b.y0 - 0.5, b.cx + 2.2, b.y0 - 0.5, ...edge]);
    volume(ctx, sleeve, CALLER_ROBE, [b.cx - 3.4, b.y0, 6.8, b.y1 - b.y0], rng);
    const hand = capsule(b.cx, b.y1 - 0.6, b.y1 + 2.4, 1.6, 1.2);
    volume(ctx, hand, MAT.bone, [b.cx - 1, b.y1 - 1, 2, 4]);
    addBone(atlas, 'caller.farm', b);
  }
  staff(atlas);
}
