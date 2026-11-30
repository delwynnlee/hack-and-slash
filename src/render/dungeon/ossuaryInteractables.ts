/**
 * Ossuary interactable painters (SPEC §11.2 Inc 2: bone portcullis door, trapdoor, ladder, stairs, chest, font, door
 * markers, the sealed Vigil gate). Owner: stream D. Procedural Canvas2D, sprite atlas, anchored at the interactable's
 * ground point (`InteractableView.pos`).
 *
 *  - `oss.door.<x|y>.<full|short>.<down|up>`: the bone portcullis in a door gap. Axis x = the wall line runs along world
 *    x (a door on an 'n' / 's' edge), y = along world y ('e' / 'w'). Back doors ('n', 'w') are full height like the
 *    back walls; camera-side doors ('s', 'e') are low like the wall stubs, so a sealed door never hides the hero.
 *    'down' = sealed (state 'locked'), 'up' = raised into the lintel (state 'open');
 *  - `oss.trapdoor.drift` (hidden: an ash drift over a faint square seam — the tell), `.shut` (revealed: an iron-banded
 *    hatch with ember light in its seams), `.open` (used: the lid thrown up over a dark shaft);
 *  - `oss.ladder` (the reliquary's way back up, its top lost in a pale shaft of light);
 *  - `oss.stairs` (a 2 × 2 stairwell going down into ember-lit dark; anchored at the centre of its 2 × 2 tiles);
 *  - `oss.chest.closed` / `.open` (the bone coffer: soot wood, rusted bands, bone ribs, a skull boss; the Courtyard
 *    Reliquary's footprint, so its chains overlay `prop.chest.chains` locks it too);
 *  - `oss.font.full` / `oss.font.dry` (the Ichor Font: a bone-white basin of glowing crimson ichor, then dry);
 *  - `oss.gate` (floor 3's sealed Vigil gate: iron doors in a carved arch, an ember seal across them);
 *  - `oss.marker.<elite|treasure|stairs|font|boss|gate|unknown>`: the door marker plaques (SPEC §7.2) shown over a door
 *    on the room side for the room beyond it.
 */
import type { Rng } from '../../core/rng';
import { isoBox, shade, TILE_H, TILE_W } from '../art/isoPaint';
import { MAT } from '../art/kit';
import { PAL } from '../art/palette';
import { WALL_FULL } from '../art/walls';
import type { AtlasBuilder } from '../paint/atlas';
import { artRng, createPaint, ellipsePath, linear, metal, poly, radial, speckle, volume, type Paint } from '../paint/canvas';
import { longBone, skull } from './ossuaryArt';

const STONE: [number, number, number] = [72, 66, 63];
const WOOD: [number, number, number] = [66, 46, 32];
const IRON: [number, number, number] = [64, 66, 72];

/** Portcullis heights (world units): back doors like the full walls, camera-side doors like the stubs (a little taller). */
export const DOOR_FULL_H = WALL_FULL;
export const DOOR_SHORT_H = 0.55;
/** Marker kinds (RoomInstance.marker). */
export const MARKERS = ['elite', 'treasure', 'stairs', 'font', 'boss', 'gate', 'unknown'] as const;

type Pt = [number, number];

/** Ground canvas point of a world offset (dx, dy) from G, lifted by z units. */
const iso = (G: Pt, dx: number, dy: number, z = 0): Pt => [G[0] + (dx - dy) * 32, G[1] + (dx + dy) * 16 - z * 32];

// ───────────────────────────── doors ─────────────────────────────

function door(axis: 'x' | 'y', full: boolean, down: boolean): { p: Paint; ax: number; ay: number } {
  const H = (full ? DOOR_FULL_H : DOOR_SHORT_H) * 32;
  const p = createPaint(76, H + 46);
  const { ctx } = p;
  const rng = artRng(`oss.door.${axis}.${full ? 'full' : 'short'}.${down ? 'down' : 'up'}`);
  const G: Pt = [38, H + 26];
  const along = (t: number, z = 0): Pt => (axis === 'x' ? iso(G, t, 0, z) : iso(G, 0, t, z));
  const A = along(-1), B = along(1);
  // Lintel beam (full doors) or an iron sill (short doors).
  if (full) {
    const L0 = along(-1.08, H / 32), L1 = along(1.08, H / 32);
    const beam = poly([L0[0], L0[1] - 7, L1[0], L1[1] - 7, L1[0], L1[1] + 2, L0[0], L0[1] + 2]);
    ctx.fillStyle = linear(ctx, 0, Math.min(L0[1], L1[1]) - 7, 0, Math.max(L0[1], L1[1]) + 2, [[0, shade(STONE, 1.2)], [1, shade(STONE, 0.55)]]);
    ctx.fill(beam);
    ctx.strokeStyle = PAL.outline; ctx.lineWidth = 0.7; ctx.stroke(beam);
    skull(ctx, (L0[0] + L1[0]) / 2, (L0[1] + L1[1]) / 2 - 3, 3, rng);
  }
  const n = 7;
  const drop = down ? H - 2 : H * 0.28;
  for (let i = 0; i < n; i++) {
    const t = -0.86 + (1.72 * i) / (n - 1);
    const top = along(t, H / 32 - (full ? 0.06 : 0)), bot: Pt = [top[0], top[1] + drop];
    longBone(ctx, top[0], top[1] - 1, bot[0], bot[1] - 2, full ? 2.6 : 2.2, rng, 0.92);
    // Sharpened bone tip.
    ctx.fillStyle = shade([207, 196, 168], 0.85);
    ctx.beginPath(); ctx.moveTo(bot[0] - 1.4, bot[1] - 2); ctx.lineTo(bot[0] + 1.4, bot[1] - 2); ctx.lineTo(bot[0], bot[1] + 2.4); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(8,6,6,0.7)'; ctx.lineWidth = 0.4; ctx.stroke();
  }
  // Iron lashings across the bars.
  const bands = full ? (down ? [0.32, 0.68] : [0.82]) : down ? [0.5] : [];
  for (const k of bands) {
    const z = H / 32 - (drop / 32) * k;
    const a = along(-0.95, z), b = along(0.95, z);
    ctx.lineWidth = 2.2; ctx.strokeStyle = shade(IRON, 0.55);
    ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b); ctx.stroke();
    ctx.lineWidth = 0.7; ctx.strokeStyle = 'rgba(190,196,206,0.45)';
    ctx.beginPath(); ctx.moveTo(a[0], a[1] - 0.8); ctx.lineTo(b[0], b[1] - 0.8); ctx.stroke();
  }
  if (!full && !down) {
    // Raised low portcullis: only its iron sill shows in the floor.
    ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(10,8,8,0.85)';
    ctx.beginPath(); ctx.moveTo(...A); ctx.lineTo(...B); ctx.stroke();
    ctx.lineWidth = 0.6; ctx.strokeStyle = 'rgba(180,186,196,0.4)';
    ctx.beginPath(); ctx.moveTo(A[0], A[1] - 1); ctx.lineTo(B[0], B[1] - 1); ctx.stroke();
  }
  return { p, ax: G[0] / p.w, ay: G[1] / p.h };
}

// ───────────────────────────── trapdoor, ladder, stairs ─────────────────────────────

function hatch(ctx: CanvasRenderingContext2D, G: Pt, s: number, rng: Rng): Path2D {
  const c = [iso(G, -s, -s), iso(G, s, -s), iso(G, s, s), iso(G, -s, s)];
  const lid = poly(c.flat());
  ctx.fillStyle = linear(ctx, c[3][0], c[0][1], c[1][0], c[2][1], [[0, shade(WOOD, 1.2)], [1, shade(WOOD, 0.7)]]);
  ctx.fill(lid);
  ctx.save(); ctx.clip(lid);
  ctx.strokeStyle = 'rgba(16,10,6,0.85)'; ctx.lineWidth = 0.6;
  for (let k = 1; k < 5; k++) { const a = iso(G, -s + (2 * s * k) / 5, -s), b = iso(G, -s + (2 * s * k) / 5, s); ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b); ctx.stroke(); }
  speckle(ctx, lid, rng, 30, 'rgba(0,0,0,0.3)', 0.3, 0.8, [G[0] - 40, G[1] - 20, 80, 40]);
  ctx.restore();
  ctx.lineWidth = 2.2; ctx.strokeStyle = shade(IRON, 0.6);
  for (const t of [-s * 0.55, s * 0.55]) { const a = iso(G, -s, t), b = iso(G, s, t); ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b); ctx.stroke(); }
  return lid;
}

function trapdoor(kind: 'drift' | 'shut' | 'open'): Paint {
  const p = createPaint(84, 64);
  const { ctx } = p;
  const rng = artRng(`oss.trapdoor.${kind}`);
  const G: Pt = [42, 40];
  const s = 0.55;
  if (kind === 'drift') {
    // A loose ash drift; under it, barely, the square seam of a hatch.
    ctx.strokeStyle = 'rgba(20,16,14,0.35)'; ctx.lineWidth = 0.7;
    ctx.stroke(poly([iso(G, -s, -s), iso(G, s, -s), iso(G, s, s), iso(G, -s, s)].flat()));
    for (let k = 0; k < 22; k++) {
      const a = rng.range(0, Math.PI * 2), d = Math.sqrt(rng.next()) * 26;
      const x = G[0] + Math.cos(a) * d, y = G[1] + Math.sin(a) * d * 0.5, r = rng.range(4, 9);
      ctx.fillStyle = radial(ctx, x, y, 0, r, [[0, `rgba(${Math.round(rng.range(140, 170))},${Math.round(rng.range(132, 158))},${Math.round(rng.range(122, 146))},${rng.range(0.16, 0.32)})`], [1, 'rgba(0,0,0,0)']]);
      ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.5, 0, 0, Math.PI * 2); ctx.fill();
    }
    for (let k = 0; k < 40; k++) { ctx.fillStyle = `rgba(190,182,170,${rng.range(0.2, 0.5)})`; ctx.fillRect(G[0] + rng.range(-24, 24), G[1] + rng.range(-10, 10), 0.6, 0.6); }
    return p;
  }
  // The stone rim around the hatch.
  const R = [iso(G, -s - 0.12, -s - 0.12), iso(G, s + 0.12, -s - 0.12), iso(G, s + 0.12, s + 0.12), iso(G, -s - 0.12, s + 0.12)];
  const rim = poly(R.flat());
  ctx.fillStyle = shade(STONE, 0.8); ctx.fill(rim);
  ctx.strokeStyle = PAL.outline; ctx.lineWidth = 0.7; ctx.stroke(rim);
  if (kind === 'shut') {
    // Ember light leaking through the seams, then the lid, its ring.
    ctx.fillStyle = radial(ctx, G[0], G[1], 0, 34, [[0, 'rgba(255,122,42,0.45)'], [1, 'rgba(255,122,42,0)']]);
    ctx.fill(rim);
    const lid = hatch(ctx, G, s - 0.03, rng);
    ctx.strokeStyle = 'rgba(255,150,70,0.75)'; ctx.lineWidth = 0.8; ctx.stroke(lid);
    const r = iso(G, s * 0.3, 0);
    ctx.lineWidth = 1.6; ctx.strokeStyle = PAL.ironHi;
    ctx.beginPath(); ctx.ellipse(r[0], r[1], 4, 2, 0, 0, Math.PI * 2); ctx.stroke();
    return p;
  }
  // Open: a dark shaft, the lid thrown up against the back edge, a ladder's top rungs.
  const hole = poly([iso(G, -s, -s), iso(G, s, -s), iso(G, s, s), iso(G, -s, s)].flat());
  ctx.fillStyle = radial(ctx, G[0], G[1] + 2, 0, 30, [[0, '#050404'], [0.7, '#120d0b'], [1, '#2a201c']]);
  ctx.fill(hole);
  ctx.strokeStyle = 'rgba(160,120,80,0.8)'; ctx.lineWidth = 1.4;
  for (const t of [-0.22, 0.22]) { const a = iso(G, t, -s + 0.05), b = iso(G, t, s * 0.4); ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(b[0], b[1] + 6); ctx.stroke(); }
  const back0 = iso(G, -s, -s), back1 = iso(G, s, -s);
  const lid = poly([back0[0], back0[1], back1[0], back1[1], back1[0], back1[1] - 2 * s * 32 * 0.9, back0[0], back0[1] - 2 * s * 32 * 0.9]);
  ctx.fillStyle = linear(ctx, 0, back0[1] - 34, 0, back0[1], [[0, shade(WOOD, 1.1)], [1, shade(WOOD, 0.6)]]);
  ctx.fill(lid);
  ctx.strokeStyle = PAL.outline; ctx.lineWidth = 0.7; ctx.stroke(lid);
  ctx.lineWidth = 2; ctx.strokeStyle = shade(IRON, 0.6);
  for (const k of [0.3, 0.7]) { ctx.beginPath(); ctx.moveTo(back0[0], back0[1] - 32 * k); ctx.lineTo(back1[0], back1[1] - 32 * k); ctx.stroke(); }
  return p;
}

function ladder(): Paint {
  const H = 2.7 * 32;
  const p = createPaint(56, H + 26);
  const { ctx } = p;
  const rng = artRng('oss.ladder');
  const G: Pt = [28, H + 18];
  // A pale shaft of light from the open trapdoor above.
  ctx.fillStyle = linear(ctx, 0, 0, 0, G[1], [[0, 'rgba(200,210,230,0.55)'], [0.6, 'rgba(160,170,190,0.18)'], [1, 'rgba(160,170,190,0)']]);
  ctx.beginPath(); ctx.moveTo(G[0] - 14, 0); ctx.lineTo(G[0] + 14, 0); ctx.lineTo(G[0] + 24, G[1]); ctx.lineTo(G[0] - 24, G[1]); ctx.closePath(); ctx.fill();
  ctx.fillStyle = radial(ctx, G[0], G[1], 0, 22, [[0, 'rgba(0,0,0,0.45)'], [1, 'rgba(0,0,0,0)']]);
  ctx.beginPath(); ctx.ellipse(G[0], G[1], 22, 9, 0, 0, Math.PI * 2); ctx.fill();
  const rails: [Pt, Pt][] = [[[G[0] - 9, G[1]], [G[0] - 6, 6]], [[G[0] + 9, G[1] + 2], [G[0] + 7, 8]]];
  for (const [a, b] of rails) {
    const r = poly([a[0] - 1.6, a[1], b[0] - 1.4, b[1], b[0] + 1.4, b[1], a[0] + 1.6, a[1]]);
    volume(ctx, r, { ...MAT.wood, line: 'rgba(8,6,6,0.8)', lineWidth: 0.5 }, [Math.min(a[0], b[0]) - 2, b[1], 4, a[1] - b[1]], rng);
  }
  for (let k = 1; k < 9; k++) {
    const t = k / 9;
    const y0 = G[1] + (6 - G[1]) * t;
    ctx.strokeStyle = shade([90, 64, 44], 1 - t * 0.3); ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(G[0] - 9 + 3 * t, y0); ctx.lineTo(G[0] + 9 - 2 * t, y0 + 2 - 0.4 * t); ctx.stroke();
  }
  // The top fades into the light.
  ctx.globalCompositeOperation = 'destination-out';
  ctx.fillStyle = linear(ctx, 0, 0, 0, 30, [[0, 'rgba(0,0,0,0.85)'], [1, 'rgba(0,0,0,0)']]);
  ctx.fillRect(0, 0, p.w, 30);
  ctx.globalCompositeOperation = 'source-over';
  return p;
}

function stairs(): Paint {
  const p = createPaint(TILE_W * 2 + 4, TILE_H * 2 + 40);
  const { ctx } = p;
  const rng = artRng('oss.stairs');
  const G: Pt = [p.w / 2, TILE_H + 2];
  const s = 0.95;
  // The rim of the 2 × 2 stairwell.
  const rim = poly([iso(G, -1, -1), iso(G, 1, -1), iso(G, 1, 1), iso(G, -1, 1)].flat());
  ctx.fillStyle = shade(STONE, 0.85); ctx.fill(rim);
  speckle(ctx, rim, rng, 40, 'rgba(0,0,0,0.3)', 0.3, 0.8, [0, 0, p.w, p.h]);
  const hole = poly([iso(G, -s, -s), iso(G, s, -s), iso(G, s, s), iso(G, -s, s)].flat());
  ctx.save(); ctx.clip(hole);
  // Steps descending toward the back (−y), darker with depth, an ember glow far below.
  ctx.fillStyle = '#060505'; ctx.fillRect(0, 0, p.w, p.h);
  const steps = 7;
  for (let k = steps - 1; k >= 0; k--) {
    const y0 = s - (2 * s * k) / steps, y1 = s - (2 * s * (k + 1)) / steps;
    const drop = k * 6;
    const q = [iso(G, -s, y0), iso(G, s, y0), iso(G, s, y1), iso(G, -s, y1)].map(([x, y]) => [x, y + drop] as Pt);
    const tread = poly(q.flat());
    const lit = 1 - k / steps;
    ctx.fillStyle = shade(STONE, 0.25 + 0.75 * lit); ctx.fill(tread);
    ctx.strokeStyle = `rgba(0,0,0,${0.5 + 0.3 * (1 - lit)})`; ctx.lineWidth = 0.7; ctx.stroke(tread);
    const riser = poly([q[3][0], q[3][1], q[0][0], q[0][1], q[0][0], q[0][1] + 6, q[3][0], q[3][1] + 6]);
    ctx.fillStyle = shade(STONE, 0.15 + 0.4 * lit); ctx.fill(riser);
  }
  const far = iso(G, 0, -s);
  ctx.fillStyle = radial(ctx, far[0], far[1] + 40, 0, 34, [[0, 'rgba(255,122,42,0.4)'], [1, 'rgba(255,122,42,0)']]);
  ctx.fillRect(0, 0, p.w, p.h);
  ctx.restore();
  ctx.strokeStyle = PAL.outline; ctx.lineWidth = 0.8; ctx.stroke(hole); ctx.stroke(rim);
  ctx.strokeStyle = 'rgba(255,236,210,0.2)'; ctx.lineWidth = 0.6;
  ctx.beginPath(); ctx.moveTo(...iso(G, -1, 1)); ctx.lineTo(...iso(G, -1, -1)); ctx.lineTo(...iso(G, 1, -1)); ctx.stroke();
  return p;
}

// ───────────────────────────── font, gate ─────────────────────────────

function font(full: boolean): Paint {
  const p = createPaint(56, 62);
  const { ctx } = p;
  const rng = artRng(`oss.font.${full ? 'full' : 'dry'}`);
  const gx = 28, gy = 52;
  ctx.fillStyle = radial(ctx, gx + 3, gy, 0, 22, [[0, 'rgba(0,0,0,0.5)'], [1, 'rgba(0,0,0,0)']]);
  ctx.beginPath(); ctx.ellipse(gx + 3, gy, 22, 8, 0, 0, Math.PI * 2); ctx.fill();
  isoBox(ctx, gx, gy, 0.62, 0.62, 0.12, [STONE[0] * 0.85, STONE[1] * 0.85, STONE[2] * 0.85], rng);
  isoBox(ctx, gx, gy - 4, 0.34, 0.34, 0.62, STONE, rng);
  // The basin: a bowl of bone-white stone.
  const by = gy - 4 - 0.62 * 32;
  const bowl = new Path2D();
  bowl.ellipse(gx, by, 19, 8, 0, 0, Math.PI, false);
  bowl.quadraticCurveTo(gx - 14, by + 13, gx, by + 13.5);
  bowl.quadraticCurveTo(gx + 14, by + 13, gx + 19, by);
  bowl.closePath();
  volume(ctx, bowl, { ...MAT.bone, base: '#a89c84', hi: '#d8ccb2', lo: '#4e4436' }, [gx - 19, by, 38, 14], rng);
  const rim = ellipsePath(gx, by, 19, 8);
  ctx.fillStyle = shade([168, 156, 132], 1.05); ctx.fill(rim);
  const pool = ellipsePath(gx, by + 0.6, 15.5, 6.2);
  if (full) {
    ctx.fillStyle = radial(ctx, gx - 3, by - 1, 0, 16, [[0, '#ffd0a0'], [0.3, '#e0402a'], [0.75, '#8a1416'], [1, '#3a0709']]);
    ctx.fill(pool);
    ctx.strokeStyle = 'rgba(255,200,160,0.5)'; ctx.lineWidth = 0.6;
    ctx.beginPath(); ctx.ellipse(gx - 2, by, 8, 3, 0, Math.PI * 1.1, Math.PI * 1.7); ctx.stroke();
  } else {
    ctx.fillStyle = radial(ctx, gx, by + 1, 0, 16, [[0, '#2a1412'], [1, '#160c0b']]);
    ctx.fill(pool);
    speckle(ctx, pool, rng, 20, 'rgba(90,30,24,0.6)', 0.4, 1.2, [gx - 16, by - 6, 32, 13]);
  }
  ctx.strokeStyle = PAL.outline; ctx.lineWidth = 0.7; ctx.stroke(rim);
  for (const dx of [-12, 12]) skull(ctx, gx + dx, by + 6, 2.6, rng);
  return p;
}

function gate(): Paint {
  const H = 2.8 * 32;
  const p = createPaint(110, H + 52);
  const { ctx } = p;
  const rng = artRng('oss.gate');
  const G: Pt = [55, H + 34];
  const along = (t: number, z = 0): Pt => iso(G, t, 0, z);
  // Two pillars and a carved arch along world x.
  for (const t of [-1.2, 1.2]) isoBox(ctx, ...along(t), 0.42, 0.42, H / 32, STONE, rng);
  const a0 = along(-1, H / 32 - 0.1), a1 = along(1, H / 32 - 0.1);
  const arch = new Path2D();
  arch.moveTo(a0[0], a0[1] + 4); arch.quadraticCurveTo((a0[0] + a1[0]) / 2, (a0[1] + a1[1]) / 2 - 22, a1[0], a1[1] + 4);
  arch.lineTo(a1[0], a1[1] - 8); arch.quadraticCurveTo((a0[0] + a1[0]) / 2, (a0[1] + a1[1]) / 2 - 34, a0[0], a0[1] - 8); arch.closePath();
  volume(ctx, arch, { base: shade(STONE, 1), hi: shade(STONE, 1.35), lo: shade(STONE, 0.5), rim: PAL.rimCool, rimAlpha: 0.25, grain: 4 }, [a0[0], a0[1] - 40, a1[0] - a0[0], 50], rng);
  // The iron doors, shut.
  const d0 = along(-1, 0), d1 = along(1, 0), t0 = along(-1, H / 32 - 0.15), t1 = along(1, H / 32 - 0.15);
  const doors = poly([d0[0], d0[1], d1[0], d1[1], t1[0], t1[1], t0[0], t0[1]]);
  metal(ctx, doors, [d0[0], t0[1], d1[0] - d0[0], d1[1] - t0[1]], PAL.blackLo, PAL.black, PAL.blackHi);
  ctx.strokeStyle = PAL.outline; ctx.lineWidth = 0.8; ctx.stroke(doors);
  const m0 = along(0, 0), m1 = along(0, H / 32 - 0.15);
  ctx.strokeStyle = 'rgba(0,0,0,0.85)'; ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.moveTo(...m0); ctx.lineTo(...m1); ctx.stroke();
  ctx.lineWidth = 1.8; ctx.strokeStyle = shade(IRON, 0.8);
  for (const k of [0.25, 0.55, 0.85]) { const a = along(-0.98, (H / 32) * k), b = along(0.98, (H / 32) * k); ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b); ctx.stroke(); }
  // The ember seal: a burning ring and bar across the seam.
  const c = along(0, H / 64);
  ctx.fillStyle = radial(ctx, c[0], c[1], 0, 26, [[0, 'rgba(255,140,60,0.55)'], [1, 'rgba(255,122,42,0)']]);
  ctx.beginPath(); ctx.ellipse(c[0], c[1], 26, 26, 0, 0, Math.PI * 2); ctx.fill();
  for (const [w, col] of [[3.4, '#2a0a04'], [1.8, '#ff7a2a'], [0.7, '#ffd08a']] as const) {
    ctx.strokeStyle = col; ctx.lineWidth = w;
    ctx.beginPath(); ctx.ellipse(c[0], c[1], 9, 10, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(c[0] - 14, c[1] - 6); ctx.lineTo(c[0] + 14, c[1] + 6); ctx.stroke();
  }
  skull(ctx, (a0[0] + a1[0]) / 2, (a0[1] + a1[1]) / 2 - 20, 4.2, rng);
  return p;
}

// ───────────────────────────── markers ─────────────────────────────

function marker(kind: typeof MARKERS[number]): Paint {
  const p = createPaint(26, 26);
  const { ctx } = p;
  const rng = artRng(`oss.marker.${kind}`);
  const cx = 13, cy = 13;
  const disc = ellipsePath(cx, cy, 11, 11);
  ctx.fillStyle = radial(ctx, cx - 3, cy - 3, 0, 13, [[0, '#3a3532'], [1, '#121011']]);
  ctx.fill(disc);
  ctx.lineWidth = 1.6; ctx.strokeStyle = kind === 'elite' || kind === 'boss' ? '#8a1c18' : kind === 'treasure' ? '#a9802f' : '#6e6660'; ctx.stroke(disc);
  ctx.lineWidth = 0.6; ctx.strokeStyle = PAL.outline; ctx.stroke(ellipsePath(cx, cy, 12, 12));
  const bone = '#e8e0cc';
  ctx.fillStyle = bone; ctx.strokeStyle = bone;
  switch (kind) {
    case 'elite': skull(ctx, cx, cy - 1.5, 5, rng); break;
    case 'treasure': {
      const body = poly([cx - 6, cy - 1, cx + 6, cy - 1, cx + 6, cy + 5, cx - 6, cy + 5]);
      ctx.fill(body);
      ctx.beginPath(); ctx.moveTo(cx - 6, cy - 1); ctx.quadraticCurveTo(cx, cy - 8, cx + 6, cy - 1); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#a9802f'; ctx.fillRect(cx - 1, cy - 1, 2, 3);
      break;
    }
    case 'stairs': for (let k = 0; k < 3; k++) ctx.fillRect(cx - 6 + k * 4, cy - 5 + k * 3.5, 12 - k * 4, 2.2); ctx.fillRect(cx - 6, cy + 5, 12, 1.6); break;
    case 'font': {
      ctx.fillStyle = '#d23a2a';
      ctx.beginPath(); ctx.moveTo(cx, cy - 7); ctx.quadraticCurveTo(cx + 6, cy + 1, cx, cy + 6); ctx.quadraticCurveTo(cx - 6, cy + 1, cx, cy - 7); ctx.fill();
      ctx.fillStyle = '#ffd0a0'; ctx.beginPath(); ctx.ellipse(cx - 1.4, cy + 1, 1.2, 2, 0, 0, Math.PI * 2); ctx.fill();
      break;
    }
    case 'boss': ctx.fill(poly([cx - 7, cy + 4, cx - 7, cy - 4, cx - 3.5, cy - 1, cx, cy - 6, cx + 3.5, cy - 1, cx + 7, cy - 4, cx + 7, cy + 4])); break;
    case 'gate': {
      ctx.strokeStyle = '#ff7a2a'; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.ellipse(cx, cy, 5.5, 5.5, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(cx - 7, cy - 3); ctx.lineTo(cx + 7, cy + 3); ctx.stroke();
      break;
    }
    default: {
      ctx.lineWidth = 2.2; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(cx, cy - 2.6, 3.6, Math.PI * 1.05, Math.PI * 0.45); ctx.lineTo(cx, cy + 2.6); ctx.stroke();
      ctx.beginPath(); ctx.arc(cx, cy + 6, 1.3, 0, Math.PI * 2); ctx.fill();
    }
  }
  return p;
}

// ───────────────────────────── chest (bone coffer) ─────────────────────────────

/** The coffer's canvas and ground point: the same as the Courtyard Reliquary's, so its chains overlay fits it. */
export const OSS_CHEST = { w: 64, h: 62, gx: 32, gy: 50 } as const;
const SOOT_WOOD: [number, number, number] = [52, 40, 35];
const RUST: [number, number, number] = [107, 58, 34];

/**
 * `oss.chest.closed` / `.open`: an Ossuary reliquary coffer — soot-black wood bound in rusted iron, a bone rib laid over
 * each lid strap and a skull boss on the front (the Courtyard Reliquary has a gilded crest); open, the lid stands back
 * over an ember-gold glow. Same footprint as the Reliquary (1.25 × 0.78 u), so `prop.chest.chains` locks it too.
 */
function ossChest(open: boolean): Paint {
  const p = createPaint(OSS_CHEST.w, OSS_CHEST.h);
  const { ctx } = p;
  const rng = artRng(`oss.chest.${open ? 'open' : 'closed'}`);
  const G: Pt = [OSS_CHEST.gx, OSS_CHEST.gy];
  ctx.fillStyle = radial(ctx, G[0] + 4, G[1] + 1, 0, 30, [[0, 'rgba(0,0,0,0.6)'], [1, 'rgba(0,0,0,0)']]);
  ctx.beginPath(); ctx.ellipse(G[0] + 4, G[1] + 1, 30, 11, 0, 0, Math.PI * 2); ctx.fill();
  const W = 1.25, D = 0.78, H = 0.5;
  isoBox(ctx, G[0], G[1], W, D, H, SOOT_WOOD, rng);
  // Plank seams and ash on the two visible faces.
  ctx.strokeStyle = 'rgba(10,7,6,0.55)'; ctx.lineWidth = 0.6;
  for (const z of [0.17, 0.34]) {
    const a = iso(G, -W / 2, D / 2, z), b = iso(G, W / 2, D / 2, z), c = iso(G, W / 2, -D / 2, z);
    ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b); ctx.lineTo(...c); ctx.stroke();
  }
  const fa = iso(G, -W / 2, D / 2, H), fb = iso(G, W / 2, D / 2, 0);
  speckle(ctx, poly([...fa, ...iso(G, W / 2, D / 2, H), ...fb, ...iso(G, -W / 2, D / 2, 0)]), rng, 14, 'rgba(150,138,124,0.35)', 0.3, 0.9, [fa[0], fa[1], fb[0] - fa[0], fb[1] - fa[1]]);
  // Rusted bands down both faces, a lit edge on each.
  ctx.lineWidth = 2.6; ctx.strokeStyle = shade(RUST, 0.8);
  const bands: [Pt, Pt][] = [
    ...[-0.34, 0.34].map((t) => [iso(G, t, D / 2, H), iso(G, t, D / 2, 0)] as [Pt, Pt]),
    ...[-0.22, 0.22].map((t) => [iso(G, W / 2, t, H), iso(G, W / 2, t, 0)] as [Pt, Pt]),
  ];
  for (const [a, b] of bands) { ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b); ctx.stroke(); }
  ctx.lineWidth = 0.8; ctx.strokeStyle = 'rgba(214,140,90,0.45)';
  for (const [a, b] of bands) { ctx.beginPath(); ctx.moveTo(a[0] - 0.9, a[1]); ctx.lineTo(b[0] - 0.9, b[1]); ctx.stroke(); }
  const L = iso(G, -W / 2, D / 2, H), F = iso(G, W / 2, D / 2, H), R = iso(G, W / 2, -D / 2, H), Bk = iso(G, -W / 2, -D / 2, H);
  if (!open) {
    // Shallow coffin-lid ridge over the top face.
    const lid = new Path2D();
    lid.moveTo(...L); lid.lineTo(...F); lid.lineTo(...R);
    lid.quadraticCurveTo(R[0] - 5, R[1] - 9, Bk[0], Bk[1] - 7);
    lid.quadraticCurveTo(L[0] - 2, L[1] - 10, L[0], L[1]);
    lid.closePath();
    ctx.fillStyle = linear(ctx, L[0], Bk[1] - 9, R[0], F[1], [[0, shade(SOOT_WOOD, 1.4)], [0.6, shade(SOOT_WOOD, 1.0)], [1, shade(SOOT_WOOD, 0.7)]]);
    ctx.fill(lid);
    ctx.strokeStyle = 'rgba(8,6,6,0.85)'; ctx.lineWidth = 0.8; ctx.stroke(lid);
    // A bone rib along each lid strap.
    for (const t of [-0.34, 0.34]) {
      const a = iso(G, t, D / 2, H), b = iso(G, t, -D / 2, H);
      longBone(ctx, a[0], a[1] - 1, b[0], b[1] - 7, 2.2, rng, 0.9);
    }
    // Skull boss on the front face.
    const c = iso(G, 0, D / 2, H * 0.55);
    skull(ctx, c[0], c[1] - 1, 4.2, rng);
  } else {
    const inside = poly([...L, ...F, ...R, ...Bk]);
    ctx.fillStyle = radial(ctx, (L[0] + R[0]) / 2, (Bk[1] + F[1]) / 2, 1, 22, [[0, 'rgba(255,196,120,0.92)'], [0.45, 'rgba(190,84,34,0.85)'], [1, 'rgba(26,14,10,0.95)']]);
    ctx.fill(inside);
    ctx.strokeStyle = 'rgba(8,6,6,0.8)'; ctx.lineWidth = 0.8; ctx.stroke(inside);
    const lid = poly([...Bk, ...R, R[0] + 2, R[1] - 20, Bk[0] + 2, Bk[1] - 24]);
    ctx.fillStyle = linear(ctx, Bk[0], Bk[1] - 24, R[0], R[1], [[0, shade(SOOT_WOOD, 0.8)], [1, shade(SOOT_WOOD, 0.45)]]);
    ctx.fill(lid);
    ctx.stroke(lid);
    longBone(ctx, Bk[0] + 3, Bk[1] - 13, R[0] + 1, R[1] - 11, 2.2, rng, 0.8);
    const c = iso(G, 0, D / 2, H * 0.55);
    skull(ctx, c[0], c[1] - 1, 4.2, rng);
  }
  return p;
}

export function paintOssuaryInteractables(atlas: AtlasBuilder): void {
  atlas.add('oss.chest.closed', ossChest(false), OSS_CHEST.gx / OSS_CHEST.w, OSS_CHEST.gy / OSS_CHEST.h);
  atlas.add('oss.chest.open', ossChest(true), OSS_CHEST.gx / OSS_CHEST.w, OSS_CHEST.gy / OSS_CHEST.h);
  for (const axis of ['x', 'y'] as const) for (const full of [true, false]) for (const down of [true, false]) {
    const d = door(axis, full, down);
    atlas.add(`oss.door.${axis}.${full ? 'full' : 'short'}.${down ? 'down' : 'up'}`, d.p, d.ax, d.ay);
  }
  for (const k of ['drift', 'shut', 'open'] as const) atlas.add(`oss.trapdoor.${k}`, trapdoor(k), 42 / 84, 40 / 64);
  const l = ladder();
  atlas.add('oss.ladder', l, 28 / l.w, (2.7 * 32 + 18) / l.h);
  const st = stairs();
  atlas.add('oss.stairs', st, 0.5, (TILE_H + 2) / st.h);
  atlas.add('oss.font.full', font(true), 28 / 56, 52 / 62);
  atlas.add('oss.font.dry', font(false), 28 / 56, 52 / 62);
  const g = gate();
  atlas.add('oss.gate', g, 55 / g.w, (2.8 * 32 + 34) / g.h);
  for (const m of MARKERS) atlas.add(`oss.marker.${m}`, marker(m), 0.5, 0.5);
}
