/**
 * Outer-zone painters (Canvas2D, same conventions as src/render/art: design points, key light from
 * the upper left, coursed stone, 0.7-pt dark outlines). Painted into a temporary atlas only while the
 * floor is baked (MapView), then destroyed — they cost no GPU memory at runtime.
 *
 *  outer.earth.<0-2>  dark earth tile diamonds (pebbles, grit, root threads)
 *  outer.hole.<0-2>   sunken pits where the paving collapsed
 *  outer.slabs.<0-2>  tilted broken flagstone fragments
 *  outer.roots.<0-2>  roots creeping out from under the walls
 *  outer.chain.<0-1>  lengths of rusted chain lying in the dirt
 *  outer.fog          soft fog bank (tinted and scaled at use)
 *  outer.heap.<0-3>   collapsed masonry heaps (3 = smouldering debris, embers at runtime)
 *  outer.stump.<0-2>  broken column stumps on plinths
 *  outer.ruin.<0-3>   broken wall blocks (1 tile) with jagged tops, tallest first
 */
import type { Rng } from '../../core/rng';
import { courses, isoBox, shade, tileXY, TILE_H, TILE_W } from '../art/isoPaint';
import type { AtlasBuilder } from '../paint/atlas';
import { artRng, blob, createPaint, ellipsePath, linear, poly, radial, speckle, type Paint } from '../paint/canvas';

const STONE: [number, number, number] = [80, 76, 74];
const EARTH: [number, number, number] = [50, 44, 41];

/** Heights (world units) of the broken wall variants. */
export const RUIN_HEIGHTS = [2.3, 1.7, 1.15, 0.7] as const;

function earthTile(v: number): Paint {
  const p = createPaint(TILE_W, TILE_H);
  const { ctx } = p;
  const rng = artRng(`outer.earth.${v}`);
  const corners = [...tileXY(0, 0), ...tileXY(1, 0), ...tileXY(1, 1), ...tileXY(0, 1)];
  const diamond = poly(corners.map((c, i) => (i % 2 === 0 ? 33 + (c - 33) * 1.04 : 17 + (c - 17) * 1.08)));
  ctx.fillStyle = linear(ctx, 0, 0, TILE_W, TILE_H, [[0, shade(EARTH, 1.08)], [1, shade(EARTH, 0.9)]]);
  ctx.fill(diamond);
  ctx.save();
  ctx.clip(diamond);
  // Large soft mottling so neighbouring tiles do not read as a grid.
  for (let i = 0; i < 5; i++) {
    const x = rng.range(4, 62), y = rng.range(3, 31), r = rng.range(6, 14);
    ctx.fillStyle = radial(ctx, x, y, 0, r, [[0, rng.chance(0.5) ? 'rgba(0,0,0,0.16)' : 'rgba(120,105,95,0.08)'], [1, 'rgba(0,0,0,0)']]);
    ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.5, 0, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
  speckle(ctx, diamond, rng, 70, 'rgba(0,0,0,0.3)', 0.25, 0.7, [0, 0, TILE_W, TILE_H]);
  speckle(ctx, diamond, rng, 26, 'rgba(150,135,120,0.18)', 0.25, 0.6, [0, 0, TILE_W, TILE_H]);
  // Pebbles.
  for (let i = 0; i < 6; i++) {
    const [x, y] = tileXY(rng.range(0.15, 0.85), rng.range(0.15, 0.85));
    const r = rng.range(0.8, 1.8);
    ctx.fillStyle = shade(STONE, rng.range(0.6, 0.9)); ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.6, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,240,220,0.12)'; ctx.beginPath(); ctx.ellipse(x - r * 0.3, y - r * 0.25, r * 0.5, r * 0.3, 0, 0, Math.PI * 2); ctx.fill();
  }
  if (v === 2) {
    ctx.save(); ctx.clip(diamond);
    ctx.strokeStyle = 'rgba(18,13,10,0.7)'; ctx.lineWidth = 0.7;
    let [x, y] = tileXY(0.1, rng.range(0.3, 0.7));
    ctx.beginPath(); ctx.moveTo(x, y);
    for (let i = 0; i < 6; i++) { x += rng.range(6, 10); y += rng.range(-3, 3); ctx.lineTo(x, y); }
    ctx.stroke();
    ctx.restore();
  }
  return p;
}

function hole(v: number): Paint {
  const p = createPaint(76, 40);
  const { ctx } = p;
  const rng = artRng(`outer.hole.${v}`);
  const cx = 38, cy = 20;
  const pts: number[] = [];
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2, r = rng.range(0.7, 1);
    pts.push(cx + Math.cos(a) * 26 * r, cy + Math.sin(a) * 12 * r);
  }
  const pit = blob(pts);
  ctx.fillStyle = radial(ctx, cx, cy + 2, 0, 28, [[0, 'rgba(10,8,8,0.95)'], [0.6, 'rgba(20,16,15,0.85)'], [1, 'rgba(34,28,26,0.6)']]);
  ctx.fill(pit);
  // The far rim catches a little light; the near rim is a dark lip.
  ctx.save(); ctx.clip(pit);
  ctx.fillStyle = linear(ctx, 0, cy - 12, 0, cy + 12, [[0, 'rgba(110,100,92,0.35)'], [0.35, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,0.3)']]);
  ctx.fillRect(0, 0, 76, 40);
  ctx.restore();
  // Broken paving edges tilting into the pit.
  for (let i = 0; i < 4; i++) {
    const a = rng.range(Math.PI * 0.9, Math.PI * 2.1), r = rng.range(0.75, 0.95);
    isoBox(ctx, cx + Math.cos(a) * 24 * r, cy + Math.sin(a) * 11 * r + 3, rng.range(0.18, 0.32), rng.range(0.14, 0.26), rng.range(0.05, 0.12), [STONE[0] * 0.8, STONE[1] * 0.8, STONE[2] * 0.8], rng);
  }
  speckle(ctx, pit, rng, 30, 'rgba(130,115,100,0.25)', 0.3, 0.8, [8, 6, 60, 28]);
  return p;
}

function slabs(v: number): Paint {
  const p = createPaint(76, 40);
  const { ctx } = p;
  const rng = artRng(`outer.slabs.${v}`);
  const n = 3 + v;
  for (let i = 0; i < n; i++) {
    const cx = rng.range(16, 60), cy = rng.range(10, 30);
    const w = rng.range(9, 16), h = rng.range(5, 8), tilt = rng.range(-0.25, 0.25);
    const pts: number[] = [];
    for (let k = 0; k < 5; k++) {
      const a = (k / 5) * Math.PI * 2 + rng.range(-0.3, 0.3);
      pts.push(cx + Math.cos(a) * w * rng.range(0.7, 1) + Math.sin(a) * tilt * 8, cy + Math.sin(a) * h * rng.range(0.7, 1));
    }
    const s = poly(pts);
    // Thickness under the near edge.
    ctx.save(); ctx.translate(0.6, 1.6); ctx.fillStyle = 'rgba(12,10,9,0.85)'; ctx.fill(s); ctx.restore();
    const k = rng.range(0.78, 1.02);
    ctx.fillStyle = linear(ctx, cx - w, cy - h, cx + w, cy + h, [[0, shade(STONE, 1.08 * k)], [1, shade(STONE, 0.78 * k)]]);
    ctx.fill(s);
    speckle(ctx, s, rng, 14, 'rgba(0,0,0,0.25)', 0.2, 0.6, [cx - w, cy - h, w * 2, h * 2]);
    ctx.strokeStyle = 'rgba(10,8,7,0.75)'; ctx.lineWidth = 0.6; ctx.stroke(s);
  }
  return p;
}

/** A tapering, wandering stroke (roots, rootlets). */
function tendril(ctx: CanvasRenderingContext2D, rng: Rng, x: number, y: number, ang: number, len: number, w0: number, depth: number): void {
  const steps = Math.max(4, Math.round(len / 3));
  let px = x, py = y, a = ang;
  for (let i = 0; i < steps; i++) {
    const t = i / steps;
    a += rng.range(-0.35, 0.35);
    const nx = px + Math.cos(a) * (len / steps), ny = py + Math.sin(a) * (len / steps) * 0.55;
    const w = w0 * (1 - t * 0.85);
    ctx.strokeStyle = 'rgba(22,16,12,0.95)'; ctx.lineWidth = w;
    ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(nx, ny); ctx.stroke();
    ctx.strokeStyle = 'rgba(120,96,74,0.35)'; ctx.lineWidth = Math.max(0.3, w * 0.3);
    ctx.beginPath(); ctx.moveTo(px - w * 0.15, py - w * 0.3); ctx.lineTo(nx - w * 0.15, ny - w * 0.3); ctx.stroke();
    if (depth > 0 && rng.chance(0.28)) tendril(ctx, rng, nx, ny, a + rng.range(-1.1, 1.1), len * (1 - t) * 0.5, w * 0.6, depth - 1);
    px = nx; py = ny;
  }
}

function roots(v: number): Paint {
  const p = createPaint(110, 56);
  const { ctx } = p;
  const rng = artRng(`outer.roots.${v}`);
  ctx.lineCap = 'round';
  const n = 3 + v;
  for (let i = 0; i < n; i++) {
    const x = rng.range(20, 90), y = rng.range(14, 40);
    tendril(ctx, rng, x, y, rng.range(0, Math.PI * 2), rng.range(26, 48), rng.range(1.8, 3.2), 2);
  }
  return p;
}

function chain(v: number): Paint {
  const p = createPaint(84, 36);
  const { ctx } = p;
  const rng = artRng(`outer.chain.${v}`);
  const x0 = 8, y0 = 10 + rng.range(-3, 3), x1 = 76, y1 = 24 + rng.range(-4, 4), sag = 8 + v * 4;
  const at = (t: number): [number, number] => [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t + Math.sin(t * Math.PI) * sag];
  const links = 15;
  for (let i = 0; i < links; i++) {
    const t = (i + 0.5) / links;
    const [x, y] = at(t);
    const [ax, ay] = at(Math.max(0, t - 0.02)), [bx, by] = at(Math.min(1, t + 0.02));
    const ang = Math.atan2(by - ay, bx - ax);
    ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
    // Shadow, link body, highlight; every other link seen edge-on.
    const rx = 3.1, ry = i % 2 === 0 ? 1.9 : 0.7;
    ctx.fillStyle = 'rgba(0,0,0,0.4)'; ctx.beginPath(); ctx.ellipse(0.5, 1.2, rx, ry + 0.4, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(48,42,40,1)'; ctx.lineWidth = 1.25;
    ctx.beginPath(); ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = 'rgba(150,120,95,0.45)'; ctx.lineWidth = 0.45;
    ctx.beginPath(); ctx.ellipse(0, -0.25, rx, ry, 0, Math.PI * 1.05, Math.PI * 1.75); ctx.stroke();
    ctx.restore();
  }
  // A shackle at one end.
  const [ex, ey] = at(1);
  ctx.strokeStyle = 'rgba(42,36,34,1)'; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.ellipse(ex + 2, ey, 4.2, 2.6, 0.3, 0, Math.PI * 2); ctx.stroke();
  return p;
}

function fog(): Paint {
  const p = createPaint(128, 64, 1);
  const { ctx } = p;
  ctx.save();
  ctx.scale(1, 0.5);
  ctx.fillStyle = radial(ctx, 64, 64, 0, 64, [[0, 'rgba(255,255,255,0.9)'], [0.45, 'rgba(255,255,255,0.45)'], [1, 'rgba(255,255,255,0)']]);
  ctx.fillRect(0, 0, 128, 128);
  ctx.restore();
  return p;
}

/** Collapsed masonry: a dirt mound with tumbled blocks; variant 3 smoulders (charred, glowing cracks). */
function heap(v: number): { p: Paint; ay: number } {
  const p = createPaint(96, 62);
  const { ctx } = p;
  const rng = artRng(`outer.heap.${v}`);
  const gx = 48, gy = 44;
  const mound = ellipsePath(gx, gy, 40, 15);
  ctx.fillStyle = radial(ctx, gx, gy - 2, 0, 40, [[0, v === 3 ? 'rgba(30,20,16,0.95)' : 'rgba(44,38,34,0.95)'], [0.75, 'rgba(32,27,24,0.8)'], [1, 'rgba(20,16,14,0)']]);
  ctx.fill(mound);
  speckle(ctx, mound, rng, 60, 'rgba(120,110,100,0.25)', 0.3, 0.9, [gx - 38, gy - 14, 76, 28]);
  const n = v === 2 ? 7 : 10;
  const blocks: [number, number, number, number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = rng.range(0, Math.PI * 2), r = Math.sqrt(rng.next());
    const dx = Math.cos(a) * 30 * r, dy = Math.sin(a) * 10 * r;
    const s = rng.range(0.22, 0.5) * (1.15 - r * 0.4);
    const h = rng.range(0.14, 0.34) + (1 - r) * (v === 0 ? 0.45 : 0.25);
    blocks.push([dx, dy, s, s * rng.range(0.7, 1.2), h]);
  }
  blocks.sort((a, b) => a[1] - b[1]);
  const tone = v === 3 ? 0.55 : 1;
  for (const [dx, dy, sx, sy, h] of blocks) {
    const k = rng.range(0.82, 1.05) * tone;
    isoBox(ctx, gx + dx, gy + dy, sx, sy, h, [STONE[0] * k, STONE[1] * k, STONE[2] * k], rng);
  }
  if (v === 3) {
    // Embers glowing between charred blocks.
    for (let i = 0; i < 14; i++) {
      const x = gx + rng.range(-24, 24), y = gy + rng.range(-8, 6);
      ctx.fillStyle = radial(ctx, x, y, 0, 4, [[0, 'rgba(255,170,80,0.95)'], [0.4, 'rgba(220,80,30,0.6)'], [1, 'rgba(120,30,10,0)']]);
      ctx.beginPath(); ctx.ellipse(x, y, 4, 2.2, 0, 0, Math.PI * 2); ctx.fill();
    }
  }
  return { p, ay: gy / 62 };
}

function stump(v: number): { p: Paint; ay: number } {
  const p = createPaint(70, 96);
  const { ctx } = p;
  const rng = artRng(`outer.stump.${v}`);
  const gx = 35, gy = 84;
  isoBox(ctx, gx, gy, 0.95, 0.95, 0.28, STONE, rng);
  const z0 = 0.28, z1 = [1.25, 0.85, 1.6][v];
  const r = 10.5;
  const y0 = gy - z0 * 32, y1 = gy - z1 * 32;
  // Jagged break across the top.
  const jag: number[] = [];
  for (let i = 0; i <= 6; i++) jag.push(gx - r + (i / 6) * r * 2, y1 + rng.range(-7, 3) + (i === 0 || i === 6 ? 4 : 0));
  const shaft = new Path2D();
  shaft.moveTo(jag[0], jag[1]);
  for (let i = 2; i < jag.length; i += 2) shaft.lineTo(jag[i], jag[i + 1]);
  shaft.lineTo(gx + r, y0);
  shaft.ellipse(gx, y0, r, r * 0.5, 0, 0, Math.PI, false);
  shaft.closePath();
  ctx.fillStyle = linear(ctx, gx - r, 0, gx + r, 0, [[0, shade(STONE, 0.92)], [0.3, shade(STONE, 1.14)], [0.62, shade(STONE, 0.7)], [1, shade(STONE, 0.4)]]);
  ctx.fill(shaft);
  ctx.save(); ctx.clip(shaft);
  for (let i = -3; i <= 3; i++) {
    const x = gx + i * 3;
    ctx.strokeStyle = `rgba(0,0,0,${0.18 + Math.max(0, i) * 0.04})`; ctx.lineWidth = 0.7;
    ctx.beginPath(); ctx.moveTo(x, y1 - 10); ctx.lineTo(x, y0 + 6); ctx.stroke();
  }
  // The broken face: a lighter rough band under the jagged edge.
  ctx.strokeStyle = 'rgba(190,180,165,0.35)'; ctx.lineWidth = 2.2;
  ctx.beginPath(); ctx.moveTo(jag[0], jag[1] + 1.2);
  for (let i = 2; i < jag.length; i += 2) ctx.lineTo(jag[i], jag[i + 1] + 1.2);
  ctx.stroke();
  ctx.fillStyle = linear(ctx, 0, y0 - 16, 0, y0 + 4, [[0, 'rgba(10,8,6,0)'], [1, 'rgba(10,8,6,0.5)']]);
  ctx.fillRect(0, y0 - 16, 70, 22);
  ctx.restore();
  speckle(ctx, shaft, rng, 40, 'rgba(0,0,0,0.25)', 0.3, 0.8, [gx - r, y1 - 8, r * 2, y0 - y1 + 8]);
  speckle(ctx, shaft, rng, 34, 'rgba(52,70,36,0.55)', 0.4, 1.4, [gx - r, y0 - 22, r * 2, 22]);
  ctx.strokeStyle = 'rgba(8,6,6,0.85)'; ctx.lineWidth = 0.7; ctx.stroke(shaft);
  // A fallen drum fragment beside it.
  isoBox(ctx, gx + (v === 1 ? -17 : 16), gy + 3, 0.34, 0.3, 0.2, STONE, rng);
  return { p, ay: gy / 96 };
}

/** One tile of broken wall: the courtyard wall painter's faces with a jagged, rubble-capped top. */
function ruin(v: number): { p: Paint; ay: number } {
  const hMax = RUIN_HEIGHTS[v];
  const H = Math.ceil(hMax * 32) + 8;
  const p = createPaint(TILE_W, TILE_H + H);
  const { ctx } = p;
  const rng = artRng(`outer.ruin.${v}`);
  const T = { t: [33, 1 + H], r: [65, 17 + H], b: [33, 33 + H], l: [1, 17 + H] };
  // Heights (units) at the left, back-bottom, right corners and jagged points between.
  const hl = hMax * rng.range(0.55, 1), hb = hMax * rng.range(0.7, 1), hr = hMax * rng.range(0.5, 1);
  const edge = (ax: number, ay: number, ha: number, bx: number, by: number, hb2: number): number[] => {
    const pts: number[] = [];
    const n = 5;
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const h = (ha + (hb2 - ha) * t) * (i === 0 || i === n ? 1 : rng.range(0.72, 1.06));
      pts.push(ax + (bx - ax) * t, ay + (by - ay) * t - h * 32);
    }
    return pts;
  };
  const topL = edge(T.l[0], T.l[1], hl, T.b[0], T.b[1], hb);
  const topR = edge(T.b[0], T.b[1], hb, T.r[0], T.r[1], hr);
  const reversed = (pts: number[]): number[] => {
    const out: number[] = [];
    for (let i = pts.length - 2; i >= 0; i -= 2) out.push(pts[i], pts[i + 1]);
    return out;
  };
  const left = poly([T.l[0], T.l[1], T.b[0], T.b[1], ...reversed(topL)]);
  const right = poly([T.b[0], T.b[1], T.r[0], T.r[1], ...reversed(topR)]);
  const tone = (k: number): [number, number, number] => [STONE[0] * k, STONE[1] * k, STONE[2] * k];
  const Htot = hMax * 32;
  ctx.fillStyle = linear(ctx, 0, T.l[1] - Htot, 0, T.b[1], [[0, shade(tone(1), 0.84)], [0.7, shade(tone(1), 0.6)], [1, shade(tone(1), 0.32)]]);
  ctx.fill(left);
  ctx.fillStyle = linear(ctx, 0, T.r[1] - Htot, 0, T.b[1], [[0, shade(tone(1), 0.56)], [0.7, shade(tone(1), 0.38)], [1, shade(tone(1), 0.2)]]);
  ctx.fill(right);
  courses(ctx, left, T.l[0], T.l[1] - Htot, T.b[0], T.b[1] - Htot, Htot, 8.5, 2, rng, 1);
  courses(ctx, right, T.b[0], T.b[1] - Htot, T.r[0], T.r[1] - Htot, Htot, 8.5, 2, rng, 0.6);
  for (const f of [left, right]) {
    ctx.save(); ctx.clip(f);
    ctx.fillStyle = linear(ctx, 0, T.b[1] - 16, 0, T.b[1], [[0, 'rgba(10,8,6,0)'], [1, 'rgba(10,8,6,0.6)']]);
    ctx.fillRect(0, 0, TILE_W, TILE_H + H);
    ctx.restore();
    speckle(ctx, f, rng, 30, 'rgba(52,70,36,0.5)', 0.4, 1.5, [0, T.l[1] - 20, TILE_W, 40]);
  }
  // Broken top: the rubble core between the jagged face tops and the (unseen) back edge.
  const backY = T.t[1] - Math.max(hl, hr) * 32 * 0.9;
  const cap = poly([...topL, ...topR.slice(2), T.t[0] + 12, backY + 4, T.t[0] - 10, backY + 2]);
  ctx.fillStyle = linear(ctx, 0, backY, 0, T.b[1] - hb * 32, [[0, shade(tone(1), 1.05)], [1, shade(tone(1), 0.8)]]);
  ctx.fill(cap);
  speckle(ctx, cap, rng, 40, 'rgba(0,0,0,0.35)', 0.4, 1.2, [0, backY - 4, TILE_W, 40]);
  speckle(ctx, cap, rng, 18, 'rgba(200,190,175,0.25)', 0.3, 0.9, [0, backY - 4, TILE_W, 40]);
  // Lit broken rims, dark outline.
  ctx.strokeStyle = 'rgba(255,240,220,0.3)'; ctx.lineWidth = 0.7;
  ctx.beginPath(); ctx.moveTo(topL[0], topL[1]);
  for (let i = 2; i < topL.length; i += 2) ctx.lineTo(topL[i], topL[i + 1]);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(6,5,4,0.85)'; ctx.lineWidth = 0.7;
  for (const f of [left, right, cap]) ctx.stroke(f);
  // Loose blocks on top and at the foot.
  isoBox(ctx, 33 + rng.range(-8, 8), T.b[1] - hb * 32 + 2, 0.26, 0.22, 0.16, tone(rng.range(0.85, 1)), rng);
  if (v < 3) isoBox(ctx, rng.chance(0.5) ? 12 : 54, T.b[1] - 6, 0.3, 0.26, 0.2, tone(0.9), rng);
  return { p, ay: (17 + H) / (TILE_H + H) };
}

/** Register every outer-zone texture. */
export function paintOuter(atlas: AtlasBuilder): void {
  for (let i = 0; i < 3; i++) atlas.add(`outer.earth.${i}`, earthTile(i));
  for (let i = 0; i < 3; i++) atlas.add(`outer.hole.${i}`, hole(i));
  for (let i = 0; i < 3; i++) atlas.add(`outer.slabs.${i}`, slabs(i));
  for (let i = 0; i < 3; i++) atlas.add(`outer.roots.${i}`, roots(i));
  for (let i = 0; i < 2; i++) atlas.add(`outer.chain.${i}`, chain(i));
  atlas.add('outer.fog', fog());
  for (let i = 0; i < 4; i++) { const h = heap(i); atlas.add(`outer.heap.${i}`, h.p, 0.5, h.ay); }
  for (let i = 0; i < 3; i++) { const s = stump(i); atlas.add(`outer.stump.${i}`, s.p, 0.5, s.ay); }
  for (let i = 0; i < 4; i++) { const r = ruin(i); atlas.add(`outer.ruin.${i}`, r.p, 0.5, r.ay); }
}

