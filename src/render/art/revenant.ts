/**
 * Revenant (player) part painters: a hooded hollow knight whose gear visibly changes by tier and, from M2 Inc 2, by the
 * item worn (SPEC §11.2: six rig parts; `BaseDef.visual.equip` ids from C's `heroEquipmentVisuals`):
 *   chest: rags | risen_plate | ascendant_plate | scrap_plate | studded_jack   (torso, hips, arms, legs, cloak)
 *   helm:  none (hood) | risen_helm | ascendant_crown | bucket_greathelm | kettle_hat
 *   weapon: rusted_greatsword | risen_greatsword | ascendant_greatsword | grave_maul | watch_halberd
 * Every other item keeps the Hollow look (rags / hood / rusted greatsword). Keys: `rev.<part>.<variant>[.f|.b]`.
 */
import type { AtlasBuilder } from '../paint/atlas';
import { artRng, blob, createPaint, crescent, ellipsePath, folds, glowDot, linear, outline, poly, raggedEdge, speckle, volume, type Paint } from '../paint/canvas';
import { addBillboard, addBone, band, bonePaint, boot, capsule, emberEyes, fist, limb, MAT, plate, voidFace } from './kit';
import { PAL } from './palette';

export type RevChest = 'rags' | 'risen' | 'ascendant' | 'scrap' | 'studded';
export type RevHelm = 'hood' | 'risen' | 'ascendant' | 'bucket' | 'kettle';
export type RevWeapon = 'rusted' | 'risen' | 'ascendant' | 'maul' | 'halberd';
export const REV_CHESTS: RevChest[] = ['rags', 'risen', 'ascendant', 'scrap', 'studded'];
export const REV_HELMS: RevHelm[] = ['hood', 'risen', 'ascendant', 'bucket', 'kettle'];
export const REV_WEAPONS: RevWeapon[] = ['rusted', 'risen', 'ascendant', 'maul', 'halberd'];

/** EquipmentVisuals ids of the Inc 2 rig parts (BaseDef.visual.equip, content/items/bases.ts) → painted variants. */
export const REV_GEAR_IDS = {
  chest: { scrap_plate: 'scrap', studded_jack: 'studded' },
  helm: { bucket_greathelm: 'bucket', kettle_hat: 'kettle' },
  weapon: { grave_maul: 'maul', watch_halberd: 'halberd' },
} as const satisfies { chest: Record<string, RevChest>; helm: Record<string, RevHelm>; weapon: Record<string, RevWeapon> };

const lookup = <T>(table: Readonly<Record<string, T>>, id: string | undefined): T | undefined =>
  id !== undefined && Object.prototype.hasOwnProperty.call(table, id) ? table[id] : undefined;

/** Map EquipmentVisuals strings to painted variants (unknown → base tier, the Hollow look). */
export function revChest(id: string | undefined): RevChest {
  return id === 'risen_plate' ? 'risen' : id === 'ascendant_plate' ? 'ascendant' : lookup<RevChest>(REV_GEAR_IDS.chest, id) ?? 'rags';
}
export function revHelm(id: string | undefined): RevHelm {
  return id === 'risen_helm' ? 'risen' : id === 'ascendant_crown' ? 'ascendant' : lookup<RevHelm>(REV_GEAR_IDS.helm, id) ?? 'hood';
}
export function revWeapon(id: string | undefined): RevWeapon {
  return id === 'risen_greatsword' ? 'risen' : id === 'ascendant_greatsword' ? 'ascendant' : lookup<RevWeapon>(REV_GEAR_IDS.weapon, id) ?? 'rusted';
}

/** Iron studs in a staggered grid, clipped to `clip` (Studded Jack). */
function studs(ctx: CanvasRenderingContext2D, clip: Path2D, x0: number, y0: number, x1: number, y1: number, step: number): void {
  ctx.save(); ctx.clip(clip);
  let row = 0;
  for (let y = y0; y <= y1; y += step, row++) {
    for (let x = x0 + (row % 2) * step * 0.5; x <= x1; x += step) {
      ctx.fillStyle = PAL.ironLo; ctx.beginPath(); ctx.arc(x + 0.15, y + 0.15, 0.62, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = PAL.ironHi; ctx.beginPath(); ctx.arc(x - 0.12, y - 0.12, 0.38, 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.restore();
}

/** Rivets along a plate edge (Scrap Plate). */
function rivets(ctx: CanvasRenderingContext2D, pts: readonly number[]): void {
  for (let i = 0; i < pts.length; i += 2) {
    ctx.fillStyle = '#1a0d06'; ctx.beginPath(); ctx.arc(pts[i] + 0.12, pts[i + 1] + 0.12, 0.5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = PAL.rustHi; ctx.beginPath(); ctx.arc(pts[i] - 0.1, pts[i + 1] - 0.1, 0.28, 0, Math.PI * 2); ctx.fill();
  }
}

/** Torso of the two Inc 2 chest items. */
function gearTorso(ctx: CanvasRenderingContext2D, chest: 'scrap' | 'studded', view: 'f' | 'b', body: Path2D, bx: [number, number, number, number], rng: ReturnType<typeof artRng>): void {
  if (chest === 'studded') {
    volume(ctx, body, MAT.leather, bx, rng);
    studs(ctx, body, 5, 7, 23, 18.5, 2.6);
    folds(ctx, body, [[9, 8, 10, 19], [18, 8, 17.5, 19]], 'rgba(10,6,4,0.45)', 'rgba(160,120,90,0.2)', 0.6);
    // Hide collar and a riveted belt.
    const collar = blob([6, 4.4, 22, 4.4, 24.2, 7.6, 14, 9, 3.8, 7.6]);
    volume(ctx, collar, MAT.hide, [3.8, 4.4, 20.4, 4.6], rng);
    band(ctx, body, 4, 24, 19.3, 2.4, PAL.leatherLo, PAL.leatherHi);
    if (view === 'f') { ctx.fillStyle = PAL.iron; ctx.fillRect(12.8, 18.3, 2.4, 2); }
    return;
  }
  // Scrap Plate: mismatched rusted plates riveted over rags, one heavy pauldron.
  volume(ctx, body, MAT.rag, bx, rng);
  if (view === 'f') {
    const l = blob([6.4, 5.6, 14.2, 5.2, 14.6, 12.4, 12.8, 15.6, 7.2, 14.6, 5.6, 10]);
    const r = blob([13.4, 6.2, 21.4, 5.8, 22.4, 10.4, 20.8, 14.8, 14.8, 15.4, 13.6, 11]);
    const belly = blob([8.2, 14.2, 19.8, 13.8, 19.2, 19.2, 14, 20.4, 8.8, 19.2]);
    plate(ctx, r, [13.4, 5.8, 9, 9.6], 'rust', rng);
    plate(ctx, l, [5.6, 5.2, 9, 10.4], 'iron', rng);
    plate(ctx, belly, [8.2, 13.8, 11.6, 6.6], 'rust', rng);
    rivets(ctx, [7.4, 6.6, 13, 6.3, 14.8, 7, 20.4, 6.8, 9.4, 15.2, 18.6, 14.8, 13.8, 19.4]);
    // A rope strap where a buckle was lost.
    ctx.strokeStyle = PAL.strawLo; ctx.lineWidth = 0.9;
    ctx.beginPath(); ctx.moveTo(6, 12); ctx.quadraticCurveTo(14, 13.5, 22, 11.6); ctx.stroke();
  } else {
    const back = blob([7, 5.2, 21, 5.2, 21.8, 12, 19.4, 18.6, 8.6, 18.6, 6.2, 12]);
    plate(ctx, back, [6.2, 5.2, 15.6, 13.4], 'rust', rng);
    rivets(ctx, [8, 6.4, 20, 6.4, 8.4, 17.4, 19.6, 17.4]);
  }
  const pl = blob([1.2, 9.6, 2.4, 4.2, 6.6, 2.8, 10.2, 5.2, 9.6, 9.8, 5, 11.4]);
  plate(ctx, pl, [1.2, 2.8, 9, 8.6], 'rust', rng);
  rivets(ctx, [4, 5, 7.6, 4.8]);
  const pr = blob([21.6, 6.4, 25.4, 6, 26.6, 9.4, 23.2, 10.6]);
  volume(ctx, pr, MAT.leather, [21.6, 6, 5, 4.6], rng);
}

/** Head of the two Inc 2 helms (the hood stays behind them). */
function gearHead(ctx: CanvasRenderingContext2D, helm: 'bucket' | 'kettle', view: 'f' | 'b', hood: Path2D, rng: ReturnType<typeof artRng>): void {
  if (helm === 'kettle') {
    volume(ctx, hood, MAT.soot, [1.4, 0.3, 12.2, 16.1], rng);
    if (view === 'f') {
      const face = voidFace(ctx, 8.2, 10.4, 3.3, 3.8);
      ctx.save(); ctx.lineWidth = 0.8; ctx.strokeStyle = 'rgba(0,0,0,0.75)'; ctx.stroke(face); ctx.restore();
      emberEyes(ctx, 8.4, 10.8, 2.6, 0.58);
    }
    // Dome and a broad brim (the brim reads from every facing).
    const dome = blob([3.6, 6.2, 4.4, 2.2, 7.6, 0.6, 10.8, 2.2, 11.8, 6.2]);
    plate(ctx, dome, [3.6, 0.6, 8.2, 5.6], 'iron', rng);
    const brim = ellipsePath(7.6, 6.6, 7.3, 2.1);
    plate(ctx, brim, [0.3, 4.5, 14.6, 4.2], 'iron', rng);
    ctx.save(); ctx.clip(dome); ctx.strokeStyle = 'rgba(255,255,255,0.3)'; ctx.lineWidth = 0.5;
    ctx.beginPath(); ctx.moveTo(7.6, 0.8); ctx.lineTo(7.8, 6); ctx.stroke(); ctx.restore();
    return;
  }
  // Bucket Greathelm: a flat-topped iron pot with a cross slit and breathing holes.
  volume(ctx, hood, { ...MAT.soot, line: PAL.outlineSoft }, [1.4, 0.3, 12.2, 16.1], rng);
  const pot = blob([2.8, 2.2, 12.4, 2.2, 12.8, 4, 12.8, 14.2, 7.6, 15.6, 2.4, 14.2, 2.4, 4]);
  plate(ctx, pot, [2.4, 2.2, 10.4, 13.4], 'iron', rng);
  const top = ellipsePath(7.6, 2.4, 5, 1.2);
  ctx.fillStyle = '#6a6e76'; ctx.fill(top);
  ctx.strokeStyle = PAL.outline; ctx.lineWidth = 0.6; ctx.stroke(top);
  band(ctx, pot, 2, 13, 4.4, 1.2, PAL.ironLo, PAL.ironHi);
  if (view === 'f') {
    ctx.fillStyle = '#050304';
    ctx.fillRect(3.4, 7.6, 8.6, 1.2);
    ctx.fillRect(7.1, 7.6, 1, 4.6);
    ctx.fillStyle = 'rgba(255,120,40,0.55)';
    ctx.fillRect(4.2, 7.95, 2.2, 0.5); ctx.fillRect(8.8, 7.95, 2.2, 0.5);
    for (let i = 0; i < 6; i++) { ctx.fillStyle = '#060405'; ctx.beginPath(); ctx.arc(9.6 + (i % 2) * 1.3, 10.4 + Math.floor(i / 2) * 1.3, 0.32, 0, Math.PI * 2); ctx.fill(); }
  } else band(ctx, pot, 2, 13, 9.6, 1, PAL.ironLo, PAL.ironHi);
}

const TORSO = [11, 3.4, 17, 3.4, 22.6, 5, 25.8, 7.6, 25.3, 10.6, 22, 12.4, 20.4, 20.6, 14, 21.6, 7.6, 20.6, 6, 12.4, 2.7, 10.6, 2.2, 7.6, 5.4, 5];

function emberCracks(ctx: CanvasRenderingContext2D, lines: number[][]): void {
  ctx.save();
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = 'rgba(255,90,30,0.35)';
  for (const l of lines) { ctx.beginPath(); ctx.moveTo(l[0], l[1]); for (let i = 2; i < l.length; i += 2) ctx.lineTo(l[i], l[i + 1]); ctx.stroke(); }
  ctx.lineWidth = 0.55;
  ctx.strokeStyle = '#ffb24a';
  for (const l of lines) { ctx.beginPath(); ctx.moveTo(l[0], l[1]); for (let i = 2; i < l.length; i += 2) ctx.lineTo(l[i], l[i + 1]); ctx.stroke(); }
  ctx.restore();
}

function goldTrim(ctx: CanvasRenderingContext2D, path: Path2D, w = 0.9): void {
  ctx.save();
  ctx.clip(path);
  ctx.lineWidth = w * 2;
  ctx.strokeStyle = PAL.gold;
  ctx.stroke(path);
  ctx.lineWidth = w * 0.7;
  ctx.strokeStyle = PAL.goldHi;
  ctx.stroke(path);
  ctx.restore();
  outline(ctx, path, 0.7, PAL.outline);
}

function pauldron(ctx: CanvasRenderingContext2D, cx: number, cy: number, flip: number, tone: 'steel' | 'black'): void {
  const p = blob([cx - 5 * flip, cy + 1.5, cx - 3.6 * flip, cy - 3.2, cx + 1.2 * flip, cy - 4, cx + 4.6 * flip, cy - 1.2, cx + 4.2 * flip, cy + 2.8, cx - 0.5 * flip, cy + 3.6]);
  plate(ctx, p, [cx - 5, cy - 4, 10, 8], tone);
  const lame = blob([cx - 4.4 * flip, cy + 2.6, cx + 3.8 * flip, cy + 2.4, cx + 3.6 * flip, cy + 4.6, cx - 3.8 * flip, cy + 4.9]);
  plate(ctx, lame, [cx - 4.4, cy + 2.4, 8.8, 2.6], tone);
  if (tone === 'black') {
    goldTrim(ctx, p, 0.6);
    // Spikes.
    const s = poly([cx - 1.6 * flip, cy - 3.4, cx - 0.6 * flip, cy - 8.2, cx + 0.6 * flip, cy - 3.7]);
    plate(ctx, s, [cx - 1.6, cy - 8.2, 3.2, 4.8], 'black');
    const s2 = poly([cx + 1.8 * flip, cy - 3.2, cx + 3.6 * flip, cy - 6.6, cx + 3.4 * flip, cy - 2.4]);
    plate(ctx, s2, [cx + 1.8, cy - 6.6, 2, 4.2], 'black');
  }
}

function paintTorso(chest: RevChest, view: 'f' | 'b'): Paint {
  const p = createPaint(28, 23);
  const { ctx } = p;
  const rng = artRng(`rev.torso.${chest}.${view}`);
  const body = blob(TORSO);
  const bx: [number, number, number, number] = [2, 3, 24, 19];
  if (chest === 'scrap' || chest === 'studded') gearTorso(ctx, chest, view, body, bx, rng);
  else if (chest === 'rags') {
    volume(ctx, body, MAT.rag, bx, rng);
    folds(ctx, body, view === 'f' ? [[9, 8, 12, 14, 11, 20], [17, 9, 16, 15, 18, 20], [13, 12, 14, 20]] : [[10, 7, 12, 14, 11, 20], [18, 8, 17, 14, 18, 20]], 'rgba(10,8,6,0.55)', 'rgba(140,115,90,0.25)');
    if (view === 'f') {
      // Baldric for the greatsword.
      ctx.save();
      ctx.clip(body);
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = linear(ctx, 6, 7, 20, 19, [[0, PAL.leatherHi], [1, PAL.leatherLo]]);
      ctx.beginPath(); ctx.moveTo(5, 6.5); ctx.lineTo(21, 19.5); ctx.stroke();
      ctx.lineWidth = 0.5; ctx.strokeStyle = 'rgba(0,0,0,0.6)';
      ctx.beginPath(); ctx.moveTo(5.2, 7.8); ctx.lineTo(20.4, 20.6); ctx.stroke();
      ctx.restore();
    }
    band(ctx, body, 4, 24, 19.3, 2.4, PAL.leather, PAL.leatherHi);
    if (view === 'f') { ctx.fillStyle = PAL.iron; ctx.fillRect(12.8, 18.3, 2.4, 2); ctx.fillStyle = PAL.ironHi; ctx.fillRect(13.1, 18.5, 0.8, 0.6); }
    // Tattered mantle over the shoulders.
    const edge = raggedEdge(rng, 26, 2, 10.5, 9, 2.6);
    const mantle = poly([4.5, 5, 11, 3, 17, 3, 23.5, 5, 26.4, 8.2, ...edge, 1.6, 8.2]);
    volume(ctx, mantle, MAT.soot, [1.6, 3, 24.8, 10], rng);
    folds(ctx, mantle, [[7, 5, 6, 10], [12, 4.5, 12.5, 10.5], [19, 5, 20, 11]], 'rgba(0,0,0,0.5)', 'rgba(120,110,100,0.2)', 0.6);
    // Rusted gorget.
    if (view === 'f') {
      const g = blob([9.6, 3.6, 18.4, 3.6, 17.6, 6.4, 14, 7.4, 10.4, 6.4]);
      plate(ctx, g, [9.6, 3.6, 8.8, 3.8], 'rust', rng);
    }
  } else {
    const tone = chest === 'risen' ? 'steel' : 'black';
    volume(ctx, body, chest === 'risen' ? MAT.soot : MAT.black, bx, rng);
    if (view === 'f') {
      // Mail at the flanks.
      speckle(ctx, body, rng, 70, 'rgba(160,170,180,0.25)', 0.25, 0.45, bx);
      const bp = blob([8, 5.2, 20, 5.2, 21.8, 10, 19.6, 17.6, 14, 19.4, 8.4, 17.6, 6.2, 10]);
      plate(ctx, bp, [6.2, 5.2, 15.6, 14.2], tone, rng);
      // Central ridge.
      ctx.save(); ctx.clip(bp);
      ctx.strokeStyle = tone === 'steel' ? 'rgba(240,245,255,0.7)' : 'rgba(150,140,170,0.6)'; ctx.lineWidth = 0.6;
      ctx.beginPath(); ctx.moveTo(13.6, 5.6); ctx.quadraticCurveTo(13.2, 12, 13.8, 19); ctx.stroke();
      ctx.strokeStyle = 'rgba(0,0,0,0.5)';
      ctx.beginPath(); ctx.moveTo(14.4, 5.6); ctx.quadraticCurveTo(14.2, 12, 14.6, 19); ctx.stroke();
      ctx.restore();
      if (chest === 'ascendant') {
        goldTrim(ctx, bp, 0.7);
        // Sun sigil.
        ctx.save();
        ctx.translate(14, 10.5);
        ctx.strokeStyle = PAL.goldHi; ctx.lineWidth = 0.5;
        for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; ctx.beginPath(); ctx.moveTo(Math.cos(a) * 1.4, Math.sin(a) * 1.4); ctx.lineTo(Math.cos(a) * 2.8, Math.sin(a) * 2.8); ctx.stroke(); }
        ctx.fillStyle = PAL.gold; ctx.beginPath(); ctx.arc(0, 0, 1.3, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ff9a3a'; ctx.beginPath(); ctx.arc(0, 0, 0.6, 0, Math.PI * 2); ctx.fill();
        ctx.restore();
        emberCracks(ctx, [[9, 13, 10.5, 14.5, 10, 16.5], [18.5, 12.5, 17.4, 14.2, 18, 16]]);
      }
    } else {
      const bp = blob([7.5, 5.2, 20.5, 5.2, 21.6, 11, 19.6, 18, 14, 19.4, 8.4, 18, 6.4, 11]);
      plate(ctx, bp, [6.4, 5.2, 15.2, 14.2], tone, rng);
      if (chest === 'ascendant') goldTrim(ctx, bp, 0.6);
    }
    // Faulds.
    for (let i = 0; i < 2; i++) {
      const y = 17.4 + i * 1.8;
      const f = blob([7.6 - i * 0.4, y, 20.4 + i * 0.4, y, 20.6 + i * 0.4, y + 2, 7.4 - i * 0.4, y + 2]);
      plate(ctx, f, [7, y, 14, 2], tone);
      if (chest === 'ascendant') goldTrim(ctx, f, 0.35);
    }
    pauldron(ctx, 5.6, 8.2, 1, tone);
    pauldron(ctx, 22.4, 8.2, -1, tone);
    if (view === 'f') {
      const g = blob([10, 3.2, 18, 3.2, 17.4, 5.8, 14, 6.6, 10.6, 5.8]);
      plate(ctx, g, [10, 3.2, 8, 3.4], tone);
      if (chest === 'ascendant') goldTrim(ctx, g, 0.4);
    }
  }
  return p;
}

function paintHead(helm: RevHelm, view: 'f' | 'b'): Paint {
  const p = createPaint(15, 17);
  const { ctx } = p;
  const rng = artRng(`rev.head.${helm}.${view}`);
  const hood = blob([5.6, 0.3, 9.6, 2.6, 13.3, 7.4, 13.6, 13, 11.8, 16.4, 3.4, 16.4, 1.4, 13, 1.4, 7.4, 3.2, 2.8]);
  const hoodMat = helm === 'ascendant' ? MAT.crimson : MAT.soot;
  if (helm === 'bucket' || helm === 'kettle') { gearHead(ctx, helm, view, hood, rng); return p; }
  if (helm === 'hood') {
    volume(ctx, hood, hoodMat, [1.4, 0.3, 12.2, 16.1], rng);
    if (view === 'f') {
      const face = voidFace(ctx, 8.4, 9.8, 3.4, 4.3);
      crescent(ctx, face, -0.9, -0.9, 'rgba(120,105,95,0.55)');
      ctx.save(); ctx.lineWidth = 0.8; ctx.strokeStyle = 'rgba(0,0,0,0.75)'; ctx.stroke(face); ctx.restore();
      emberEyes(ctx, 8.6, 10, 2.7, 0.62);
    } else {
      folds(ctx, hood, [[7, 1.5, 7.6, 9, 7, 16]], 'rgba(0,0,0,0.55)', 'rgba(110,100,95,0.25)', 0.7);
    }
    return p;
  }
  // Hood drapes behind the helm.
  volume(ctx, hood, { ...hoodMat, line: PAL.outlineSoft }, [1.4, 0.3, 12.2, 16.1], rng);
  const tone = helm === 'risen' ? 'steel' : 'black';
  const helmPath = blob([4, 3, 11.4, 3, 12.7, 6, 12.5, 14.2, 7.6, 15.6, 2.7, 14.2, 2.6, 6]);
  plate(ctx, helmPath, [2.6, 3, 10.1, 12.6], tone, rng);
  if (view === 'f') {
    // Visor slit with a faint ember glow inside.
    const slit = blob([3.4, 8, 12, 8, 12, 9.4, 3.4, 9.4]);
    ctx.fillStyle = '#060405';
    ctx.fill(slit);
    const hot = helm === 'ascendant';
    ctx.fillStyle = linear(ctx, 3.4, 0, 12, 0, [[0, 'rgba(255,120,40,0)'], [0.55, hot ? 'rgba(255,170,70,1)' : 'rgba(255,120,40,0.65)'], [0.8, hot ? 'rgba(255,140,50,0.9)' : 'rgba(255,110,30,0.4)'], [1, 'rgba(255,80,20,0)']]);
    ctx.fillRect(4, 8.3, 8, 0.85);
    ctx.fillStyle = '#060405';
    ctx.fillRect(7.6, 9.2, 0.9, 4.6);
    speckle(ctx, helmPath, rng, 6, 'rgba(0,0,0,0.8)', 0.25, 0.35, [8.6, 10.5, 3, 3]);
  }
  ctx.save(); ctx.clip(helmPath);
  ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 0.5;
  ctx.beginPath(); ctx.moveTo(7.4, 3.2); ctx.lineTo(7.6, 8); ctx.stroke();
  ctx.restore();
  if (helm === 'ascendant') {
    // Gold crown with five spikes and a crimson gem.
    const crown = poly([2.4, 6.2, 2.8, 4.6, 3.4, 1.2, 4.6, 4.2, 5.8, 0, 7, 4, 8.2, -0.6 + 0.6, 9.4, 4, 10.6, 0.2, 11.6, 4.2, 12.4, 1.4, 12.8, 4.6, 12.9, 6.2]);
    plate(ctx, crown, [2.4, 0, 10.5, 6.2], 'gold');
    if (view === 'f') { glowDot(ctx, 7.8, 5, 0.75, '#ff3b30', 'rgba(255,40,30,0.5)'); }
  }
  return p;
}

function paintCloak(chest: RevChest, view: 'f' | 'b'): { b: ReturnType<typeof bonePaint> } {
  const b = bonePaint(1, 24, 3, 3);
  const { ctx } = b.p;
  const rng = artRng(`rev.cloak.${chest}.${view}`);
  const bottom = b.y1 + 1;
  const edge = raggedEdge(rng, 23.5, 0.5, bottom - 2, 11, chest === 'ascendant' ? 2 : 3.4);
  const shape = poly([7, 2.2, 17, 2.2, 20.6, 5.4, 22.6, 18, ...edge, 1.4, 18, 3.4, 5.4]);
  const outer = chest === 'rags' || chest === 'scrap' ? MAT.rag : chest === 'risen' || chest === 'studded' ? MAT.soot : MAT.crimson;
  const lining = chest === 'rags' || chest === 'scrap' ? MAT.soot : chest === 'risen' ? MAT.crimson : chest === 'studded' ? MAT.hide : MAT.black;
  const bx: [number, number, number, number] = [0.5, 2.2, 23, bottom];
  if (view === 'b') {
    volume(ctx, shape, outer, bx, rng);
    folds(ctx, shape, [[8, 5, 6, 20, 4, bottom], [12, 4, 12, 20, 11.5, bottom], [16, 5, 18, 20, 20, bottom], [10, 8, 9, 22, 8, bottom - 2]], 'rgba(0,0,0,0.5)', 'rgba(255,240,220,0.12)', 0.9);
    if (chest === 'risen' || chest === 'ascendant') {
      ctx.save(); ctx.clip(shape);
      ctx.strokeStyle = chest === 'risen' ? PAL.crimson : PAL.gold;
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(2, 19); ctx.lineTo(1.2, bottom); ctx.moveTo(22, 19); ctx.lineTo(22.8, bottom); ctx.stroke();
      ctx.restore();
    }
    if (chest === 'ascendant') band(ctx, shape, 0, 24, bottom - 6, 1.4, PAL.gold, PAL.goldHi);
    speckle(ctx, shape, rng, 14, 'rgba(0,0,0,0.35)', 0.4, 0.9, [0, bottom - 8, 24, 8]);
  } else {
    volume(ctx, shape, { ...lining, rim: undefined }, bx, rng);
    folds(ctx, shape, [[8, 5, 6, 20, 4, bottom], [16, 5, 18, 20, 20, bottom]], 'rgba(0,0,0,0.5)', 'rgba(255,240,220,0.08)', 0.9);
    // Darken: the inside of the cloak is in the body's shadow.
    ctx.save(); ctx.clip(shape); ctx.fillStyle = 'rgba(0,0,0,0.35)'; ctx.fillRect(0, 0, 24, bottom); ctx.restore();
  }
  return { b };
}

function paintHips(chest: RevChest, view: 'f' | 'b'): ReturnType<typeof bonePaint> {
  const b = bonePaint(0.34, 18, 2, 1.6);
  const { ctx } = b.p;
  const rng = artRng(`rev.hips.${chest}.${view}`);
  const y0 = b.y0, y1 = b.y1;
  const belt = blob([3, y0 - 1, 15, y0 - 1, 15.4, y0 + 2, 2.6, y0 + 2]);
  if (chest === 'rags' || chest === 'scrap') {
    const e1 = raggedEdge(rng, 13.5, 4.5, y1, 4, 2);
    const flap = poly([4.6, y0, 13.4, y0, ...e1]);
    const side = poly([2.4, y0, 15.6, y0, 15.8, y1 - 3, 2.2, y1 - 3]);
    volume(ctx, side, MAT.soot, [2.2, y0, 13.6, y1 - y0], rng);
    volume(ctx, flap, MAT.rag, [4.5, y0, 9, y1 - y0 + 2], rng);
    folds(ctx, flap, [[7, y0 + 1, 6.5, y1], [10.5, y0 + 1, 11, y1]], 'rgba(0,0,0,0.5)', 'rgba(255,240,220,0.12)', 0.6);
    volume(ctx, belt, MAT.leather, [2.6, y0 - 1, 12.8, 3], rng);
    if (chest === 'scrap') {
      // Two mismatched rusted tassets over the rags.
      for (const [cx, tone] of [[5.4, 'rust'], [12.6, 'iron']] as const) {
        const t = blob([cx - 2.6, y0 + 1, cx + 2.6, y0 + 1, cx + 2.8, y1 - 3, cx - 2.8, y1 - 2.4]);
        plate(ctx, t, [cx - 2.8, y0, 5.6, y1 - y0 - 2], tone, rng);
      }
      rivets(ctx, [5.4, y0 + 2, 12.6, y0 + 2]);
    }
    return b;
  }
  if (chest === 'studded') {
    const skirt = poly([2.8, y0, 15.2, y0, 16, y1 - 1, 2, y1 - 1]);
    volume(ctx, skirt, MAT.leather, [2, y0, 14, y1 - y0], rng);
    studs(ctx, skirt, 3.6, y0 + 2, 14.6, y1 - 2.4, 2.4);
    ctx.strokeStyle = 'rgba(10,6,4,0.6)'; ctx.lineWidth = 0.5;
    for (const x of [6.2, 9, 11.8]) { ctx.beginPath(); ctx.moveTo(x, y0 + 1); ctx.lineTo(x + 0.3, y1 - 1); ctx.stroke(); }
    volume(ctx, belt, MAT.leather, [2.6, y0 - 1, 12.8, 3], rng);
    return b;
  }
  const tone = chest === 'risen' ? 'steel' : 'black';
  const skirt = poly([3, y0, 15, y0, 15.8, y1 - 1, 2.2, y1 - 1]);
  volume(ctx, skirt, MAT.iron, [2.2, y0, 13.6, y1 - y0], rng);
  speckle(ctx, skirt, rng, 60, 'rgba(10,10,12,0.5)', 0.25, 0.4, [2, y0, 14, y1 - y0]);
  if (chest === 'ascendant' && view === 'f') {
    const e = raggedEdge(rng, 11.6, 6.4, y1 + 1.2, 3, 1.4);
    const tabard = poly([6.2, y0, 11.8, y0, ...e]);
    volume(ctx, tabard, MAT.crimson, [6.2, y0, 5.6, y1 - y0 + 1], rng);
    goldTrim(ctx, tabard, 0.4);
  }
  for (const sx of [1, -1]) {
    const cx = 9 + sx * 4.4;
    const t = blob([cx - 3, y0 + 0.5, cx + 3, y0 + 0.5, cx + 3.4 * 1, y1 - 2, cx - 3.4, y1 - 2]);
    plate(ctx, t, [cx - 3.4, y0, 6.8, y1 - y0 - 2], tone, rng);
    if (chest === 'ascendant') goldTrim(ctx, t, 0.35);
  }
  volume(ctx, belt, MAT.leather, [2.6, y0 - 1, 12.8, 3], rng);
  return b;
}

function paintLimbs(atlas: AtlasBuilder, chest: RevChest): void {
  const rng = artRng(`rev.limbs.${chest}`);
  if (chest === 'studded') { paintStuddedLimbs(atlas, rng); return; }
  const tone = chest === 'risen' ? 'steel' : chest === 'scrap' ? 'rust' : 'black';
  const metalMat = tone === 'steel' ? MAT.steel : tone === 'rust' ? MAT.leather : MAT.black;
  // Thigh.
  {
    const b = bonePaint(0.44, 8, 2, 2);
    const ctx = b.p.ctx;
    if (chest === 'rags') {
      const path = limb(ctx, b, 6, 5, MAT.soot, rng);
      folds(ctx, path, [[2, b.y0 + 4, 6, b.y0 + 5], [2, b.y0 + 9, 6, b.y0 + 10]], 'rgba(0,0,0,0.5)', 'rgba(255,255,255,0.08)', 0.6);
    } else {
      limb(ctx, b, 6, 5, MAT.leather, rng);
      const c = capsule(b.cx, b.y0 + 1.5, b.y1 - 2.5, 5.6, 4.6);
      plate(ctx, c, [1, b.y0, 6, b.y1 - b.y0], tone, rng);
      if (chest === 'ascendant') goldTrim(ctx, c, 0.3);
    }
    addBone(atlas, `rev.thigh.${chest}`, b);
  }
  // Shin + boot.
  {
    const b = bonePaint(0.45, 8, 2, 3.6);
    const ctx = b.p.ctx;
    if (chest === 'rags') {
      const path = limb(ctx, b, 5, 4.2, MAT.leather, rng);
      folds(ctx, path, [[1.5, b.y0 + 3, 6.5, b.y0 + 4.2], [1.5, b.y0 + 6, 6.5, b.y0 + 7.2], [1.5, b.y0 + 9, 6.5, b.y0 + 10.2]], 'rgba(0,0,0,0.55)', 'rgba(220,200,170,0.2)', 0.7);
      boot(ctx, b.cx, b.y1, 5.6, MAT.leather, rng);
    } else {
      const g = capsule(b.cx, b.y0, b.y1 - 1, 5.2, 4.4);
      plate(ctx, g, [1, b.y0, 6, b.y1 - b.y0], tone, rng);
      boot(ctx, b.cx, b.y1, 5.8, metalMat, rng);
      const knee = ellipsePath(b.cx, b.y0 + 0.4, 2.9, 2.4);
      plate(ctx, knee, [b.cx - 3, b.y0 - 2, 6, 5], chest === 'ascendant' ? 'gold' : chest === 'scrap' ? 'iron' : 'steel');
    }
    addBone(atlas, `rev.shin.${chest}`, b);
  }
  // Upper arm.
  {
    const b = bonePaint(0.3, 7, 2, 2);
    const ctx = b.p.ctx;
    if (chest === 'rags') limb(ctx, b, 5, 4.2, MAT.soot, rng);
    else {
      limb(ctx, b, 5, 4.2, MAT.leather, rng);
      const c = capsule(b.cx, b.y0 + 0.5, b.y1 - 0.5, 5, 4.2);
      plate(ctx, c, [1, b.y0, 5, b.y1 - b.y0], tone, rng);
    }
    addBone(atlas, `rev.uarm.${chest}`, b);
  }
  // Forearm + fist.
  {
    const b = bonePaint(0.32, 7, 1.6, 3.4);
    const ctx = b.p.ctx;
    if (chest === 'rags') {
      const path = limb(ctx, b, 4.4, 3.6, MAT.rag, rng);
      folds(ctx, path, [[1.5, b.y0 + 3, 5.5, b.y0 + 4.5], [1.5, b.y0 + 6, 5.5, b.y0 + 7.5]], 'rgba(0,0,0,0.5)', 'rgba(220,200,170,0.25)', 0.6);
      fist(ctx, b.cx, b.y1 + 0.4, 2.1, MAT.pallid, rng);
    } else {
      const c = capsule(b.cx, b.y0, b.y1 - 1, 4.8, 4.2);
      plate(ctx, c, [1, b.y0, 5, b.y1 - b.y0], tone, rng);
      if (chest === 'ascendant') band(ctx, c, 0, 7, b.y1 - 2, 1.2, PAL.gold, PAL.goldHi);
      fist(ctx, b.cx, b.y1 + 0.4, 2.3, chest === 'scrap' ? MAT.leather : metalMat, rng);
    }
    addBone(atlas, `rev.farm.${chest}`, b);
  }
}

/** Studded Jack arms and legs: leather with iron studs, leather boots and gloves. */
function paintStuddedLimbs(atlas: AtlasBuilder, rng: ReturnType<typeof artRng>): void {
  const seg = (key: string, len: number, w: number, pt: number, pb: number, w0: number, w1: number, end: 'boot' | 'fist' | null): void => {
    const b = bonePaint(len, w, pt, pb);
    const ctx = b.p.ctx;
    const path = limb(ctx, b, w0, w1, MAT.leather, rng);
    studs(ctx, path, b.cx - w0 / 2 + 1, b.y0 + 1.5, b.cx + w0 / 2 - 1, b.y1 - 1.5, 2.2);
    if (end === 'boot') boot(ctx, b.cx, b.y1, 5.6, MAT.leather, rng);
    if (end === 'fist') fist(ctx, b.cx, b.y1 + 0.4, 2.2, MAT.leather, rng);
    addBone(atlas, key, b);
  };
  seg('rev.thigh.studded', 0.44, 8, 2, 2, 6, 5, null);
  seg('rev.shin.studded', 0.45, 8, 2, 3.6, 5, 4.4, 'boot');
  seg('rev.uarm.studded', 0.3, 7, 2, 2, 5, 4.2, null);
  seg('rev.farm.studded', 0.32, 7, 1.6, 3.4, 4.4, 3.8, 'fist');
}

/** Haft weapons (Grave Maul, Watch Halberd): the grip joint holds an ash / iron haft; the head sits at the tip. */
function paintHaftWeapon(atlas: AtlasBuilder, w: 'maul' | 'halberd'): void {
  const b = bonePaint(1.42, 22, 9, w === 'halberd' ? 6 : 3);
  const { ctx } = b.p;
  const rng = artRng(`rev.weapon.${w}`);
  const cx = b.cx, tipY = b.y1;
  // Haft from above the grip (a counterweight end) down to the head.
  const haft = capsule(cx, 1.2, tipY - 2, 2.1, 2.1);
  volume(ctx, haft, w === 'halberd' ? { ...MAT.wood, base: '#6e5236', hi: '#a07c56' } : MAT.wood, [cx - 1.1, 1, 2.2, tipY], rng);
  ctx.save(); ctx.clip(haft); ctx.strokeStyle = 'rgba(0,0,0,0.5)'; ctx.lineWidth = 0.4;
  for (let y = b.y0 - 3; y < b.y0 + 6; y += 1.2) { ctx.beginPath(); ctx.moveTo(cx - 1.2, y); ctx.lineTo(cx + 1.2, y + 0.7); ctx.stroke(); }
  ctx.restore();
  const cap = ellipsePath(cx, 1.4, 1.5, 1.3);
  plate(ctx, cap, [cx - 1.5, 0, 3, 2.8], 'iron');
  if (w === 'maul') {
    // A heavy iron head, banded, with a grave rune.
    const hy = tipY - 5;
    const head = blob([cx - 9, hy - 5.4, cx + 9, hy - 5.4, cx + 9.6, hy - 4, cx + 9.6, hy + 4, cx + 9, hy + 5.4, cx - 9, hy + 5.4, cx - 9.6, hy + 4, cx - 9.6, hy - 4]);
    plate(ctx, head, [cx - 9.6, hy - 5.4, 19.2, 10.8], 'iron', rng);
    for (const dx of [-6.4, 6.4]) band(ctx, head, cx + dx - 0.9, cx + dx + 0.9, hy, 10.8, PAL.ironLo, PAL.ironHi);
    ctx.save(); ctx.clip(head); ctx.fillStyle = PAL.ironLo; ctx.fillRect(cx - 9.6 + 0.0, hy - 5.4, 19.2, 1.2); ctx.restore();
    ctx.strokeStyle = 'rgba(255,120,50,0.6)'; ctx.lineWidth = 0.6;
    ctx.beginPath(); ctx.moveTo(cx - 1.6, hy - 2.6); ctx.lineTo(cx, hy + 2.6); ctx.lineTo(cx + 1.6, hy - 2.6); ctx.stroke();
    speckle(ctx, head, rng, 30, 'rgba(60,24,10,0.5)', 0.3, 0.8, [cx - 9.6, hy - 5.4, 19.2, 10.8]);
  } else {
    // Axe blade to one side, a back hook, a spike past the tip.
    const by = tipY - 9;
    const blade = new Path2D();
    blade.moveTo(cx + 1, by - 5); blade.lineTo(cx + 6, by - 6.4);
    blade.quadraticCurveTo(cx + 11.6, by + 0.6, cx + 9.4, by + 8.4);
    blade.lineTo(cx + 1, by + 5); blade.closePath();
    volume(ctx, blade, { ...MAT.steel, line: PAL.outline }, [cx + 1, by - 6.4, 11, 15], rng);
    ctx.strokeStyle = 'rgba(240,245,255,0.6)'; ctx.lineWidth = 0.5;
    ctx.beginPath(); ctx.moveTo(cx + 6.4, by - 5.8); ctx.quadraticCurveTo(cx + 11, by + 0.6, cx + 9.2, by + 7.8); ctx.stroke();
    const hook = poly([cx - 1, by - 2, cx - 7.2, by + 1.6, cx - 1, by + 1.4]);
    volume(ctx, hook, { ...MAT.iron, line: PAL.outline }, [cx - 7.2, by - 2, 6.2, 3.6], rng);
    const spike = poly([cx - 1.3, tipY - 4, cx + 1.3, tipY - 4, cx, tipY + 5]);
    volume(ctx, spike, { ...MAT.steel, line: PAL.outline }, [cx - 1.3, tipY - 4, 2.6, 9], rng);
    band(ctx, haft, cx - 1.2, cx + 1.2, by + 6.5, 1.4, PAL.ironLo, PAL.ironHi);
  }
  addBone(atlas, `rev.weapon.${w}`, b);
}

function paintWeapon(atlas: AtlasBuilder, w: RevWeapon): void {
  if (w === 'maul' || w === 'halberd') { paintHaftWeapon(atlas, w); return; }
  const b = bonePaint(1.42, 14, 9, 1.5);
  const { ctx } = b.p;
  const rng = artRng(`rev.weapon.${w}`);
  const cx = b.cx;
  const guardY = b.y0 + 2.2;
  const tipY = b.y1;
  // Blade.
  const half = w === 'ascendant' ? 2.5 : 2.2;
  const blade = poly([cx - half, guardY + 0.8, cx + half, guardY + 0.8, cx + half * 0.92, tipY - 7, cx, tipY, cx - half * 0.92, tipY - 7]);
  if (w === 'rusted') {
    volume(ctx, blade, { ...MAT.rust, line: PAL.outline }, [cx - half, guardY, half * 2, tipY - guardY], rng);
    // Chipped edges.
    ctx.save();
    ctx.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 5; i++) {
      const y = guardY + 5 + rng.next() * (tipY - guardY - 12);
      const side = rng.chance(0.5) ? -1 : 1;
      ctx.beginPath();
      ctx.moveTo(cx + side * (half + 0.5), y - 1.2);
      ctx.lineTo(cx + side * (half - 0.9), y);
      ctx.lineTo(cx + side * (half + 0.5), y + 1.1);
      ctx.fill();
    }
    ctx.restore();
    speckle(ctx, blade, rng, 40, 'rgba(25,10,4,0.55)', 0.2, 0.55, [cx - half, guardY, half * 2, tipY - guardY]);
    speckle(ctx, blade, rng, 14, 'rgba(190,120,70,0.5)', 0.2, 0.4, [cx - half, guardY, half * 2, tipY - guardY]);
    ctx.save(); ctx.clip(blade); ctx.fillStyle = 'rgba(200,180,160,0.25)'; ctx.fillRect(cx - half, guardY, half * 0.7, tipY - guardY); ctx.restore();
  } else {
    const dark = w === 'risen' ? PAL.steelLo : '#0d0b10';
    const mid = w === 'risen' ? PAL.steel : '#2a2630';
    const hi = w === 'risen' ? PAL.steelHi : '#5d5468';
    ctx.fillStyle = linear(ctx, cx - half, 0, cx + half, 0, [[0, hi], [0.48, mid], [0.52, dark], [1, mid]]);
    ctx.fill(blade);
    // Fuller.
    ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 0.7;
    ctx.beginPath(); ctx.moveTo(cx, guardY + 2); ctx.lineTo(cx, tipY - 9); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,255,255,0.35)'; ctx.lineWidth = 0.35;
    ctx.beginPath(); ctx.moveTo(cx - 0.6, guardY + 2); ctx.lineTo(cx - 0.6, tipY - 9); ctx.stroke();
    if (w === 'ascendant') {
      // Ember edge and runes.
      ctx.save(); ctx.clip(blade);
      ctx.strokeStyle = 'rgba(255,100,30,0.55)'; ctx.lineWidth = 1.3; ctx.stroke(blade);
      ctx.strokeStyle = '#ffb04a'; ctx.lineWidth = 0.45; ctx.stroke(blade);
      ctx.restore();
      ctx.fillStyle = '#ff8a3a';
      for (let i = 0; i < 6; i++) {
        const y = guardY + 4 + i * 5.2;
        ctx.fillRect(cx - 0.35, y, 0.7, 1.6);
        ctx.fillRect(cx - 0.9, y + 0.6, 1.8, 0.45);
      }
    }
    outline(ctx, blade, 0.7, PAL.outline);
  }
  // Grip.
  const grip = capsule(cx, 2.4, guardY - 0.4, 1.9, 1.9);
  volume(ctx, grip, w === 'ascendant' ? MAT.crimson : MAT.leather, [cx - 1, 2, 2, guardY - 2], rng);
  ctx.save(); ctx.clip(grip); ctx.strokeStyle = w === 'ascendant' ? PAL.gold : 'rgba(0,0,0,0.55)'; ctx.lineWidth = 0.4;
  for (let y = 3; y < guardY; y += 1.3) { ctx.beginPath(); ctx.moveTo(cx - 1.2, y); ctx.lineTo(cx + 1.2, y + 0.8); ctx.stroke(); }
  ctx.restore();
  // Crossguard.
  const gw = w === 'ascendant' ? 6.6 : w === 'risen' ? 6 : 5.4;
  const guard = w === 'ascendant'
    ? poly([cx - gw, guardY - 1.8, cx - gw * 0.4, guardY - 0.2, cx + gw * 0.4, guardY - 0.2, cx + gw, guardY - 1.8, cx + gw * 0.7, guardY + 1.2, cx - gw * 0.7, guardY + 1.2])
    : blob([cx - gw, guardY - 0.6, cx + gw, guardY - 0.6, cx + gw, guardY + 1, cx - gw, guardY + 1]);
  plate(ctx, guard, [cx - gw, guardY - 1.8, gw * 2, 3], w === 'ascendant' ? 'gold' : w === 'risen' ? 'steel' : 'iron', rng);
  // Pommel.
  const pommel = ellipsePath(cx, 1.6, 1.7, 1.5);
  plate(ctx, pommel, [cx - 1.7, 0, 3.4, 3.2], w === 'ascendant' ? 'gold' : w === 'risen' ? 'steel' : 'iron');
  if (w === 'ascendant') glowDot(ctx, cx, 1.6, 0.6, '#ff5a2a', 'rgba(255,60,20,0.4)');
  addBone(atlas, `rev.weapon.${w}`, b);
}

/** Register every revenant part (all tiers) into the atlas. */
export function paintRevenant(atlas: AtlasBuilder): void {
  for (const chest of REV_CHESTS) {
    for (const view of ['f', 'b'] as const) {
      addBillboard(atlas, `rev.torso.${chest}.${view}`, paintTorso(chest, view), 14, 4);
      addBone(atlas, `rev.cloak.${chest}.${view}`, paintCloak(chest, view).b);
      addBone(atlas, `rev.hips.${chest}.${view}`, paintHips(chest, view));
    }
    paintLimbs(atlas, chest);
  }
  for (const helm of REV_HELMS) for (const view of ['f', 'b'] as const) addBillboard(atlas, `rev.head.${helm}.${view}`, paintHead(helm, view), 7.5, 9.2);
  for (const w of REV_WEAPONS) paintWeapon(atlas, w);
}
