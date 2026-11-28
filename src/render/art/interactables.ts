/**
 * Interactable painters (sprite atlas, anchored at the footprint centre on the ground; SPEC §11.2 Inc 1:
 * "urn and courtyard chest views"). Owner: stream D. Procedural art.
 *
 *  - prop.urn.whole / prop.urn.broken: the opening urn (a bone-clay ossuary urn with a lid and a crimson cord),
 *    then its shards;
 *  - prop.chest.closed / prop.chest.open: the Courtyard Reliquary (an iron-bound reliquary chest of dark wood
 *    with a gilded crest), lid shut or thrown back;
 *  - prop.chest.chains: chains and a padlock over the closed chest while it is locked (encounters 1–5).
 */
import type { AtlasBuilder } from '../paint/atlas';
import { artRng, blob, createPaint, ellipsePath, linear, poly, radial, volume, type Paint } from '../paint/canvas';
import { isoBox, shade } from './isoPaint';
import { MAT } from './kit';
import { PAL } from './palette';

const WOOD: [number, number, number] = [74, 50, 34];
const IRON: [number, number, number] = [70, 72, 78];

/** Ground point inside each canvas (design points). */
export const URN_GROUND = { x: 18, y: 40 };
export const CHEST_GROUND = { x: 32, y: 50 };

function urnWhole(): Paint {
  const p = createPaint(36, 44);
  const { ctx } = p;
  const rng = artRng('prop.urn.whole');
  const g = URN_GROUND;
  ctx.fillStyle = radial(ctx, g.x + 2, g.y - 1, 0, 14, [[0, 'rgba(0,0,0,0.5)'], [1, 'rgba(0,0,0,0)']]);
  ctx.beginPath(); ctx.ellipse(g.x + 2, g.y - 1, 14, 5, 0, 0, Math.PI * 2); ctx.fill();
  const body = blob([g.x - 5, g.y - 33, g.x + 5, g.y - 33, g.x + 12, g.y - 22, g.x + 11, g.y - 8, g.x + 6, g.y - 1, g.x - 6, g.y - 1, g.x - 11, g.y - 8, g.x - 12, g.y - 22]);
  volume(ctx, body, { ...MAT.bone, base: '#a8987a', hi: '#d8cbb0', lo: '#4e4434' }, [g.x - 12, g.y - 33, 24, 32], rng);
  // Crimson cord and a painted band of ash sigils.
  ctx.strokeStyle = PAL.crimsonLo; ctx.lineWidth = 2.4;
  ctx.beginPath(); ctx.moveTo(g.x - 11, g.y - 21); ctx.quadraticCurveTo(g.x, g.y - 17, g.x + 11, g.y - 21); ctx.stroke();
  ctx.strokeStyle = PAL.crimsonHi; ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = 'rgba(40,30,24,0.75)';
  for (let i = 0; i < 4; i++) ctx.fill(poly([g.x - 7 + i * 4.5, g.y - 13, g.x - 5.5 + i * 4.5, g.y - 9, g.x - 4 + i * 4.5, g.y - 13]));
  const lid = ellipsePath(g.x, g.y - 33, 6.5, 2.6);
  volume(ctx, lid, MAT.bone, [g.x - 6.5, g.y - 36, 13, 6]);
  const knob = ellipsePath(g.x, g.y - 37, 2.4, 2.2);
  volume(ctx, knob, MAT.bone, [g.x - 2.4, g.y - 39, 5, 4.5]);
  return p;
}

function urnBroken(): Paint {
  const p = createPaint(44, 24);
  const { ctx } = p;
  const rng = artRng('prop.urn.broken');
  const gx = 22, gy = 16;
  ctx.fillStyle = radial(ctx, gx, gy, 0, 18, [[0, 'rgba(20,16,14,0.55)'], [1, 'rgba(0,0,0,0)']]);
  ctx.beginPath(); ctx.ellipse(gx, gy, 18, 7, 0, 0, Math.PI * 2); ctx.fill();
  const base = blob([gx - 9, gy - 6, gx - 3, gy - 9, gx + 2, gy - 5, gx + 7, gy - 8, gx + 9, gy - 2, gx + 5, gy + 2, gx - 6, gy + 2, gx - 10, gy - 1]);
  volume(ctx, base, { ...MAT.bone, base: '#9a8a6e', hi: '#c8b99c', lo: '#463c2e' }, [gx - 10, gy - 9, 20, 11], rng);
  for (let i = 0; i < 7; i++) {
    const a = rng.range(0, Math.PI * 2), d = rng.range(9, 17);
    const x = gx + Math.cos(a) * d, y = gy + Math.sin(a) * d * 0.4;
    const s = rng.range(1.8, 3.6);
    const shard = poly([x - s, y, x - s * 0.2, y - s * 0.8, x + s, y - s * 0.2, x + s * 0.3, y + s * 0.5]);
    volume(ctx, shard, MAT.bone, [x - s, y - s, s * 2, s * 1.6]);
  }
  ctx.fillStyle = 'rgba(200,190,170,0.4)';
  for (let i = 0; i < 12; i++) { ctx.beginPath(); ctx.arc(gx + rng.range(-14, 14), gy + rng.range(-3, 4), rng.range(0.4, 1), 0, Math.PI * 2); ctx.fill(); }
  return p;
}

function chest(open: boolean): Paint {
  const p = createPaint(64, 62);
  const { ctx } = p;
  const rng = artRng(`prop.chest.${open ? 'open' : 'closed'}`);
  const g = CHEST_GROUND;
  ctx.fillStyle = radial(ctx, g.x + 4, g.y + 1, 0, 30, [[0, 'rgba(0,0,0,0.55)'], [1, 'rgba(0,0,0,0)']]);
  ctx.beginPath(); ctx.ellipse(g.x + 4, g.y + 1, 30, 11, 0, 0, Math.PI * 2); ctx.fill();
  const W = 1.25, D = 0.78, H = 0.5;
  // Body.
  isoBox(ctx, g.x, g.y, W, D, H, WOOD, rng);
  // Iron bands down the two faces and the corners.
  const P = (dx: number, dy: number, z: number): [number, number] => [g.x + (dx - dy) * 32, g.y + (dx + dy) * 16 - z * 32];
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = shade(IRON, 0.7);
  for (const t of [-0.32, 0.32]) {
    const a = P(t, D / 2, H), b = P(t, D / 2, 0);
    ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b); ctx.stroke();
  }
  for (const t of [-0.2, 0.2]) {
    const a = P(W / 2, t, H), b = P(W / 2, t, 0);
    ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b); ctx.stroke();
  }
  ctx.lineWidth = 1;
  ctx.strokeStyle = 'rgba(180,186,196,0.5)';
  for (const t of [-0.32, 0.32]) { const a = P(t, D / 2, H), b = P(t, D / 2, 0); ctx.beginPath(); ctx.moveTo(a[0] - 0.8, a[1]); ctx.lineTo(b[0] - 0.8, b[1]); ctx.stroke(); }
  if (!open) {
    // Domed lid over the top face.
    const L = P(-W / 2, D / 2, H), R = P(W / 2, -D / 2, H), F = P(W / 2, D / 2, H), Bk = P(-W / 2, -D / 2, H);
    const lid = new Path2D();
    lid.moveTo(...L); lid.lineTo(...F); lid.lineTo(...R);
    lid.quadraticCurveTo(R[0] - 6, R[1] - 12, Bk[0], Bk[1] - 10);
    lid.quadraticCurveTo(L[0] - 2, L[1] - 14, L[0], L[1]);
    lid.closePath();
    ctx.fillStyle = linear(ctx, L[0], Bk[1] - 12, R[0], F[1], [[0, shade(WOOD, 1.35)], [0.6, shade(WOOD, 1.0)], [1, shade(WOOD, 0.7)]]);
    ctx.fill(lid);
    ctx.strokeStyle = 'rgba(8,6,6,0.8)'; ctx.lineWidth = 0.8; ctx.stroke(lid);
    ctx.lineWidth = 2.4; ctx.strokeStyle = shade(IRON, 0.75);
    for (const t of [-0.32, 0.32]) { const a = P(t, D / 2, H), b = P(t, -D / 2, H); ctx.beginPath(); ctx.moveTo(...a); ctx.quadraticCurveTo((a[0] + b[0]) / 2 - 2, Math.min(a[1], b[1]) - 13, b[0], b[1] - 9); ctx.stroke(); }
    // Gilded crest on the front face.
    const c = P(0, D / 2, H * 0.55);
    const crest = poly([c[0], c[1] - 6, c[0] + 5, c[1] - 1, c[0], c[1] + 5, c[0] - 5, c[1] - 1]);
    volume(ctx, crest, MAT.gold, [c[0] - 5, c[1] - 6, 10, 11]);
  } else {
    // Lid thrown back, the inside lit by a faint gold glow.
    const L = P(-W / 2, D / 2, H), F = P(W / 2, D / 2, H), R = P(W / 2, -D / 2, H), Bk = P(-W / 2, -D / 2, H);
    const inside = poly([...L, ...F, ...R, ...Bk]);
    ctx.fillStyle = radial(ctx, (L[0] + R[0]) / 2, (Bk[1] + F[1]) / 2, 1, 22, [[0, 'rgba(255,214,140,0.9)'], [0.5, 'rgba(150,90,40,0.85)'], [1, 'rgba(30,18,10,0.95)']]);
    ctx.fill(inside);
    ctx.strokeStyle = 'rgba(8,6,6,0.8)'; ctx.lineWidth = 0.8; ctx.stroke(inside);
    const lid = poly([...Bk, ...R, R[0] + 2, R[1] - 20, Bk[0] + 2, Bk[1] - 24]);
    ctx.fillStyle = linear(ctx, Bk[0], Bk[1] - 24, R[0], R[1], [[0, shade(WOOD, 0.75)], [1, shade(WOOD, 0.45)]]);
    ctx.fill(lid);
    ctx.stroke(lid);
    ctx.lineWidth = 2.2; ctx.strokeStyle = shade(IRON, 0.6);
    ctx.beginPath(); ctx.moveTo(Bk[0] + 1, Bk[1] - 12); ctx.lineTo(R[0] + 1, R[1] - 10); ctx.stroke();
  }
  return p;
}

function chains(): Paint {
  const p = createPaint(64, 62);
  const { ctx } = p;
  const g = CHEST_GROUND;
  const P = (dx: number, dy: number, z: number): [number, number] => [g.x + (dx - dy) * 32, g.y + (dx + dy) * 16 - z * 32];
  const link = (x: number, y: number, rot: number): void => {
    const l = ellipsePath(x, y, 2.6, 1.6, rot);
    ctx.lineWidth = 2.2; ctx.strokeStyle = 'rgba(6,5,6,0.9)'; ctx.stroke(l);
    ctx.lineWidth = 1.1; ctx.strokeStyle = PAL.ironHi; ctx.stroke(l);
  };
  for (const [a, b] of [[P(-0.6, 0.39, 0.62), P(0.6, 0.39, 0.05)], [P(-0.6, 0.39, 0.05), P(0.6, 0.39, 0.62)]] as const) {
    const n = 9;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      link(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, Math.atan2(b[1] - a[1], b[0] - a[0]) + (i % 2 ? Math.PI / 2 : 0));
    }
  }
  const c = P(0, 0.39, 0.33);
  const lock = new Path2D();
  lock.roundRect(c[0] - 4, c[1] - 2, 8, 7, 1.5);
  volume(ctx, lock, MAT.iron, [c[0] - 4, c[1] - 2, 8, 7]);
  ctx.lineWidth = 1.6; ctx.strokeStyle = PAL.iron;
  ctx.beginPath(); ctx.arc(c[0], c[1] - 2, 2.6, Math.PI, 0); ctx.stroke();
  return p;
}

export function paintInteractables(atlas: AtlasBuilder): void {
  atlas.add('prop.urn.whole', urnWhole(), URN_GROUND.x / 36, URN_GROUND.y / 44);
  atlas.add('prop.urn.broken', urnBroken(), 0.5, 16 / 24);
  atlas.add('prop.chest.closed', chest(false), CHEST_GROUND.x / 64, CHEST_GROUND.y / 62);
  atlas.add('prop.chest.open', chest(true), CHEST_GROUND.x / 64, CHEST_GROUND.y / 62);
  atlas.add('prop.chest.chains', chains(), CHEST_GROUND.x / 64, CHEST_GROUND.y / 62);
}
