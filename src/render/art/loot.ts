/**
 * Ground-loot textures (keys `fx.loot.*`, on the FX atlas page so beams, glints and pips batch with the
 * particles; SPEC §7.6 "beams and glints share one texture page"). Owner: stream D.
 *
 *  - beam / beamHalo: white light columns (tinted per rarity, additive), anchored at the ground;
 *  - cap.notch2 / cap.flame / cap.halo / cap.haloRim: beam caps for Rare / Legendary / Mythic (white, tinted);
 *  - glint: a four-point star (Common / Magic sparkle, drop flash);
 *  - pip.<kind>: a small item silhouette lying on the floor, painted with the icon painters (one per category);
 *  - pile.ash / pile.embers: currency piles;
 *  - plate.l / plate.m / plate.r: the label plate rgba(12,10,11,0.72), radius 4 (caps + stretched middle);
 *  - shape.<shape>: the 10 pt rarity frame shapes of ART_DIRECTION §4.3, painted in final colours at 2×.
 */
import { RARITY_STYLE, type FrameShape } from '../loot/style';
import { paintItemIcon, type IconPaintReq } from '../icons/painters';
import type { AtlasBuilder } from '../paint/atlas';
import { createPaint, ellipsePath, linear, poly, radial, rgba, type Paint } from '../paint/canvas';

/** Design height of the plate pieces (displayed scaled to the plate height). */
export const PLATE_TEX_H = 40;
/** Design width of a plate cap (radius 4 pt at the 20 pt plate → 8 at 2×). */
export const PLATE_CAP_W = 8;
/** Frame-shape textures are painted at 2× (20 design points for a 10 pt sprite). */
export const SHAPE_TEX = 20;
/** Pip design size (points). */
export const PIP_TEX = 30;

/** Ground pip per category: the representative family painted small (ART_DIRECTION §9 silhouettes). */
export const PIP_FAMILY: Readonly<Record<string, IconPaintReq>> = {
  w2: { baseId: 'greatsword', category: 'w2', grain: 'iron', baseTier: 1 },
  w1: { baseId: 'arming_sword', category: 'w1', grain: 'iron', baseTier: 1 },
  w2ranged: { baseId: 'bow', category: 'w2ranged', grain: 'ashwood', baseTier: 1 },
  w2caster: { baseId: 'staff', category: 'w2caster', grain: 'ashwood', baseTier: 1 },
  w1caster: { baseId: 'wand', category: 'w1caster', grain: 'bone', baseTier: 1 },
  shield: { baseId: 'heater', category: 'shield', grain: 'ashwood', baseTier: 1 },
  focus: { baseId: 'orb', category: 'focus', grain: 'relic', baseTier: 1 },
  helm: { baseId: 'kettle_hat', category: 'helm', grain: 'iron', baseTier: 1 },
  chest: { baseId: 'studded_jack', category: 'chest', grain: 'hide', baseTier: 1 },
  gloves: { baseId: 'gauntlets', category: 'gloves', grain: 'iron', baseTier: 1 },
  boots: { baseId: 'riding_boots', category: 'boots', grain: 'hide', baseTier: 1 },
  belt: { baseId: 'girdle', category: 'belt', grain: 'hide', baseTier: 1 },
  amulet: { baseId: 'talisman', category: 'amulet', grain: 'bone', baseTier: 1 },
  ring: { baseId: 'band', category: 'ring', grain: 'iron', baseTier: 1 },
};

/** Atlas key of an item category's ground pip. */
export function pipKey(category: string): string {
  return `fx.loot.pip.${PIP_FAMILY[category] ? category : 'w2'}`;
}

function beam(w: number, h: number, core: number, soft: boolean): Paint {
  const p = createPaint(w, h);
  const { ctx } = p;
  // Horizontal profile (bright core, soft edges) × vertical fade toward the top.
  const cx = w / 2;
  const hor = ctx.createLinearGradient(0, 0, w, 0);
  const a = soft ? 0.5 : 1;
  hor.addColorStop(0, 'rgba(255,255,255,0)');
  hor.addColorStop(0.5 - core, `rgba(255,255,255,${0.35 * a})`);
  hor.addColorStop(0.5, `rgba(255,255,255,${a})`);
  hor.addColorStop(0.5 + core, `rgba(255,255,255,${0.35 * a})`);
  hor.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = hor;
  ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = 'destination-in';
  ctx.fillStyle = linear(ctx, 0, 0, 0, h, [[0, 'rgba(0,0,0,0)'], [0.25, 'rgba(0,0,0,0.55)'], [0.8, 'rgba(0,0,0,0.95)'], [1, 'rgba(0,0,0,1)']]);
  ctx.fillRect(0, 0, w, h);
  ctx.globalCompositeOperation = 'source-over';
  if (!soft) {
    ctx.fillStyle = radial(ctx, cx, h - 2, 0, w * 0.5, [[0, 'rgba(255,255,255,0.9)'], [1, 'rgba(255,255,255,0)']]);
    ctx.fillRect(0, h - w * 0.5, w, w * 0.5);
  }
  return p;
}

function capNotch2(): Paint {
  const p = createPaint(28, 16);
  const { ctx } = p;
  ctx.fillStyle = 'rgba(255,255,255,0.95)';
  // A bar with two V notches cut from its top (the "double notch" frame shape).
  ctx.fill(poly([2, 14, 2, 4, 8, 4, 10.5, 8, 13, 4, 15, 4, 17.5, 8, 20, 4, 26, 4, 26, 14]));
  ctx.fillStyle = radial(ctx, 14, 9, 0, 14, [[0, 'rgba(255,255,255,0.45)'], [1, 'rgba(255,255,255,0)']]);
  ctx.fillRect(0, 0, 28, 16);
  return p;
}

function capFlame(): Paint {
  const p = createPaint(28, 32);
  const { ctx } = p;
  const f = new Path2D();
  f.moveTo(4, 30);
  f.bezierCurveTo(0, 18, 9, 16, 8, 6);
  f.bezierCurveTo(12, 12, 13, 14, 14, 2);
  f.bezierCurveTo(16, 12, 18, 12, 21, 7);
  f.bezierCurveTo(20, 16, 28, 18, 24, 30);
  f.closePath();
  ctx.fillStyle = linear(ctx, 0, 0, 0, 32, [[0, 'rgba(255,255,255,0.6)'], [1, 'rgba(255,255,255,1)']]);
  ctx.fill(f);
  return p;
}

function capHalo(rim: boolean): Paint {
  const p = createPaint(32, 18);
  const { ctx } = p;
  ctx.lineWidth = rim ? 4.5 : 2.4;
  ctx.strokeStyle = rim ? 'rgba(255,255,255,0.7)' : 'rgba(255,255,255,1)';
  // A broken halo: an ellipse with a gap at the front right.
  ctx.beginPath(); ctx.ellipse(16, 9, 13, 6, 0, 0.55, Math.PI * 2 - 0.2); ctx.stroke();
  return p;
}

function glint(): Paint {
  const p = createPaint(20, 20);
  const { ctx } = p;
  ctx.fillStyle = radial(ctx, 10, 10, 0, 4, [[0, 'rgba(255,255,255,1)'], [1, 'rgba(255,255,255,0)']]);
  ctx.fillRect(0, 0, 20, 20);
  ctx.fillStyle = 'rgba(255,255,255,0.95)';
  ctx.fill(poly([10, 0, 11, 9, 20, 10, 11, 11, 10, 20, 9, 11, 0, 10, 9, 9]));
  return p;
}

function pip(req: IconPaintReq): Paint {
  const p = createPaint(PIP_TEX, PIP_TEX);
  const { ctx } = p;
  // Lying on the floor: a soft contact shadow, then the icon squashed a little vertically.
  ctx.fillStyle = radial(ctx, PIP_TEX / 2, PIP_TEX * 0.62, 0, PIP_TEX * 0.46, [[0, 'rgba(0,0,0,0.55)'], [1, 'rgba(0,0,0,0)']]);
  ctx.fillRect(0, 0, PIP_TEX, PIP_TEX);
  ctx.save();
  ctx.translate(PIP_TEX * 0.06, PIP_TEX * 0.14);
  ctx.scale((PIP_TEX * 0.88) / 128, (PIP_TEX * 0.7) / 128);
  paintItemIcon(ctx, req);
  ctx.restore();
  return p;
}

function pile(kind: 'ash' | 'embers'): Paint {
  const p = createPaint(26, 16);
  const { ctx } = p;
  const body = ellipsePath(13, 10, 11, 5);
  ctx.fillStyle = kind === 'ash'
    ? radial(ctx, 11, 8, 1, 12, [[0, '#9a928a'], [0.6, '#5c5450'], [1, '#2a2624']])
    : radial(ctx, 12, 9, 1, 12, [[0, '#ffd08a'], [0.35, '#ff7a2a'], [0.8, '#6b2a12'], [1, '#2a120a']]);
  ctx.fill(body);
  ctx.fillStyle = kind === 'ash' ? 'rgba(240,232,212,0.85)' : 'rgba(255,242,200,0.95)';
  for (const [x, y] of [[8, 8], [14, 7], [17, 10], [11, 11]] as const) { ctx.beginPath(); ctx.arc(x, y, 0.9, 0, Math.PI * 2); ctx.fill(); }
  ctx.lineWidth = 0.8;
  ctx.strokeStyle = 'rgba(6,5,6,0.7)';
  ctx.stroke(body);
  return p;
}

function plateCap(right: boolean): Paint {
  const p = createPaint(PLATE_CAP_W, PLATE_TEX_H);
  const { ctx } = p;
  const r = PLATE_CAP_W;
  const path = new Path2D();
  if (right) path.roundRect(-r, 0, r * 2, PLATE_TEX_H, r);
  else path.roundRect(0, 0, r * 2, PLATE_TEX_H, r);
  ctx.fillStyle = 'rgba(12,10,11,0.72)';
  ctx.fill(path);
  return p;
}

function plateMid(): Paint {
  const p = createPaint(4, PLATE_TEX_H);
  p.ctx.fillStyle = 'rgba(12,10,11,0.72)';
  p.ctx.fillRect(0, 0, 4, PLATE_TEX_H);
  return p;
}

/** The 10 pt frame shapes (ART_DIRECTION §4.3), at 2×: plain, single notch, double notch, flame crest, chain link, broken halo. */
function shape(s: FrameShape): Paint {
  const p = createPaint(SHAPE_TEX, SHAPE_TEX);
  const { ctx } = p;
  const style = Object.values(RARITY_STYLE).find((r) => r.shape === s) ?? RARITY_STYLE.common;
  const col = rgba(style.color, 1), dark = 'rgba(6,5,6,0.95)';
  const stroke = (path: Path2D, w: number, c: string): void => { ctx.lineWidth = w; ctx.strokeStyle = c; ctx.stroke(path); };
  const framed = (path: Path2D): void => { stroke(path, 5, dark); stroke(path, 2.6, col); };
  switch (s) {
    case 'plain': { const f = new Path2D(); f.roundRect(4, 4, 12, 12, 1.5); framed(f); break; }
    case 'notch1': framed(poly([4, 4, 8.5, 4, 10, 7, 11.5, 4, 16, 4, 16, 16, 4, 16])); break;
    case 'notch2': framed(poly([4, 4, 6, 4, 7.5, 7, 9, 4, 11, 4, 12.5, 7, 14, 4, 16, 4, 16, 16, 4, 16])); break;
    case 'flame': {
      const f = new Path2D(); f.roundRect(4, 8, 12, 9, 1.5); framed(f);
      const fl = new Path2D(); fl.moveTo(6, 8); fl.quadraticCurveTo(6, 4, 8.5, 2.5); fl.quadraticCurveTo(9, 5, 10, 1.5); fl.quadraticCurveTo(11.5, 5, 12, 3); fl.quadraticCurveTo(14.5, 5, 14, 8); fl.closePath();
      ctx.fillStyle = dark; ctx.lineWidth = 2.4; ctx.strokeStyle = dark; ctx.stroke(fl); ctx.fillStyle = col; ctx.fill(fl);
      break;
    }
    case 'chain': {
      const a = ellipsePath(7.5, 10, 4.5, 3.4), b = ellipsePath(12.5, 10, 4.5, 3.4);
      framed(a); framed(b);
      break;
    }
    case 'halo': {
      const h = new Path2D(); h.ellipse(10, 10, 6.5, 6.5, 0, 0.6, Math.PI * 2 - 0.25);
      stroke(h, 5.5, dark);
      stroke(h, 3.6, rgba(style.rim ?? style.color, 1));
      stroke(h, 1.8, col);
      break;
    }
  }
  return p;
}

/** Register every `fx.loot.*` texture on the FX atlas. */
export function paintLoot(fx: AtlasBuilder): void {
  fx.add('fx.loot.beam', beam(14, 128, 0.12, false), 0.5, 1);
  fx.add('fx.loot.beamHalo', beam(44, 128, 0.25, true), 0.5, 1);
  fx.add('fx.loot.cap.notch2', capNotch2(), 0.5, 0.75);
  fx.add('fx.loot.cap.flame', capFlame(), 0.5, 0.9);
  fx.add('fx.loot.cap.halo', capHalo(false), 0.5, 0.5);
  fx.add('fx.loot.cap.haloRim', capHalo(true), 0.5, 0.5);
  fx.add('fx.loot.glint', glint(), 0.5, 0.5);
  // With a white silhouette twin: LootLayer draws it additively as a faint rim so a pip reads in the dark.
  for (const [cat, req] of Object.entries(PIP_FAMILY)) fx.add(`fx.loot.pip.${cat}`, pip(req), 0.5, 0.62, true);
  fx.add('fx.loot.pile.ash', pile('ash'), 0.5, 0.65);
  fx.add('fx.loot.pile.embers', pile('embers'), 0.5, 0.65);
  fx.add('fx.loot.plate.l', plateCap(false), 0, 0);
  fx.add('fx.loot.plate.m', plateMid(), 0, 0);
  fx.add('fx.loot.plate.r', plateCap(true), 0, 0);
  for (const s of ['plain', 'notch1', 'notch2', 'flame', 'chain', 'halo'] as const) fx.add(`fx.loot.shape.${s}`, shape(s), 0, 0);
}
