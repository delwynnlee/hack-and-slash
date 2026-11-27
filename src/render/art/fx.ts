/**
 * Effect textures: particles, decals, rings, light falloff, markers and projectile bodies.
 * All live on one atlas page so a ParticleContainer can draw every particle in one call.
 * White textures are tinted at runtime; decals and debris are painted in final colour.
 */
import type { AtlasBuilder } from '../paint/atlas';
import { artRng, blob, createPaint, linear, poly, radial, rgba, volume, type Paint } from '../paint/canvas';
import { MAT } from './kit';

function radialTex(size: number, stops: readonly (readonly [number, string])[]): Paint {
  const p = createPaint(size, size);
  const c = size / 2;
  p.ctx.fillStyle = radial(p.ctx, c, c, 0, c, stops);
  p.ctx.fillRect(0, 0, size, size);
  return p;
}

function puff(label: string, size: number, lumps: number, alpha: number, warm: boolean): Paint {
  const p = createPaint(size, size);
  const { ctx } = p;
  const rng = artRng(label);
  const c = size / 2;
  for (let i = 0; i < lumps; i++) {
    const a = rng.next() * Math.PI * 2;
    const d = rng.range(0, c * 0.42);
    const r = rng.range(c * 0.3, c * 0.58);
    const x = c + Math.cos(a) * d, y = c + Math.sin(a) * d;
    const v = warm ? `rgba(255,${Math.round(rng.range(230, 250))},${Math.round(rng.range(205, 230))},` : `rgba(255,255,255,`;
    ctx.fillStyle = radial(ctx, x, y, 0, r, [[0, `${v}${alpha})`], [0.6, `${v}${alpha * 0.45})`], [1, `${v}0)`]]);
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
  }
  return p;
}

function ringTex(size: number, inner: number, outer: number, soft: number): Paint {
  const p = createPaint(size, size);
  const c = size / 2;
  const s = (r: number): number => Math.max(0, Math.min(1, r / c));
  p.ctx.fillStyle = radial(p.ctx, c, c, 0, c, [
    [0, 'rgba(255,255,255,0)'], [s(inner - soft), 'rgba(255,255,255,0)'], [s(inner), 'rgba(255,255,255,0.9)'],
    [s((inner + outer) / 2), 'rgba(255,255,255,1)'], [s(outer), 'rgba(255,255,255,0.6)'], [s(outer + soft), 'rgba(255,255,255,0)'], [1, 'rgba(255,255,255,0)'],
  ]);
  p.ctx.fillRect(0, 0, size, size);
  return p;
}

function crackTex(label: string, size: number, branches: number): Paint {
  const p = createPaint(size, size);
  const { ctx } = p;
  const rng = artRng(label);
  const c = size / 2;
  ctx.fillStyle = radial(ctx, c, c, 0, c * 0.55, [[0, 'rgba(10,8,8,0.55)'], [1, 'rgba(10,8,8,0)']]);
  ctx.fillRect(0, 0, size, size);
  const branch = (x: number, y: number, ang: number, len: number, w: number, depth: number): void => {
    let px = x, py = y;
    const steps = 6;
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(px, py);
    for (let i = 0; i < steps; i++) {
      ang += rng.range(-0.45, 0.45);
      px += Math.cos(ang) * len / steps;
      py += Math.sin(ang) * len / steps;
      ctx.lineTo(px, py);
      if (depth > 0 && rng.chance(0.28)) branch(px, py, ang + rng.range(-1, 1), len * 0.45, w * 0.6, depth - 1);
    }
    ctx.stroke();
  };
  for (const [col, wk] of [['rgba(255,190,140,0.18)', 1.8], ['rgba(8,6,6,0.9)', 1]] as const) {
    ctx.strokeStyle = col;
    const r2 = artRng(label);
    for (let i = 0; i < branches; i++) {
      const a = (i / branches) * Math.PI * 2 + r2.range(-0.3, 0.3);
      ctx.save();
      ctx.translate(col.startsWith('rgba(255') ? 0.6 : 0, col.startsWith('rgba(255') ? 0.6 : 0);
      branch(c, c, a, c * rng.range(0.6, 0.95), 1.6 * wk, 2);
      ctx.restore();
    }
  }
  return p;
}

function splat(label: string, w: number, h: number, color: number, alpha: number): Paint {
  const p = createPaint(w, h);
  const { ctx } = p;
  const rng = artRng(label);
  const cx = w / 2, cy = h / 2;
  ctx.fillStyle = rgba(color, alpha);
  ctx.beginPath(); ctx.ellipse(cx, cy, w * 0.26, h * 0.26, 0, 0, Math.PI * 2); ctx.fill();
  for (let i = 0; i < 14; i++) {
    const a = rng.next() * Math.PI * 2;
    const d = rng.range(0.15, 0.45);
    const r = rng.range(0.03, 0.1) * w;
    ctx.beginPath();
    ctx.ellipse(cx + Math.cos(a) * d * w, cy + Math.sin(a) * d * h, r, r * h / w, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = rgba(0x000000, 0.25);
  ctx.beginPath(); ctx.ellipse(cx + 1, cy + 0.5, w * 0.16, h * 0.16, 0, 0, Math.PI * 2); ctx.fill();
  return p;
}

function chunk(label: string, size: number, tone: 'stone' | 'bone' | 'dirt'): Paint {
  const p = createPaint(size, size);
  const rng = artRng(label);
  const c = size / 2;
  const pts: number[] = [];
  const n = 6;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + rng.range(-0.3, 0.3);
    const r = c * rng.range(0.55, 0.9);
    pts.push(c + Math.cos(a) * r, c + Math.sin(a) * r * (tone === 'bone' ? 0.5 : 1));
  }
  const m = tone === 'bone' ? MAT.bone : tone === 'dirt' ? MAT.hide : { base: '#56504a', hi: '#8a827a', lo: '#262220', grain: 3 };
  volume(p.ctx, poly(pts), m, [0, 0, size, size], rng);
  return p;
}

function spike(label: string): Paint {
  const p = createPaint(16, 30);
  const rng = artRng(label);
  const lean = rng.range(-2, 2);
  const s = poly([3 + rng.range(-1, 1), 30, 8 + lean, rng.range(0, 3), 13 + rng.range(-1, 1), 30]);
  volume(p.ctx, s, { base: '#4e4640', hi: '#8c8076', lo: '#1e1a17', rim: 'rgba(255,170,100,0.8)', rimAlpha: 0.5, grain: 5 }, [3, 0, 10, 30], rng);
  // Molten seam.
  p.ctx.strokeStyle = 'rgba(255,120,40,0.7)';
  p.ctx.lineWidth = 0.6;
  p.ctx.beginPath(); p.ctx.moveTo(8 + lean * 0.8, 6); p.ctx.lineTo(8.5, 18); p.ctx.lineTo(7.5, 28); p.ctx.stroke();
  return p;
}

function flame(label: string): Paint {
  const p = createPaint(16, 28);
  const { ctx } = p;
  const rng = artRng(label);
  const sway = rng.range(-2, 2);
  const outer = blob([8, 0.5 + rng.range(0, 2), 12 + sway * 0.3, 9, 14.5, 18, 13, 25, 8, 27.5, 3, 25, 1.5, 18, 4 + sway * 0.3, 9]);
  ctx.fillStyle = linear(ctx, 0, 0, 0, 28, [[0, 'rgba(255,90,20,0)'], [0.25, 'rgba(255,110,30,0.75)'], [0.7, 'rgba(255,160,60,0.95)'], [1, 'rgba(255,190,90,0.6)']]);
  ctx.fill(outer);
  const inner = blob([8, 8, 10.5, 15, 11, 21, 8, 25, 5, 21, 5.5, 15]);
  ctx.fillStyle = linear(ctx, 0, 8, 0, 26, [[0, 'rgba(255,230,160,0)'], [0.5, 'rgba(255,240,190,0.95)'], [1, 'rgba(255,255,230,1)']]);
  ctx.fill(inner);
  return p;
}

function runeRing(): Paint {
  const p = createPaint(128, 128);
  const { ctx } = p;
  const rng = artRng('fx.rune');
  const c = 64;
  ctx.strokeStyle = 'rgba(255,255,255,0.95)';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(c, c, 58, 0, Math.PI * 2); ctx.stroke();
  ctx.lineWidth = 1;
  ctx.beginPath(); ctx.arc(c, c, 50, 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath(); ctx.arc(c, c, 30, 0, Math.PI * 2); ctx.stroke();
  // Glyphs between the rings.
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    ctx.save();
    ctx.translate(c + Math.cos(a) * 54, c + Math.sin(a) * 54);
    ctx.rotate(a + Math.PI / 2);
    ctx.beginPath();
    const g = rng.int(0, 3);
    if (g === 0) { ctx.moveTo(-2, -2.5); ctx.lineTo(0, 2.5); ctx.lineTo(2, -2.5); }
    else if (g === 1) { ctx.moveTo(0, -2.8); ctx.lineTo(0, 2.8); ctx.moveTo(-2, 0); ctx.lineTo(2, -1.5); }
    else if (g === 2) { ctx.arc(0, 0, 2, 0.3, Math.PI * 1.7); }
    else { ctx.moveTo(-2, 2.5); ctx.lineTo(0, -2.5); ctx.lineTo(2, 2.5); ctx.moveTo(-1.2, 0.5); ctx.lineTo(1.2, 0.5); }
    ctx.stroke();
    ctx.restore();
  }
  // Star.
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  for (let i = 0; i <= 5; i++) {
    const a = -Math.PI / 2 + (i * 2 * Math.PI * 2) / 5;
    const x = c + Math.cos(a) * 48, y = c + Math.sin(a) * 48;
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  }
  ctx.stroke();
  return p;
}

function targetRing(): Paint {
  const p = createPaint(128, 128);
  const { ctx } = p;
  const c = 64;
  ctx.strokeStyle = 'rgba(255,255,255,1)';
  ctx.lineWidth = 3;
  for (let i = 0; i < 4; i++) {
    const a0 = i * Math.PI / 2 + 0.22, a1 = (i + 1) * Math.PI / 2 - 0.22;
    ctx.beginPath(); ctx.arc(c, c, 54, a0, a1); ctx.stroke();
    const a = i * Math.PI / 2;
    ctx.beginPath();
    ctx.moveTo(c + Math.cos(a) * 46, c + Math.sin(a) * 46);
    ctx.lineTo(c + Math.cos(a - 0.12) * 60, c + Math.sin(a - 0.12) * 60);
    ctx.lineTo(c + Math.cos(a + 0.12) * 60, c + Math.sin(a + 0.12) * 60);
    ctx.closePath();
    ctx.fillStyle = 'rgba(255,255,255,1)';
    ctx.fill();
  }
  ctx.lineWidth = 1;
  ctx.globalAlpha = 0.5;
  ctx.beginPath(); ctx.arc(c, c, 44, 0, Math.PI * 2); ctx.stroke();
  return p;
}

/** Register all effect textures (keys `fx.*`). */
export function paintFx(atlas: AtlasBuilder): void {
  const add = (k: string, p: Paint, ax = 0.5, ay = 0.5): void => atlas.add(`fx.${k}`, p, ax, ay);
  add('dot', radialTex(12, [[0, 'rgba(255,255,255,1)'], [0.35, 'rgba(255,255,255,0.8)'], [1, 'rgba(255,255,255,0)']]));
  add('glow', radialTex(64, [[0, 'rgba(255,255,255,1)'], [0.18, 'rgba(255,255,255,0.62)'], [0.45, 'rgba(255,255,255,0.2)'], [1, 'rgba(255,255,255,0)']]));
  add('light', radialTex(96, [[0, 'rgba(255,255,255,1)'], [0.25, 'rgba(255,255,255,0.86)'], [0.5, 'rgba(255,255,255,0.5)'], [0.75, 'rgba(255,255,255,0.18)'], [1, 'rgba(255,255,255,0)']]));
  add('ember', radialTex(6, [[0, 'rgba(255,255,255,1)'], [0.45, 'rgba(255,255,255,0.9)'], [1, 'rgba(255,255,255,0)']]));
  {
    const p = createPaint(24, 5);
    p.ctx.fillStyle = linear(p.ctx, 0, 0, 24, 0, [[0, 'rgba(255,255,255,0)'], [0.55, 'rgba(255,255,255,0.8)'], [0.85, 'rgba(255,255,255,1)'], [1, 'rgba(255,255,255,0)']]);
    p.ctx.beginPath(); p.ctx.ellipse(12, 2.5, 12, 1.6, 0, 0, Math.PI * 2); p.ctx.fill();
    add('spark', p, 0.75, 0.5);
  }
  {
    const p = createPaint(48, 6);
    p.ctx.fillStyle = linear(p.ctx, 0, 0, 48, 0, [[0, 'rgba(255,255,255,0)'], [0.7, 'rgba(255,255,255,0.7)'], [1, 'rgba(255,255,255,0)']]);
    p.ctx.beginPath(); p.ctx.ellipse(24, 3, 24, 2.2, 0, 0, Math.PI * 2); p.ctx.fill();
    add('streak', p, 0.8, 0.5);
  }
  add('smoke0', puff('fx.smoke0', 40, 9, 0.42, false));
  add('smoke1', puff('fx.smoke1', 40, 7, 0.42, false));
  add('dust', puff('fx.dust', 32, 8, 0.5, true));
  {
    const p = createPaint(6, 8);
    p.ctx.fillStyle = radial(p.ctx, 2.6, 4.6, 0, 3.4, [[0, 'rgba(255,255,255,1)'], [0.7, 'rgba(200,200,200,1)'], [1, 'rgba(120,120,120,0)']]);
    p.ctx.beginPath(); p.ctx.moveTo(3, 0.5); p.ctx.quadraticCurveTo(6, 5, 3, 7.6); p.ctx.quadraticCurveTo(0, 5, 3, 0.5); p.ctx.fill();
    add('drop', p);
  }
  for (let i = 0; i < 3; i++) add(`splat${i}`, splat(`fx.splat${i}`, 40, 20, 0x4a0a0a, 0.85));
  for (let i = 0; i < 3; i++) add(`chunk${i}`, chunk(`fx.chunk${i}`, 10, 'stone'));
  for (let i = 0; i < 2; i++) add(`bone${i}`, chunk(`fx.bone${i}`, 12, 'bone'));
  add('clod', chunk('fx.clod', 9, 'dirt'));
  {
    const p = createPaint(6, 5);
    p.ctx.fillStyle = 'rgba(255,255,255,0.9)';
    p.ctx.fill(poly([0.5, 2, 3, 0.5, 5.5, 1.8, 4, 4.5, 1.2, 4]));
    add('flake', p);
  }
  add('ring', ringTex(128, 52, 58, 4));
  add('shock', ringTex(128, 30, 54, 10));
  add('crack0', crackTex('fx.crack0', 128, 7));
  add('crack1', crackTex('fx.crack1', 128, 9));
  {
    const p = createPaint(96, 96);
    const { ctx } = p;
    ctx.fillStyle = radial(ctx, 48, 48, 0, 48, [[0, 'rgba(8,6,5,0.85)'], [0.45, 'rgba(20,12,8,0.6)'], [0.8, 'rgba(30,18,10,0.2)'], [1, 'rgba(0,0,0,0)']]);
    ctx.fillRect(0, 0, 96, 96);
    const rng = artRng('fx.scorch');
    for (let i = 0; i < 26; i++) {
      const a = rng.next() * Math.PI * 2, d = rng.range(0, 30);
      ctx.fillStyle = `rgba(255,${Math.round(rng.range(80, 150))},40,${rng.range(0.3, 0.8)})`;
      ctx.beginPath(); ctx.arc(48 + Math.cos(a) * d, 48 + Math.sin(a) * d, rng.range(0.4, 1.1), 0, Math.PI * 2); ctx.fill();
    }
    add('scorch', p);
  }
  add('flame0', flame('fx.flame0'), 0.5, 0.92);
  add('flame1', flame('fx.flame1'), 0.5, 0.92);
  add('rune', runeRing());
  {
    const p = createPaint(64, 64);
    const { ctx } = p;
    const rng = artRng('fx.hole');
    ctx.fillStyle = radial(ctx, 32, 32, 0, 32, [[0, 'rgba(6,4,3,0.95)'], [0.45, 'rgba(18,12,8,0.9)'], [0.62, 'rgba(60,44,30,0.85)'], [0.8, 'rgba(40,30,20,0.4)'], [1, 'rgba(0,0,0,0)']]);
    ctx.fillRect(0, 0, 64, 64);
    for (let i = 0; i < 30; i++) {
      const a = rng.next() * Math.PI * 2, d = rng.range(16, 27);
      ctx.fillStyle = `rgba(${Math.round(rng.range(70, 110))},${Math.round(rng.range(55, 80))},40,0.8)`;
      ctx.beginPath(); ctx.arc(32 + Math.cos(a) * d, 32 + Math.sin(a) * d, rng.range(0.8, 2.2), 0, Math.PI * 2); ctx.fill();
    }
    add('hole', p);
  }
  {
    const p = createPaint(64, 32);
    p.ctx.fillStyle = radial(p.ctx, 32, 16, 0, 32, [[0, 'rgba(0,0,0,0.62)'], [0.5, 'rgba(0,0,0,0.4)'], [1, 'rgba(0,0,0,0)']]);
    p.ctx.save(); p.ctx.scale(1, 0.5); p.ctx.fillStyle = radial(p.ctx, 32, 32, 0, 32, [[0, 'rgba(0,0,0,0.62)'], [0.55, 'rgba(0,0,0,0.38)'], [1, 'rgba(0,0,0,0)']]); p.ctx.fillRect(0, 0, 64, 64); p.ctx.restore();
    add('shadow', p);
  }
  for (let i = 0; i < 3; i++) add(`spike${i}`, spike(`fx.spike${i}`), 0.5, 0.95);
  add('target', targetRing());
  {
    const p = createPaint(16, 12);
    p.ctx.fillStyle = '#ffffff';
    p.ctx.fill(poly([1, 1, 8, 6, 15, 1, 15, 4.5, 8, 11, 1, 4.5]));
    add('chevron', p);
  }
  {
    const p = createPaint(18, 6);
    const rng = artRng('fx.shard');
    volume(p.ctx, poly([0.5, 3, 6, 0.8, 17.5, 2.6, 17.5, 3.4, 6, 5.2]), MAT.bone, [0, 0, 18, 6], rng);
    add('shard', p, 0.6, 0.5);
  }
  {
    const p = createPaint(16, 16);
    const { ctx } = p;
    ctx.fillStyle = radial(ctx, 6.5, 6, 0, 8, [[0, '#ff6a5a'], [0.35, '#b0141a'], [0.85, '#3a0306'], [1, 'rgba(30,0,0,0)']]);
    ctx.beginPath(); ctx.arc(8, 8, 7.2, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,230,220,0.9)';
    ctx.beginPath(); ctx.ellipse(5.6, 5, 1.6, 1, -0.6, 0, Math.PI * 2); ctx.fill();
    add('orb', p);
  }
  {
    const p = createPaint(32, 9);
    const { ctx } = p;
    const b = poly([1, 4.5, 6, 1.6, 26, 2.8, 31.5, 4.5, 26, 6.2, 6, 7.4]);
    ctx.fillStyle = linear(ctx, 0, 0, 32, 0, [[0, 'rgba(200,220,255,0.15)'], [0.4, 'rgba(215,230,255,0.75)'], [1, 'rgba(255,255,255,1)']]);
    ctx.fill(b);
    ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 0.5; ctx.stroke(b);
    add('blade', p, 0.6, 0.5);
  }
  {
    const p = createPaint(8, 8);
    p.ctx.fillStyle = radial(p.ctx, 4, 4, 0, 4, [[0, 'rgba(255,255,255,1)'], [0.4, 'rgba(255,255,255,0.6)'], [1, 'rgba(255,255,255,0)']]);
    p.ctx.fillRect(0, 0, 8, 8);
    p.ctx.fillStyle = 'rgba(255,255,255,0.9)';
    p.ctx.fillRect(3.7, 0, 0.6, 8); p.ctx.fillRect(0, 3.7, 8, 0.6);
    add('mote', p);
  }
  {
    const p = createPaint(64, 14);
    const { ctx } = p;
    const rng = artRng('fx.crackline');
    ctx.strokeStyle = 'rgba(8,6,6,0.9)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, 7);
    for (let x = 4; x <= 64; x += 4) ctx.lineTo(x, 7 + rng.range(-3, 3));
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255,110,40,0.55)';
    ctx.lineWidth = 0.6;
    ctx.stroke();
    add('crackline', p);
  }
  {
    const p = createPaint(4, 4);
    p.ctx.fillStyle = '#ffffff';
    p.ctx.fillRect(0, 0, 4, 4);
    add('white', p);
  }
}

/** Ribbon texture for swing trails: alpha ramps tail→head along u, bright outer edge along v. */
export function paintTrailTexture(): Paint {
  const p = createPaint(128, 32, 1);
  const { ctx } = p;
  const img = ctx.createImageData(128, 32);
  for (let y = 0; y < 32; y++) {
    const v = y / 31; // 0 = inner edge, 1 = outer edge
    const s = Math.max(0, Math.min(1, (v - 0.05) / 0.8));
    const prof = s * s * (3 - 2 * s) * (v > 0.92 ? 0.55 + 0.45 * (1 - v) / 0.08 : 1);
    for (let x = 0; x < 128; x++) {
      const u = x / 127;
      const along = Math.pow(u, 1.35) * (u > 0.95 ? (1 - u) / 0.05 : 1);
      const a = Math.max(0, Math.min(1, prof * along));
      const i = (y * 128 + x) * 4;
      img.data[i] = 255; img.data[i + 1] = 255; img.data[i + 2] = 255; img.data[i + 3] = Math.round(a * 255);
    }
  }
  ctx.putImageData(img, 0, 0);
  return p;
}

/** Soft fog bank texture. */
export function paintFogTexture(): Paint {
  const p = puff('fog', 160, 22, 0.32, false);
  return p;
}

/** Screen vignette: transparent centre, dark edges. */
export function paintVignetteTexture(): Paint {
  const p = createPaint(256, 256, 1);
  const { ctx } = p;
  ctx.fillStyle = radial(ctx, 128, 128, 0, 182, [[0, 'rgba(0,0,0,0)'], [0.48, 'rgba(0,0,0,0)'], [0.75, 'rgba(0,0,0,0.45)'], [1, 'rgba(0,0,0,0.95)']]);
  ctx.fillRect(0, 0, 256, 256);
  return p;
}

