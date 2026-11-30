/**
 * Builds the outer zone for one floor bake (MapView.bakeFloor): a Container drawn underneath the
 * courtyard's floor tiles and rendered into the same chunk RenderTextures, so at runtime it costs a few
 * extra chunk sprites and nothing else. Its painted atlas and the falloff texture exist only during the
 * bake (`destroy()` frees them right after).
 *
 * Draw order: earth → broken paving (bank floor tiles, cooled and darkened) → flat marks (pits, slab
 * fragments, roots, chains, bones, bank floor decals) → static shadows → standing things back to front
 * (broken wall blocks, stumps, pillars, graves, heaps) → baked fog banks → darkness falloff (wall-foot
 * occlusion, then OUTER_FAR_COLOR at OUTER_RING units — the renderer clears to the same colour, so the
 * world fades into murk instead of ending at an edge).
 */
import { Container, Sprite, Texture } from 'pixi.js';
import { ISO_X, ISO_Y } from '../constants';
import { AtlasBuilder } from '../paint/atlas';
import type { TextureBank } from '../paint/bank';
import { OSSUARY_THEME } from '../../content/dungeons/ossuary/theme';
import { paintRockArt } from '../dungeon/ossuaryArt';
import { paintOuter } from './outerArt';
import { OUTER_FAR_COLOR, outerDistance, type OuterItem, type OuterPlan, type OuterRect } from './outerPlan';

const FLOOR_DECALS = ['floor.decal.moss0', 'floor.decal.moss1', 'floor.decal.moss2', 'floor.decal.ash0', 'floor.decal.ash1', 'floor.decal.pebbles0', 'floor.decal.pebbles1', 'floor.decal.crack0', 'floor.decal.crack1'];
/** Points of iso plane per falloff-texture pixel (the falloff is smooth; linear filtering does the rest). */
const FALLOFF_STEP = 8;

export interface OuterBuild {
  container: Container;
  /** Iso-plane bounds of everything drawn (x0, y0, x1, y1 in points). */
  bounds: { x0: number; y0: number; x1: number; y1: number };
  destroy(): void;
}

/** Cool, desaturating tint for a brightness multiplier (the courtyard is warm; the outside is not). */
export function outerTint(shade: number): number {
  const k = Math.max(0, Math.min(1, shade));
  const r = Math.round(255 * k * 0.9), g = Math.round(255 * k * 0.92), b = Math.round(255 * k);
  return (r << 16) | (g << 8) | b;
}

/** Iso-plane AABB of the world rectangle expanded by `ring` units. */
export function ringIsoBounds(r: OuterRect, ring: number): { x0: number; y0: number; x1: number; y1: number } {
  const x0 = r.x0 - ring, y0 = r.y0 - ring, x1 = r.x1 + ring, y1 = r.y1 + ring;
  return { x0: (x0 - y1) * ISO_X, x1: (x1 - y0) * ISO_X, y0: (x0 + y0) * ISO_Y, y1: (x1 + y1) * ISO_Y };
}

/** Falloff overlay alpha components at world distance d outside the map (wall-foot occlusion, murk). */
export function falloffAt(d: number, ring: number): { ao: number; far: number } {
  const t = Math.max(0, Math.min(1, (d - 1) / Math.max(1e-6, ring - 1)));
  const far = t * t * (3 - 2 * t);
  const a = Math.max(0, 1 - d / 0.9);
  return { ao: 0.42 * a * a, far };
}

/** Warm, dark tint of Ossuary rock for a brightness multiplier (rock fades to soot, not to cool murk). */
export function rockTint(shade: number): number {
  const k = Math.max(0, Math.min(1, shade));
  const r = Math.round(255 * k), g = Math.round(255 * k * 0.93), b = Math.round(255 * k * 0.9);
  return (r << 16) | (g << 8) | b;
}

function falloffTexture(plan: OuterPlan, far: number): { tex: Texture; x: number; y: number; w: number; h: number } {
  const b = ringIsoBounds(plan.rect, plan.ring + 1);
  const w = Math.ceil((b.x1 - b.x0) / FALLOFF_STEP) + 1, h = Math.ceil((b.y1 - b.y0) / FALLOFF_STEP) + 1;
  const canvas = document.createElement('canvas');
  canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');
  const img = ctx.createImageData(w, h);
  const fr = (far >> 16) & 255, fg = (far >> 8) & 255, fb = far & 255;
  const r = plan.rect;
  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      const u = b.x0 + (px + 0.5) * FALLOFF_STEP, v = b.y0 + (py + 0.5) * FALLOFF_STEP;
      const a = u / ISO_X, c = v / ISO_Y;
      const x = (a + c) * 0.5, y = (c - a) * 0.5;
      const k = (py * w + px) * 4;
      if (x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1) { img.data[k + 3] = 0; continue; }
      const { ao, far } = falloffAt(outerDistance(r, x, y), plan.ring);
      // "far" composited over "ao" (a near-black wall-foot shadow).
      const A = far + ao * (1 - far);
      const mix = A > 0 ? far / A : 0;
      img.data[k] = Math.round(fr * mix + 8 * (1 - mix));
      img.data[k + 1] = Math.round(fg * mix + 6 * (1 - mix));
      img.data[k + 2] = Math.round(fb * mix + 10 * (1 - mix));
      img.data[k + 3] = Math.round(255 * Math.min(1, A));
    }
  }
  ctx.putImageData(img, 0, 0);
  return { tex: Texture.from(canvas, true), x: b.x0, y: b.y0, w: w * FALLOFF_STEP, h: h * FALLOFF_STEP };
}

/** Build the outer-zone container for `plan`, using bank textures for reused courtyard art. */
export function buildOuterZone(plan: OuterPlan, bank: TextureBank): OuterBuild {
  const rock = plan.style === 'rock';
  const atlas = new AtlasBuilder(2048, rock ? 'rock' : 'outer');
  if (rock) paintRockArt(atlas); else paintOuter(atlas);
  const own = atlas.build();
  const tex = (k: string): Texture => own.get(k)?.texture ?? bank.tex(k);
  const root = new Container();
  const tintOf = rock ? rockTint : outerTint;
  const put = (key: string, it: OuterItem, sx = 1, sy = 1, tint = tintOf(it.shade)): Sprite => {
    const t = tex(key);
    const s = new Sprite(t);
    const da = t.defaultAnchor;
    s.anchor.set(da?.x ?? 0.5, da?.y ?? 0.5);
    s.position.set((it.x - it.y) * ISO_X, (it.x + it.y) * ISO_Y);
    s.scale.set((it.flip ? -1 : 1) * sx * it.scale, sy * it.scale);
    s.tint = tint;
    s.alpha = it.alpha;
    root.addChild(s);
    return s;
  };
  for (const g of plan.ground) {
    if (g.kind === 'abyss') put('outer.earth.0', g, 1.06, 1.06, 0x0b0a0e);
    else if (g.kind === 'rock') put(`outer.rock.${g.variant % 4}`, g, 1.02, 1.02);
    else if (g.kind === 'stub') put(`floor.oss.${g.variant % 8}`, g);
    else put(g.kind === 'earth' ? `outer.earth.${g.variant % 3}` : `floor.tile.${g.variant % 8}`, g);
  }
  for (const d of plan.decals) {
    switch (d.kind) {
      case 'hole': put(`outer.hole.${d.variant % 3}`, d); break;
      case 'slabs': put(`outer.slabs.${d.variant % 3}`, d); break;
      case 'roots': put(`outer.roots.${d.variant % 3}`, d); break;
      case 'chain': put(`outer.chain.${d.variant % 2}`, d); break;
      case 'bones': put(`floor.bones.${d.variant % 2}`, d); break;
      case 'vein': put(`outer.vein.${d.variant % 3}`, d); break;
      case 'ember': put(`outer.ember.${d.variant % 2}`, d, 1, 1, 0xffffff); break;
      default: put(FLOOR_DECALS[d.variant % FLOOR_DECALS.length], d);
    }
  }
  // Static shadows (key light from the upper left), then the standing things back to front.
  for (const o of plan.objects) {
    const sh = o.kind === 'ruin' ? 1.5 : o.kind === 'heap' ? 1.6 : o.kind === 'grave' ? 0.7 : o.kind === 'stack' ? 1.4 : 1.2;
    const s = put('fx.shadow', { ...o, flip: false, scale: 1, alpha: 0.55 }, sh * 1.25, sh * 0.85, 0x000000);
    s.position.x += 14; s.position.y += 6;
  }
  for (const o of plan.objects) {
    switch (o.kind) {
      case 'ruin': put(`outer.ruin.${o.variant % 4}`, { ...o, flip: false }); break;
      case 'stump': put(`outer.stump.${o.variant % 3}`, o); break;
      case 'pillar': put('prop.pillar.1', o); break;
      case 'grave': put(`prop.gravestone.${o.variant % 3}`, o); break;
      case 'rubble': put(`prop.rubble.${o.variant % 2}`, o); break;
      case 'stack': put(`outer.stack.${o.variant % 3}`, o); break;
      default: put(`outer.heap.${o.variant % 4}`, o); break;
    }
  }
  for (const f of plan.fog) put('outer.fog', f, 1, 1, 0xb4b0c4);
  const fall = falloffTexture(plan, rock ? OSSUARY_THEME.soot : OUTER_FAR_COLOR);
  const fs = new Sprite(fall.tex);
  fs.position.set(fall.x, fall.y);
  fs.width = fall.w;
  fs.height = fall.h;
  root.addChild(fs);
  const bounds = { x0: fall.x, y0: fall.y, x1: fall.x + fall.w, y1: fall.y + fall.h };
  return {
    container: root,
    bounds,
    destroy(): void {
      root.destroy({ children: true });
      fall.tex.destroy(true);
      const sources = new Set<unknown>();
      for (const e of own.values()) {
        for (const t of [e.texture, e.silhouette]) {
          if (!t || sources.has(t.source)) continue;
          sources.add(t.source);
          t.source.destroy();
        }
      }
    },
  };
}
