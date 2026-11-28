/**
 * Procedural item-icon painters (Canvas2D; SPEC §11.1, ART_DIRECTION §9). Owner: stream D.
 *
 * Every painter draws one base family into a 128 × 128 design box (the icon art box; ProceduralIcons scales
 * it to 120 px = 40 pt at DPR 3, the ground pips of LootLayer to ~26 pt). Conventions of ART_DIRECTION §9:
 * weapons on the 45° diagonal (grip lower-left → tip upper-right), armour in three-quarter view facing left,
 * rings and amulets centred at ~70 % size; key light from the upper left (warm), rim from the right (cool);
 * one scale class per slot (two-handers largest, rings smallest); no rarity frame, glow, beam or text is ever
 * baked in (rarity frames are CSS in the UI, shapes on the world labels). Base tier I/II/III share the
 * silhouette and escalate material (rust → steel → gilded) plus a small tier tally (I, II, III) in a corner.
 *
 * These are honest placeholders: STATUS lists procedural icons as "procedural placeholder". The generated
 * tier-I PNGs (ManifestIcons) replace them per key when the `manifestIcons` flag is on.
 *
 * FAMILY_PAINT holds the per-family parameters (blade length, head shape, strap count …) keyed by the frozen
 * BaseDef id; an unknown family falls back to its category's default painter.
 */
import type { BaseCategory, Grain } from '../../sim/items/types';
import { MAT } from '../art/kit';
import { PAL } from '../art/palette';
import { artRng, blob, ellipsePath, linear, outline, poly, radial, volume, type Material } from '../paint/canvas';

export type PainterKind =
  | 'blade' | 'axe' | 'maul' | 'halberd' | 'scythe' | 'glaive' | 'mace' | 'flail' | 'sickle' | 'talon'
  | 'bow' | 'crossbow' | 'staff' | 'wand' | 'scepter'
  | 'buckler' | 'heater' | 'pavise' | 'orb' | 'quiver' | 'lantern'
  | 'greathelm' | 'kettle' | 'hood' | 'circlet'
  | 'plate' | 'jack' | 'leathers' | 'robe' | 'shroud'
  | 'gauntlets' | 'bracers' | 'wraps' | 'sabatons' | 'boots' | 'treads'
  | 'girdle' | 'sash' | 'bandolier' | 'talisman' | 'locket' | 'band' | 'signet';

/** Per-family painter parameters (lengths in design points of the 128 box). */
export interface FamilyPaint {
  kind: PainterKind;
  /** Overall length of a weapon along the diagonal. */
  len?: number;
  /** Head / blade size factor (1 = default). */
  head?: number;
  /** Straps, studs or links (armour / belts / flails). */
  straps?: number;
  /** Secondary material accent (crimson cloth, gold trim …). */
  accent?: 'crimson' | 'gold' | 'bone' | 'none';
}

/** Per-family parameters, keyed by BaseDef.id (content/items/bases.ts). */
export const FAMILY_PAINT: Readonly<Record<string, FamilyPaint>> = {
  greatsword: { kind: 'blade', len: 156, head: 1.15 },
  great_axe: { kind: 'axe', len: 152, head: 1.25 },
  maul: { kind: 'maul', len: 150, head: 1.15 },
  halberd: { kind: 'halberd', len: 160 },
  scythe: { kind: 'scythe', len: 154 },
  glaive: { kind: 'glaive', len: 156 },
  arming_sword: { kind: 'blade', len: 122, head: 0.85 },
  hatchet: { kind: 'axe', len: 112, head: 0.75 },
  mace: { kind: 'mace', len: 118 },
  flail: { kind: 'flail', len: 116, straps: 4 },
  dagger: { kind: 'blade', len: 96, head: 0.95, accent: 'bone' },
  sickle: { kind: 'sickle', len: 104 },
  talon: { kind: 'talon', len: 100, straps: 3 },
  bow: { kind: 'bow', len: 150 },
  arbalest: { kind: 'crossbow', len: 140 },
  staff: { kind: 'staff', len: 158 },
  wand: { kind: 'wand', len: 102 },
  scepter: { kind: 'scepter', len: 120 },
  buckler: { kind: 'buckler', head: 0.8 },
  heater: { kind: 'heater', accent: 'crimson' },
  pavise: { kind: 'pavise', straps: 3 },
  orb: { kind: 'orb' },
  quiver: { kind: 'quiver', straps: 5 },
  lantern: { kind: 'lantern' },
  greathelm: { kind: 'greathelm' },
  kettle_hat: { kind: 'kettle' },
  hood: { kind: 'hood' },
  circlet: { kind: 'circlet', straps: 5 },
  scrap_plate: { kind: 'plate', straps: 3 },
  studded_jack: { kind: 'jack', straps: 14 },
  leathers: { kind: 'leathers', straps: 3 },
  robe: { kind: 'robe', accent: 'crimson' },
  shroud: { kind: 'shroud' },
  gauntlets: { kind: 'gauntlets' },
  bracers: { kind: 'bracers', straps: 3 },
  wraps: { kind: 'wraps', straps: 5 },
  sabatons: { kind: 'sabatons' },
  riding_boots: { kind: 'boots', straps: 2 },
  soft_treads: { kind: 'treads', straps: 4 },
  girdle: { kind: 'girdle' },
  sash: { kind: 'sash', accent: 'crimson' },
  bandolier: { kind: 'bandolier', straps: 3 },
  talisman: { kind: 'talisman' },
  locket: { kind: 'locket' },
  band: { kind: 'band' },
  signet: { kind: 'signet', accent: 'crimson' },
};

/** Default painter per category (an unknown family of that category). */
export const CATEGORY_PAINT: Readonly<Record<BaseCategory, FamilyPaint>> = {
  w1: { kind: 'blade', len: 122, head: 0.85 }, w2: { kind: 'blade', len: 156, head: 1.15 },
  w2ranged: { kind: 'bow', len: 150 }, w1caster: { kind: 'wand', len: 102 }, w2caster: { kind: 'staff', len: 158 },
  shield: { kind: 'heater' }, focus: { kind: 'orb' }, helm: { kind: 'kettle' }, chest: { kind: 'jack', straps: 12 },
  gloves: { kind: 'gauntlets' }, boots: { kind: 'boots', straps: 2 }, belt: { kind: 'girdle' }, amulet: { kind: 'talisman' },
  ring: { kind: 'band' },
};

/** The painter parameters of a family (falls back to its category). */
export function familyPaint(baseId: string, category: string): FamilyPaint {
  return FAMILY_PAINT[baseId] ?? CATEGORY_PAINT[category as BaseCategory] ?? CATEGORY_PAINT.w2;
}

export interface IconPaintReq { baseId: string; category: string; grain: string; baseTier: 1 | 2 | 3 }

// ───────────────────────────── materials ─────────────────────────────

/** Metal of a base tier: rusted iron → steel → gilded (ART_DIRECTION §9 "Variants"). */
function metalOf(tier: 1 | 2 | 3): Material {
  if (tier === 3) return MAT.gold;
  if (tier === 2) return MAT.steel;
  return { ...MAT.iron, grain: 9, grainColor: 'rgba(110,52,24,0.55)' };
}

function grainMat(grain: string, tier: 1 | 2 | 3): Material {
  switch (grain as Grain) {
    case 'bone': return MAT.bone;
    case 'ashwood': return MAT.wood;
    case 'hide': return MAT.leather;
    case 'cloth': return MAT.rag;
    case 'relic': return tier === 1 ? MAT.rust : MAT.gold;
    default: return metalOf(tier);
  }
}

const accentMat = (a: FamilyPaint['accent']): Material => a === 'gold' ? MAT.gold : a === 'bone' ? MAT.bone : MAT.crimson;

// ───────────────────────────── entry point ─────────────────────────────

/**
 * Paint one family into `ctx`, whose current transform maps the 128 × 128 design box onto the target.
 * Deterministic: the same request always paints the same pixels (artRng per family and tier).
 */
export function paintItemIcon(ctx: CanvasRenderingContext2D, req: IconPaintReq): void {
  const fp = familyPaint(req.baseId, req.category);
  const tier = req.baseTier;
  const P: Painter = { ctx, fp, tier, metal: metalOf(tier), mat: grainMat(req.grain, tier), rng: artRng(`icon:${req.baseId}:${tier}`) };
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  PAINTERS[fp.kind](P);
  ctx.restore();
  tierTally(ctx, tier);
}

interface Painter { ctx: CanvasRenderingContext2D; fp: FamilyPaint; tier: 1 | 2 | 3; metal: Material; mat: Material; rng: ReturnType<typeof artRng> }

/** Small engraved tally (I, II, III) at the lower right: base tiers share a silhouette. */
function tierTally(ctx: CanvasRenderingContext2D, tier: number): void {
  ctx.save();
  for (let i = 0; i < tier; i++) {
    const x = 114 - i * 5;
    ctx.strokeStyle = 'rgba(6,5,6,0.85)';
    ctx.lineWidth = 3.2;
    ctx.beginPath(); ctx.moveTo(x, 110); ctx.lineTo(x, 121); ctx.stroke();
    ctx.strokeStyle = PAL.boneHi;
    ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.moveTo(x, 110.5); ctx.lineTo(x, 120.5); ctx.stroke();
  }
  ctx.restore();
}

/** Run `draw` in the weapon frame: origin at the optical centre (64, 66), +y toward the grip (lower left). */
function diagonal(ctx: CanvasRenderingContext2D, draw: () => void): void {
  ctx.save();
  ctx.translate(64, 66);
  ctx.rotate(Math.PI / 4);
  draw();
  ctx.restore();
}

/** A straight haft from y0 to y1 (weapon frame) of width w. */
function haft(P: Painter, y0: number, y1: number, w: number, mat: Material = MAT.wood): Path2D {
  const p = new Path2D();
  p.rect(-w / 2, y0, w, y1 - y0);
  volume(P.ctx, p, mat, [-w / 2, y0, w, y1 - y0], P.rng);
  return p;
}

/** Leather grip wraps between y0 and y1. */
function wraps(P: Painter, y0: number, y1: number, w: number, n: number): void {
  const { ctx } = P;
  const g = new Path2D();
  g.rect(-w / 2, y0, w, y1 - y0);
  volume(ctx, g, MAT.leather, [-w / 2, y0, w, y1 - y0], P.rng);
  ctx.strokeStyle = 'rgba(20,12,8,0.8)';
  ctx.lineWidth = 1.1;
  for (let i = 1; i < n; i++) {
    const y = y0 + ((y1 - y0) * i) / n;
    ctx.beginPath(); ctx.moveTo(-w / 2, y - 1.5); ctx.lineTo(w / 2, y + 1.5); ctx.stroke();
  }
}

function pommel(P: Painter, y: number, r: number): void {
  const p = ellipsePath(0, y, r, r * 0.9);
  volume(P.ctx, p, P.metal, [-r, y - r, r * 2, r * 2], P.rng);
}

// ───────────────────────────── weapons ─────────────────────────────

function blade(P: Painter): void {
  const L = P.fp.len ?? 150, k = P.fp.head ?? 1;
  diagonal(P.ctx, () => {
    const top = -L / 2, bot = L / 2;
    const grip = L * (L < 110 ? 0.26 : 0.2);
    const guardY = bot - grip - 4;
    const bw = (L < 110 ? 7.5 : 6.2) * k * (L / 120);
    const knife = L < 110;
    // Blade: straight, tapering to the point; a fuller line down the middle.
    const b = knife
      ? poly([-bw, guardY, -bw * 0.9, top + L * 0.25, 0, top, bw * 0.4, top + L * 0.2, bw * 0.8, guardY])
      : poly([-bw, guardY, -bw * 0.85, top + L * 0.12, 0, top, bw * 0.85, top + L * 0.12, bw, guardY]);
    volume(P.ctx, b, knife && P.fp.accent === 'bone' ? MAT.bone : P.metal, [-bw, top, bw * 2, guardY - top], P.rng);
    P.ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    P.ctx.lineWidth = 1;
    P.ctx.beginPath(); P.ctx.moveTo(-bw * 0.15, guardY - 4); P.ctx.lineTo(-bw * 0.1, top + L * 0.16); P.ctx.stroke();
    // Notches (tier I is battered).
    if (P.tier === 1) {
      P.ctx.fillStyle = 'rgba(8,6,6,0.9)';
      for (let i = 0; i < 3; i++) { const y = top + L * (0.3 + i * 0.17); P.ctx.fill(poly([bw * 0.95, y, bw * 0.45, y + 2.5, bw * 0.95, y + 5])); }
    }
    // Crossguard, grip, pommel.
    const gw = knife ? bw * 2.2 : L * 0.17 * k;
    const g = new Path2D();
    g.roundRect(-gw, guardY, gw * 2, 7, 2.5);
    volume(P.ctx, g, P.metal, [-gw, guardY, gw * 2, 7], P.rng);
    wraps(P, guardY + 7, bot - 6, knife ? 7 : 8.5, knife ? 3 : 5);
    pommel(P, bot - 3, knife ? 5 : 6.5);
  });
}

function axe(P: Painter): void {
  const L = P.fp.len ?? 150, k = P.fp.head ?? 1;
  diagonal(P.ctx, () => {
    const top = -L / 2, bot = L / 2;
    haft(P, top + 6, bot, L < 120 ? 7 : 8.5);
    wraps(P, bot - L * 0.18, bot - 2, L < 120 ? 8 : 9.5, 4);
    // Crescent head on +x, back spur on −x.
    const hy = top + L * 0.14, hh = 34 * k, hw = 30 * k;
    const head = blob([3, hy - hh * 0.18, hw * 0.55, hy - hh * 0.62, hw, hy - hh * 0.55, hw * 1.12, hy, hw, hy + hh * 0.55, hw * 0.55, hy + hh * 0.62, 3, hy + hh * 0.22]);
    volume(P.ctx, head, P.metal, [0, hy - hh * 0.62, hw * 1.12, hh * 1.24], P.rng);
    P.ctx.strokeStyle = 'rgba(230,236,245,0.35)';
    P.ctx.lineWidth = 1.6;
    P.ctx.beginPath(); P.ctx.arc(hw * 0.32, hy, hw * 0.78, -0.7, 0.7); P.ctx.stroke();
    const spur = poly([-3, hy - 6, -hw * 0.45, hy - 2, -hw * 0.55, hy + 4, -3, hy + 6]);
    volume(P.ctx, spur, P.metal, [-hw * 0.55, hy - 6, hw * 0.55, 12], P.rng);
  });
}

function maul(P: Painter): void {
  const L = P.fp.len ?? 150, k = P.fp.head ?? 1;
  diagonal(P.ctx, () => {
    const top = -L / 2, bot = L / 2;
    haft(P, top + 20, bot, 9);
    wraps(P, bot - L * 0.2, bot - 2, 10.5, 5);
    const w = 52 * k, h = 30 * k, y = top + 4;
    const head = new Path2D();
    head.roundRect(-w / 2, y, w, h, 4);
    volume(P.ctx, head, P.metal, [-w / 2, y, w, h], P.rng);
    for (const sx of [-1, 1]) {
      const band = new Path2D();
      band.rect(sx * w * 0.32 - 3, y - 1, 6, h + 2);
      volume(P.ctx, band, MAT.black, [sx * w * 0.32 - 3, y - 1, 6, h + 2]);
    }
  });
}

function halberd(P: Painter): void {
  const L = P.fp.len ?? 158;
  diagonal(P.ctx, () => {
    const top = -L / 2, bot = L / 2;
    haft(P, top + 10, bot, 7);
    wraps(P, bot - 30, bot - 4, 8, 3);
    const spike = poly([-3.5, top + 34, 0, top, 3.5, top + 34]);
    volume(P.ctx, spike, P.metal, [-3.5, top, 7, 34], P.rng);
    const hy = top + 38;
    const bladeP = poly([3, hy - 10, 26, hy - 18, 33, hy, 26, hy + 16, 3, hy + 10]);
    volume(P.ctx, bladeP, P.metal, [3, hy - 18, 30, 34], P.rng);
    const hook = poly([-3, hy - 4, -20, hy + 2, -16, hy + 6, -3, hy + 5]);
    volume(P.ctx, hook, P.metal, [-20, hy - 4, 17, 10], P.rng);
  });
}

function scythe(P: Painter): void {
  const L = P.fp.len ?? 154;
  diagonal(P.ctx, () => {
    const top = -L / 2, bot = L / 2;
    haft(P, top + 4, bot, 7.5);
    wraps(P, bot - 34, bot - 20, 9, 3);
    wraps(P, top + L * 0.45, top + L * 0.5, 9, 2);
    const y = top + 8;
    const b = new Path2D();
    b.moveTo(-2, y - 4);
    b.quadraticCurveTo(-34, y - 18, -60, y + 18);
    b.quadraticCurveTo(-30, y + 2, -2, y + 8);
    b.closePath();
    volume(P.ctx, b, P.metal, [-60, y - 18, 58, 36], P.rng, -1);
  });
}

function glaive(P: Painter): void {
  const L = P.fp.len ?? 156;
  diagonal(P.ctx, () => {
    const top = -L / 2, bot = L / 2;
    haft(P, top + 46, bot, 7.5);
    wraps(P, bot - 30, bot - 4, 9, 3);
    const y0 = top + 50;
    const b = new Path2D();
    b.moveTo(-5, y0);
    b.lineTo(-6, top + 20);
    b.quadraticCurveTo(-4, top + 2, 4, top);
    b.quadraticCurveTo(14, top + 18, 9, y0 - 6);
    b.lineTo(5, y0);
    b.closePath();
    volume(P.ctx, b, P.metal, [-6, top, 20, y0 - top], P.rng);
    const collar = new Path2D();
    collar.roundRect(-7, y0 - 2, 14, 7, 2);
    volume(P.ctx, collar, MAT.black, [-7, y0 - 2, 14, 7]);
  });
}

function mace(P: Painter): void {
  const L = P.fp.len ?? 118;
  diagonal(P.ctx, () => {
    const top = -L / 2, bot = L / 2;
    haft(P, top + 26, bot, 7, MAT.iron);
    wraps(P, bot - 30, bot - 4, 8.5, 4);
    pommel(P, bot - 2, 5.5);
    const cy = top + 18;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const f = poly([0, cy, Math.cos(a - 0.25) * 12, cy + Math.sin(a - 0.25) * 12, Math.cos(a) * 21, cy + Math.sin(a) * 21, Math.cos(a + 0.25) * 12, cy + Math.sin(a + 0.25) * 12]);
      volume(P.ctx, f, P.metal, [-21, cy - 21, 42, 42], P.rng);
    }
    const core = ellipsePath(0, cy, 11, 11);
    volume(P.ctx, core, P.metal, [-11, cy - 11, 22, 22], P.rng);
  });
}

function flail(P: Painter): void {
  const L = P.fp.len ?? 116, links = P.fp.straps ?? 4;
  diagonal(P.ctx, () => {
    const bot = L / 2;
    haft(P, bot - 52, bot, 8);
    wraps(P, bot - 28, bot - 3, 9.5, 4);
    pommel(P, bot - 54, 5.5);
    // Chain hanging toward the upper right, then the spiked ball.
    let x = 0, y = bot - 58;
    for (let i = 0; i < links; i++) {
      x += 3.5; y -= 9;
      const l = ellipsePath(x, y, 3.2, 5.2, 0.3);
      P.ctx.lineWidth = 2.4;
      outline(P.ctx, l, 2.6, PAL.outline);
      P.ctx.strokeStyle = PAL.ironHi;
      P.ctx.lineWidth = 1.4;
      P.ctx.stroke(l);
    }
    const bx = x + 8, by = y - 20, r = 15;
    P.ctx.fillStyle = PAL.ironLo;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const s = poly([bx + Math.cos(a - 0.3) * r * 0.8, by + Math.sin(a - 0.3) * r * 0.8, bx + Math.cos(a) * (r + 8), by + Math.sin(a) * (r + 8), bx + Math.cos(a + 0.3) * r * 0.8, by + Math.sin(a + 0.3) * r * 0.8]);
      volume(P.ctx, s, P.metal, [bx - r - 8, by - r - 8, (r + 8) * 2, (r + 8) * 2]);
    }
    const ball = ellipsePath(bx, by, r, r);
    volume(P.ctx, ball, P.metal, [bx - r, by - r, r * 2, r * 2], P.rng);
  });
}

function sickle(P: Painter): void {
  const L = P.fp.len ?? 104;
  diagonal(P.ctx, () => {
    const bot = L / 2;
    haft(P, bot - 40, bot, 9);
    wraps(P, bot - 36, bot - 3, 10, 4);
    const y = bot - 42;
    const b = new Path2D();
    b.moveTo(-4, y + 2);
    b.bezierCurveTo(-6, y - 40, 30, y - 66, 48, y - 46);
    b.bezierCurveTo(28, y - 52, 6, y - 34, 4, y + 2);
    b.closePath();
    volume(P.ctx, b, P.metal, [-6, y - 66, 54, 68], P.rng);
  });
}

function talon(P: Painter): void {
  const n = P.fp.straps ?? 3;
  diagonal(P.ctx, () => {
    const g = new Path2D();
    g.roundRect(-14, 18, 28, 22, 6);
    volume(P.ctx, g, MAT.leather, [-14, 18, 28, 22], P.rng);
    for (let i = 0; i < n; i++) {
      const x = (i - (n - 1) / 2) * 9;
      const c = new Path2D();
      c.moveTo(x - 3.5, 20);
      c.quadraticCurveTo(x - 6, -14, x + 8, -40);
      c.quadraticCurveTo(x + 2, -12, x + 3.5, 20);
      c.closePath();
      volume(P.ctx, c, P.metal, [x - 6, -40, 14, 60], P.rng);
    }
    const bar = new Path2D();
    bar.roundRect(-16, 14, 32, 7, 2);
    volume(P.ctx, bar, P.metal, [-16, 14, 32, 7]);
  });
}

function bow(P: Painter): void {
  const L = P.fp.len ?? 150;
  diagonal(P.ctx, () => {
    const h = L / 2;
    const limb = new Path2D();
    limb.moveTo(2, -h);
    limb.quadraticCurveTo(-34, 0, 2, h);
    limb.quadraticCurveTo(-26, 0, 2, -h);
    limb.closePath();
    volume(P.ctx, limb, P.mat === MAT.wood ? MAT.wood : MAT.wood, [-34, -h, 36, L], P.rng);
    P.ctx.strokeStyle = 'rgba(225,215,190,0.9)';
    P.ctx.lineWidth = 1.2;
    P.ctx.beginPath(); P.ctx.moveTo(2, -h + 2); P.ctx.lineTo(2, h - 2); P.ctx.stroke();
    wraps(P, -10, 10, 7, 3);
  });
}

function crossbow(P: Painter): void {
  const L = P.fp.len ?? 140;
  diagonal(P.ctx, () => {
    const h = L / 2;
    const stock = new Path2D();
    stock.moveTo(-6, -h + 20); stock.lineTo(6, -h + 20); stock.lineTo(8, h - 8); stock.lineTo(-10, h); stock.lineTo(-8, h - 30); stock.closePath();
    volume(P.ctx, stock, MAT.wood, [-10, -h + 20, 18, L - 20], P.rng);
    const prod = new Path2D();
    prod.moveTo(-46, -h + 34);
    prod.quadraticCurveTo(0, -h + 6, 46, -h + 34);
    prod.quadraticCurveTo(0, -h + 16, -46, -h + 34);
    prod.closePath();
    volume(P.ctx, prod, P.metal, [-46, -h + 6, 92, 30], P.rng);
    P.ctx.strokeStyle = 'rgba(225,215,190,0.85)';
    P.ctx.lineWidth = 1.1;
    P.ctx.beginPath(); P.ctx.moveTo(-45, -h + 34); P.ctx.lineTo(0, -h + 46); P.ctx.lineTo(45, -h + 34); P.ctx.stroke();
    const bolt = poly([-1.5, -h + 44, 0, -h - 2, 1.5, -h + 44]);
    volume(P.ctx, bolt, P.metal, [-1.5, -h - 2, 3, 46]);
  });
}

function staff(P: Painter): void {
  const L = P.fp.len ?? 158;
  diagonal(P.ctx, () => {
    const top = -L / 2, bot = L / 2;
    const s = new Path2D();
    s.moveTo(-4, bot);
    s.bezierCurveTo(-6, bot - L * 0.3, 2, top + L * 0.4, -3, top + 22);
    s.lineTo(4, top + 22);
    s.bezierCurveTo(8, top + L * 0.4, 1, bot - L * 0.3, 4, bot);
    s.closePath();
    volume(P.ctx, s, MAT.wood, [-6, top + 22, 14, L - 22], P.rng);
    // Crook with an ember stone.
    const crook = new Path2D();
    crook.moveTo(-4, top + 26);
    crook.bezierCurveTo(-22, top + 6, 2, top - 6, 14, top + 10);
    crook.bezierCurveTo(4, top + 2, -10, top + 8, 4, top + 26);
    crook.closePath();
    volume(P.ctx, crook, MAT.wood, [-22, top - 6, 36, 32], P.rng);
    P.ctx.fillStyle = radial(P.ctx, 3, top + 14, 0, 8, [[0, PAL.emberCore], [0.4, PAL.ember], [1, 'rgba(255,122,42,0)']]);
    P.ctx.beginPath(); P.ctx.arc(3, top + 14, 8, 0, Math.PI * 2); P.ctx.fill();
    wraps(P, 8, 24, 9, 3);
  });
}

function wand(P: Painter): void {
  const L = P.fp.len ?? 102;
  diagonal(P.ctx, () => {
    const top = -L / 2, bot = L / 2;
    const s = poly([-4, bot, -2.5, top + 20, 2.5, top + 20, 4, bot]);
    volume(P.ctx, s, MAT.bone, [-4, top + 20, 8, L - 20], P.rng);
    for (let i = 0; i < 3; i++) {
      const y = top + 26 + i * 16;
      const k = ellipsePath(0, y, 6, 4);
      volume(P.ctx, k, MAT.bone, [-6, y - 4, 12, 8], P.rng);
    }
    const skull = ellipsePath(0, top + 12, 10, 11);
    volume(P.ctx, skull, MAT.bone, [-10, top + 1, 20, 22], P.rng);
    P.ctx.fillStyle = 'rgba(10,8,8,0.9)';
    P.ctx.beginPath(); P.ctx.ellipse(-3.5, top + 12, 2.6, 3, 0, 0, Math.PI * 2); P.ctx.ellipse(3.5, top + 12, 2.6, 3, 0, 0, Math.PI * 2); P.ctx.fill();
    wraps(P, bot - 24, bot - 2, 8, 3);
  });
}

function scepter(P: Painter): void {
  const L = P.fp.len ?? 120;
  diagonal(P.ctx, () => {
    const top = -L / 2, bot = L / 2;
    haft(P, top + 24, bot, 6.5, P.metal);
    wraps(P, bot - 30, bot - 6, 8, 4);
    pommel(P, bot - 3, 6);
    for (let i = 0; i < 5; i++) {
      const x = (i - 2) * 6;
      const pr = poly([x - 3, top + 24, x, top + (i % 2 ? 6 : 0), x + 3, top + 24]);
      volume(P.ctx, pr, P.metal, [x - 3, top, 6, 24], P.rng);
    }
    const ring = new Path2D();
    ring.roundRect(-15, top + 20, 30, 8, 3);
    volume(P.ctx, ring, P.metal, [-15, top + 20, 30, 8], P.rng);
    P.ctx.fillStyle = radial(P.ctx, 0, top + 13, 0, 6, [[0, '#fff2c8'], [0.5, '#c2304a'], [1, 'rgba(120,20,30,0)']]);
    P.ctx.beginPath(); P.ctx.arc(0, top + 13, 6, 0, Math.PI * 2); P.ctx.fill();
  });
}

// ───────────────────────────── shields and foci ─────────────────────────────

function buckler(P: Painter): void {
  const r = 44 * (P.fp.head ?? 0.85);
  const p = ellipsePath(64, 64, r, r * 1.02);
  volume(P.ctx, p, P.metal, [64 - r, 64 - r, r * 2, r * 2], P.rng);
  const rim = ellipsePath(64, 64, r * 0.82, r * 0.84);
  P.ctx.strokeStyle = 'rgba(6,5,6,0.6)';
  P.ctx.lineWidth = 2;
  P.ctx.stroke(rim);
  const boss = ellipsePath(62, 62, r * 0.3, r * 0.3);
  volume(P.ctx, boss, P.metal, [62 - r * 0.3, 62 - r * 0.3, r * 0.6, r * 0.6], P.rng);
}

function heater(P: Painter): void {
  const p = new Path2D();
  p.moveTo(22, 20); p.lineTo(106, 20); p.lineTo(104, 62);
  p.quadraticCurveTo(98, 98, 64, 118); p.quadraticCurveTo(30, 98, 24, 62); p.closePath();
  volume(P.ctx, p, MAT.wood, [22, 20, 84, 98], P.rng);
  P.ctx.save();
  P.ctx.clip(p);
  const band = poly([22, 20, 64, 20, 64, 120, 22, 120]);
  volume(P.ctx, band, accentMat(P.fp.accent), [22, 20, 42, 100], P.rng);
  P.ctx.restore();
  P.ctx.lineWidth = 5;
  P.ctx.strokeStyle = PAL.ironLo;
  P.ctx.stroke(p);
  P.ctx.lineWidth = 2;
  P.ctx.strokeStyle = PAL.ironHi;
  P.ctx.stroke(p);
}

function pavise(P: Painter): void {
  const p = new Path2D();
  p.roundRect(30, 10, 68, 110, [14, 14, 6, 6]);
  volume(P.ctx, p, MAT.wood, [30, 10, 68, 110], P.rng);
  const n = P.fp.straps ?? 3;
  for (let i = 0; i < n; i++) {
    const y = 26 + i * (84 / Math.max(1, n - 1));
    const b = new Path2D();
    b.rect(30, y - 3, 68, 6);
    volume(P.ctx, b, P.metal, [30, y - 3, 68, 6]);
  }
  const ridge = new Path2D();
  ridge.rect(60, 12, 8, 106);
  volume(P.ctx, ridge, MAT.wood, [60, 12, 8, 106]);
}

function orb(P: Painter): void {
  const p = ellipsePath(64, 60, 38, 38);
  P.ctx.fillStyle = radial(P.ctx, 52, 46, 2, 44, [[0, '#d8dce8'], [0.35, '#7c8496'], [0.75, '#343846'], [1, '#14151c']]);
  P.ctx.fill(p);
  P.ctx.save();
  P.ctx.clip(p);
  P.ctx.globalAlpha = 0.35;
  for (let i = 0; i < 5; i++) {
    P.ctx.fillStyle = 'rgba(230,230,245,0.6)';
    P.ctx.beginPath(); P.ctx.ellipse(44 + P.rng.range(0, 40), 40 + P.rng.range(0, 40), P.rng.range(8, 16), P.rng.range(3, 6), P.rng.range(-0.5, 0.5), 0, Math.PI * 2); P.ctx.fill();
  }
  P.ctx.restore();
  outline(P.ctx, p, 1.4, PAL.outline);
  const cradle = new Path2D();
  cradle.moveTo(30, 82); cradle.quadraticCurveTo(64, 116, 98, 82); cradle.lineTo(92, 80); cradle.quadraticCurveTo(64, 104, 36, 80); cradle.closePath();
  volume(P.ctx, cradle, P.metal, [30, 80, 68, 30], P.rng);
}

function quiver(P: Painter): void {
  P.ctx.save();
  P.ctx.translate(64, 66);
  P.ctx.rotate(0.45);
  const n = P.fp.straps ?? 5;
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) / 2) * 6;
    P.ctx.strokeStyle = PAL.woodHi;
    P.ctx.lineWidth = 2;
    P.ctx.beginPath(); P.ctx.moveTo(x, -40); P.ctx.lineTo(x, -20); P.ctx.stroke();
    const f = poly([x - 4, -58, x, -44, x + 4, -58, x, -40]);
    volume(P.ctx, f, i % 2 ? MAT.bone : MAT.crimson, [x - 4, -58, 8, 18]);
  }
  const tube = new Path2D();
  tube.roundRect(-20, -26, 40, 84, [6, 6, 12, 12]);
  volume(P.ctx, tube, MAT.leather, [-20, -26, 40, 84], P.rng);
  for (const y of [-18, 44]) {
    const b = new Path2D();
    b.rect(-21, y, 42, 6);
    volume(P.ctx, b, MAT.hide, [-21, y, 42, 6]);
  }
  P.ctx.restore();
}

function lantern(P: Painter): void {
  const cage = new Path2D();
  cage.roundRect(38, 34, 52, 70, 8);
  P.ctx.fillStyle = radial(P.ctx, 64, 70, 2, 40, [[0, PAL.emberCore], [0.3, PAL.ember], [0.8, 'rgba(120,40,10,0.6)'], [1, 'rgba(40,12,4,0.4)']]);
  P.ctx.fill(cage);
  P.ctx.strokeStyle = PAL.ironLo;
  P.ctx.lineWidth = 4;
  P.ctx.stroke(cage);
  P.ctx.strokeStyle = PAL.iron;
  P.ctx.lineWidth = 2.5;
  for (const x of [52, 64, 76]) { P.ctx.beginPath(); P.ctx.moveTo(x, 34); P.ctx.lineTo(x, 104); P.ctx.stroke(); }
  const cap = poly([34, 36, 64, 16, 94, 36]);
  volume(P.ctx, cap, P.metal, [34, 16, 60, 20], P.rng);
  const base = new Path2D();
  base.roundRect(34, 102, 60, 10, 3);
  volume(P.ctx, base, P.metal, [34, 102, 60, 10]);
  P.ctx.strokeStyle = PAL.iron;
  P.ctx.lineWidth = 3;
  P.ctx.beginPath(); P.ctx.arc(64, 16, 9, Math.PI, 0); P.ctx.stroke();
}

// ───────────────────────────── helms ─────────────────────────────

function greathelm(P: Painter): void {
  const p = new Path2D();
  p.moveTo(30, 34); p.quadraticCurveTo(62, 12, 98, 30); p.lineTo(100, 104); p.quadraticCurveTo(64, 114, 28, 102); p.closePath();
  volume(P.ctx, p, P.metal, [28, 12, 72, 102], P.rng);
  P.ctx.fillStyle = 'rgba(6,5,6,0.95)';
  P.ctx.fill(poly([30, 56, 78, 54, 78, 60, 30, 62]));
  P.ctx.fill(poly([50, 66, 54, 66, 54, 90, 50, 90]));
  for (let i = 0; i < 5; i++) { P.ctx.beginPath(); P.ctx.arc(40 + i * 7, 76, 1.6, 0, Math.PI * 2); P.ctx.fill(); }
  const rivets = PAL.ironHi;
  P.ctx.fillStyle = rivets;
  for (let i = 0; i < 6; i++) { P.ctx.beginPath(); P.ctx.arc(34 + i * 12, 44 - (i > 2 ? (5 - i) : i) * 1.5, 1.6, 0, Math.PI * 2); P.ctx.fill(); }
}

function kettle(P: Painter): void {
  const brim = ellipsePath(62, 80, 54, 16, -0.05);
  volume(P.ctx, brim, P.metal, [8, 64, 108, 32], P.rng);
  const dome = new Path2D();
  dome.moveTo(30, 80); dome.bezierCurveTo(28, 30, 96, 26, 96, 80); dome.closePath();
  volume(P.ctx, dome, P.metal, [28, 30, 68, 50], P.rng);
  const band = new Path2D();
  band.moveTo(30, 74); band.quadraticCurveTo(62, 82, 96, 74); band.lineTo(96, 80); band.quadraticCurveTo(62, 88, 30, 80); band.closePath();
  volume(P.ctx, band, MAT.leather, [30, 74, 66, 14]);
}

function hood(P: Painter): void {
  const p = blob([64, 14, 96, 30, 106, 70, 100, 112, 64, 120, 26, 112, 20, 70, 32, 30]);
  volume(P.ctx, p, MAT.rag, [20, 14, 86, 106], P.rng);
  const face = blob([58, 44, 82, 52, 86, 82, 70, 104, 48, 98, 40, 70]);
  P.ctx.fillStyle = radial(P.ctx, 62, 74, 4, 34, [[0, '#050405'], [0.7, '#0d0b0c'], [1, '#2a221c']]);
  P.ctx.fill(face);
  P.ctx.fillStyle = 'rgba(255,190,110,0.5)';
  P.ctx.beginPath(); P.ctx.arc(56, 70, 1.8, 0, Math.PI * 2); P.ctx.arc(70, 70, 1.8, 0, Math.PI * 2); P.ctx.fill();
}

function circlet(P: Painter): void {
  const n = P.fp.straps ?? 5;
  const back = ellipsePath(64, 72, 44, 18);
  P.ctx.lineWidth = 9;
  P.ctx.strokeStyle = PAL.boneLo;
  P.ctx.stroke(back);
  P.ctx.lineWidth = 6;
  P.ctx.strokeStyle = PAL.bone;
  P.ctx.stroke(back);
  for (let i = 0; i < n; i++) {
    const a = Math.PI * (0.15 + (0.7 * i) / Math.max(1, n - 1));
    const x = 64 - Math.cos(a) * 44, y = 72 + Math.sin(a) * 18;
    const spike = poly([x - 5, y, x, y - 26 - (i === (n - 1) / 2 ? 8 : 0), x + 5, y]);
    volume(P.ctx, spike, MAT.bone, [x - 5, y - 34, 10, 34], P.rng);
  }
}

// ───────────────────────────── chests ─────────────────────────────

function torso(): Path2D {
  return blob([40, 18, 64, 24, 88, 18, 108, 30, 100, 56, 96, 112, 64, 118, 32, 112, 28, 56, 20, 30]);
}

function chestPlate(P: Painter): void {
  const p = torso();
  volume(P.ctx, p, P.metal, [20, 18, 88, 100], P.rng);
  const n = P.fp.straps ?? 3;
  P.ctx.save();
  P.ctx.clip(p);
  for (let i = 0; i < n; i++) {
    const y = 74 + i * 12;
    P.ctx.strokeStyle = 'rgba(6,5,6,0.75)';
    P.ctx.lineWidth = 2;
    P.ctx.beginPath(); P.ctx.moveTo(26, y); P.ctx.quadraticCurveTo(64, y + 7, 102, y); P.ctx.stroke();
  }
  P.ctx.fillStyle = 'rgba(110,52,24,0.45)';
  for (let i = 0; i < 8; i++) { P.ctx.beginPath(); P.ctx.ellipse(P.rng.range(30, 98), P.rng.range(30, 110), P.rng.range(3, 8), P.rng.range(2, 5), 0, 0, Math.PI * 2); P.ctx.fill(); }
  P.ctx.restore();
  for (const sx of [1, -1]) {
    const pa = blob([64 - sx * 44, 22, 64 - sx * 22, 26, 64 - sx * 26, 46, 64 - sx * 46, 44]);
    volume(P.ctx, pa, P.metal, [20, 22, 88, 26], P.rng);
  }
}

function jack(P: Painter): void {
  const p = torso();
  volume(P.ctx, p, MAT.leather, [20, 18, 88, 100], P.rng);
  const n = P.fp.straps ?? 14;
  P.ctx.save();
  P.ctx.clip(p);
  for (let i = 0; i < n; i++) {
    const x = 34 + (i % 5) * 15 + ((i / 5) | 0) % 2 * 7, y = 40 + ((i / 5) | 0) * 22;
    P.ctx.fillStyle = PAL.ironLo;
    P.ctx.beginPath(); P.ctx.arc(x + 0.6, y + 0.6, 3, 0, Math.PI * 2); P.ctx.fill();
    P.ctx.fillStyle = PAL.ironHi;
    P.ctx.beginPath(); P.ctx.arc(x, y, 2.2, 0, Math.PI * 2); P.ctx.fill();
  }
  P.ctx.restore();
  P.ctx.strokeStyle = 'rgba(20,12,8,0.8)';
  P.ctx.lineWidth = 1.5;
  P.ctx.beginPath(); P.ctx.moveTo(64, 26); P.ctx.lineTo(62, 116); P.ctx.stroke();
}

function leathers(P: Painter): void {
  const p = torso();
  volume(P.ctx, p, MAT.hide, [20, 18, 88, 100], P.rng);
  const n = P.fp.straps ?? 3;
  for (let i = 0; i < n; i++) {
    const s = new Path2D();
    const y = 50 + i * 18;
    s.moveTo(30, y); s.lineTo(98, y - 8); s.lineTo(98, y - 2); s.lineTo(30, y + 6); s.closePath();
    volume(P.ctx, s, MAT.leather, [30, y - 8, 68, 14]);
    const b = new Path2D();
    b.rect(58, y - 6, 9, 10);
    volume(P.ctx, b, P.metal, [58, y - 6, 9, 10]);
  }
}

function robe(P: Painter): void {
  const p = blob([44, 12, 64, 20, 84, 12, 104, 28, 98, 70, 110, 122, 64, 126, 18, 122, 30, 70, 24, 28]);
  volume(P.ctx, p, MAT.robe, [18, 12, 92, 114], P.rng);
  const sash = poly([36, 60, 92, 52, 94, 62, 38, 70]);
  volume(P.ctx, sash, accentMat(P.fp.accent), [36, 52, 58, 18], P.rng);
  P.ctx.strokeStyle = 'rgba(6,5,6,0.55)';
  P.ctx.lineWidth = 1.4;
  for (const x of [48, 64, 80]) { P.ctx.beginPath(); P.ctx.moveTo(x, 74); P.ctx.quadraticCurveTo(x - 4, 100, x - 2, 122); P.ctx.stroke(); }
}

function shroud(P: Painter): void {
  const p = blob([30, 16, 70, 10, 102, 22, 108, 76, 96, 120, 64, 112, 34, 122, 18, 80]);
  volume(P.ctx, p, { ...MAT.bone, base: '#b8ae96', hi: '#ddd4bf', lo: '#5e5644' }, [18, 10, 90, 112], P.rng);
  P.ctx.strokeStyle = 'rgba(60,52,40,0.55)';
  P.ctx.lineWidth = 1.3;
  for (let i = 0; i < 5; i++) { P.ctx.beginPath(); P.ctx.moveTo(30 + i * 15, 20 + i * 2); P.ctx.quadraticCurveTo(40 + i * 12, 70, 34 + i * 14, 116); P.ctx.stroke(); }
}

// ───────────────────────────── gloves and boots ─────────────────────────────

function hand(): Path2D {
  return blob([34, 30, 58, 22, 86, 26, 94, 50, 92, 78, 82, 104, 58, 112, 38, 98, 22, 72, 26, 48]);
}

function gauntlets(P: Painter): void {
  const cuff = new Path2D();
  cuff.moveTo(58, 82); cuff.lineTo(108, 92); cuff.lineTo(104, 122); cuff.lineTo(54, 114); cuff.closePath();
  volume(P.ctx, cuff, P.metal, [54, 82, 54, 40], P.rng);
  const p = hand();
  volume(P.ctx, p, P.metal, [22, 22, 72, 90], P.rng);
  P.ctx.strokeStyle = 'rgba(6,5,6,0.7)';
  P.ctx.lineWidth = 1.8;
  for (let i = 0; i < 4; i++) { P.ctx.beginPath(); P.ctx.moveTo(32 + i * 14, 30); P.ctx.lineTo(30 + i * 13, 62); P.ctx.stroke(); }
  for (let i = 0; i < 3; i++) { P.ctx.beginPath(); P.ctx.moveTo(28, 66 + i * 10); P.ctx.quadraticCurveTo(60, 72 + i * 10, 92, 64 + i * 10); P.ctx.stroke(); }
}

function bracers(P: Painter): void {
  const n = P.fp.straps ?? 3;
  for (const off of [0, 1]) {
    const x = 26 + off * 30, y = 18 + off * 10;
    const p = new Path2D();
    p.moveTo(x, y); p.lineTo(x + 34, y + 4); p.lineTo(x + 40, y + 96); p.lineTo(x + 4, y + 92); p.closePath();
    volume(P.ctx, p, MAT.leather, [x, y, 40, 96], P.rng);
    for (let i = 0; i < n; i++) {
      const sy = y + 20 + i * 26;
      const s = new Path2D();
      s.rect(x + 1, sy, 37, 6);
      volume(P.ctx, s, MAT.hide, [x + 1, sy, 37, 6]);
      P.ctx.fillStyle = PAL.ironHi;
      P.ctx.fillRect(x + 30, sy + 1, 4, 4);
    }
  }
}

function wrapsIcon(P: Painter): void {
  const p = hand();
  volume(P.ctx, p, { ...MAT.rag, base: '#7a6e5a', hi: '#a89a80', lo: '#3a3226' }, [22, 22, 72, 90], P.rng);
  const n = P.fp.straps ?? 5;
  P.ctx.save();
  P.ctx.clip(p);
  P.ctx.strokeStyle = 'rgba(40,32,24,0.7)';
  P.ctx.lineWidth = 1.6;
  for (let i = 0; i < n * 2; i++) { P.ctx.beginPath(); P.ctx.moveTo(10, 20 + i * 10); P.ctx.lineTo(110, 34 + i * 10); P.ctx.stroke(); }
  P.ctx.restore();
  P.ctx.strokeStyle = 'rgba(122,26,28,0.7)';
  P.ctx.lineWidth = 2;
  P.ctx.beginPath(); P.ctx.moveTo(60, 108); P.ctx.quadraticCurveTo(80, 116, 96, 124); P.ctx.stroke();
}

function bootShape(): Path2D {
  return blob([52, 10, 84, 12, 86, 70, 112, 92, 114, 116, 62, 118, 40, 112, 44, 70, 48, 30]);
}

function sabatons(P: Painter): void {
  const p = bootShape();
  volume(P.ctx, p, P.metal, [40, 10, 74, 108], P.rng);
  P.ctx.strokeStyle = 'rgba(6,5,6,0.7)';
  P.ctx.lineWidth = 1.8;
  for (let i = 0; i < 4; i++) { P.ctx.beginPath(); P.ctx.moveTo(64 + i * 10, 84 + i * 4); P.ctx.quadraticCurveTo(70 + i * 10, 100, 64 + i * 12, 116); P.ctx.stroke(); }
  for (let i = 0; i < 3; i++) { P.ctx.beginPath(); P.ctx.moveTo(46, 26 + i * 18); P.ctx.lineTo(86, 28 + i * 18); P.ctx.stroke(); }
}

function boots(P: Painter): void {
  const p = bootShape();
  volume(P.ctx, p, MAT.leather, [40, 10, 74, 108], P.rng);
  const n = P.fp.straps ?? 2;
  for (let i = 0; i < n; i++) {
    const y = 28 + i * 22;
    const s = poly([44, y, 88, y - 2, 88, y + 5, 44, y + 7]);
    volume(P.ctx, s, MAT.hide, [44, y - 2, 44, 9]);
    P.ctx.fillStyle = PAL.ironHi;
    P.ctx.fillRect(76, y, 5, 5);
  }
  const sole = poly([40, 112, 114, 112, 114, 120, 40, 120]);
  volume(P.ctx, sole, MAT.black, [40, 112, 74, 8]);
}

function treads(P: Painter): void {
  const p = blob([50, 40, 82, 40, 86, 76, 112, 96, 112, 116, 60, 118, 42, 110, 46, 76]);
  volume(P.ctx, p, MAT.rag, [42, 40, 70, 78], P.rng);
  const n = P.fp.straps ?? 4;
  P.ctx.strokeStyle = 'rgba(20,16,12,0.7)';
  P.ctx.lineWidth = 1.6;
  for (let i = 0; i < n; i++) { P.ctx.beginPath(); P.ctx.moveTo(48, 50 + i * 12); P.ctx.lineTo(84, 46 + i * 12); P.ctx.stroke(); }
}

// ───────────────────────────── belts and jewellery ─────────────────────────────

function beltArc(P: Painter, mat: Material): Path2D {
  const p = new Path2D();
  p.moveTo(10, 56); p.quadraticCurveTo(64, 96, 118, 56); p.lineTo(118, 76); p.quadraticCurveTo(64, 116, 10, 76); p.closePath();
  volume(P.ctx, p, mat, [10, 56, 108, 50], P.rng);
  return p;
}

function girdle(P: Painter): void {
  beltArc(P, MAT.leather);
  const b = new Path2D();
  b.roundRect(50, 70, 28, 26, 4);
  P.ctx.lineWidth = 5;
  P.ctx.strokeStyle = PAL.ironLo;
  P.ctx.stroke(b);
  P.ctx.lineWidth = 2.6;
  P.ctx.strokeStyle = P.tier === 3 ? PAL.goldHi : PAL.ironHi;
  P.ctx.stroke(b);
  P.ctx.beginPath(); P.ctx.moveTo(64, 70); P.ctx.lineTo(64, 96); P.ctx.stroke();
}

function sash(P: Painter): void {
  beltArc(P, accentMat(P.fp.accent));
  const knot = blob([56, 74, 72, 72, 76, 86, 62, 92, 52, 86]);
  volume(P.ctx, knot, accentMat(P.fp.accent), [52, 72, 24, 20], P.rng);
  for (const dx of [-6, 8]) {
    const tail = poly([62 + dx, 88, 70 + dx, 88, 74 + dx * 1.5, 124, 60 + dx * 1.5, 122]);
    volume(P.ctx, tail, accentMat(P.fp.accent), [58 + dx, 88, 16, 36], P.rng);
  }
}

function bandolier(P: Painter): void {
  beltArc(P, MAT.leather);
  const n = P.fp.straps ?? 3;
  for (let i = 0; i < n; i++) {
    const x = 34 + i * 30, y = 84 + Math.abs(i - (n - 1) / 2) * -10;
    const glass = new Path2D();
    glass.roundRect(x - 8, y - 8, 16, 26, 6);
    P.ctx.fillStyle = radial(P.ctx, x - 2, y + 4, 1, 14, [[0, '#ffb0a0'], [0.4, '#b02a2a'], [1, '#3a0b0d']]);
    P.ctx.fill(glass);
    outline(P.ctx, glass, 1.3, PAL.outline);
    const cork = new Path2D();
    cork.rect(x - 4, y - 14, 8, 7);
    volume(P.ctx, cork, MAT.wood, [x - 4, y - 14, 8, 7]);
  }
}

function cord(P: Painter, toY: number): void {
  P.ctx.strokeStyle = PAL.leatherLo;
  P.ctx.lineWidth = 3.2;
  P.ctx.beginPath(); P.ctx.moveTo(30, 18); P.ctx.quadraticCurveTo(40, toY - 8, 64, toY); P.ctx.quadraticCurveTo(88, toY - 8, 98, 18); P.ctx.stroke();
  P.ctx.strokeStyle = PAL.leatherHi;
  P.ctx.lineWidth = 1.4;
  P.ctx.stroke();
}

function talisman(P: Painter): void {
  cord(P, 56);
  const p = poly([64, 56, 84, 72, 76, 108, 64, 116, 52, 108, 44, 72]);
  volume(P.ctx, p, MAT.bone, [44, 56, 40, 60], P.rng);
  P.ctx.strokeStyle = 'rgba(70,60,44,0.8)';
  P.ctx.lineWidth = 1.6;
  P.ctx.beginPath(); P.ctx.moveTo(64, 70); P.ctx.lineTo(64, 104); P.ctx.moveTo(54, 84); P.ctx.lineTo(74, 84); P.ctx.stroke();
}

function locket(P: Painter): void {
  P.ctx.strokeStyle = PAL.ironHi;
  P.ctx.lineWidth = 1.6;
  P.ctx.setLineDash([3, 2]);
  P.ctx.beginPath(); P.ctx.moveTo(30, 18); P.ctx.quadraticCurveTo(40, 52, 64, 58); P.ctx.quadraticCurveTo(88, 52, 98, 18); P.ctx.stroke();
  P.ctx.setLineDash([]);
  const p = ellipsePath(64, 84, 20, 25);
  volume(P.ctx, p, { ...MAT.steel, base: '#8a8c88', hi: '#d4d6cc', lo: '#3a3c38' }, [44, 59, 40, 50], P.rng);
  const inner = ellipsePath(64, 84, 13, 17);
  P.ctx.strokeStyle = 'rgba(6,5,6,0.5)';
  P.ctx.lineWidth = 1.4;
  P.ctx.stroke(inner);
}

function ringBody(P: Painter, mat: Material): void {
  const outer = ellipsePath(64, 72, 36, 30, -0.2);
  const inner = ellipsePath(64, 74, 24, 18, -0.2);
  const p = new Path2D();
  p.addPath(outer);
  p.addPath(inner);
  P.ctx.save();
  P.ctx.fillStyle = linear(P.ctx, 28, 40, 100, 104, [[0, mat.hi], [0.5, mat.base], [1, mat.lo]]);
  P.ctx.fill(p, 'evenodd');
  P.ctx.lineWidth = 1.4;
  P.ctx.strokeStyle = PAL.outline;
  P.ctx.stroke(outer);
  P.ctx.stroke(inner);
  P.ctx.restore();
}

function band(P: Painter): void { ringBody(P, P.metal); }

function signet(P: Painter): void {
  ringBody(P, P.metal);
  const face = ellipsePath(64, 44, 20, 14);
  volume(P.ctx, face, accentMat(P.fp.accent), [44, 30, 40, 28], P.rng);
  P.ctx.strokeStyle = 'rgba(30,6,8,0.8)';
  P.ctx.lineWidth = 1.6;
  P.ctx.beginPath(); P.ctx.arc(64, 44, 7, 0, Math.PI * 2); P.ctx.moveTo(64, 37); P.ctx.lineTo(64, 51); P.ctx.stroke();
}

const PAINTERS: Readonly<Record<PainterKind, (P: Painter) => void>> = {
  blade, axe, maul, halberd, scythe, glaive, mace, flail, sickle, talon, bow, crossbow, staff, wand, scepter,
  buckler, heater, pavise, orb, quiver, lantern, greathelm, kettle, hood, circlet,
  plate: chestPlate, jack, leathers, robe, shroud, gauntlets, bracers, wraps: wrapsIcon, sabatons, boots, treads,
  girdle, sash, bandolier, talisman, locket, band, signet,
};

/** Painter kinds present in PAINTERS (tests check every family maps to one). */
export const PAINTER_KINDS: readonly PainterKind[] = Object.keys(PAINTERS) as PainterKind[];
