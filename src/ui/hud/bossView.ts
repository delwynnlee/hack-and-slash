/**
 * The boss bar's model and geometry (SPEC §6.12 "Boss bar", §7.3; Inc 3, R14; pure, no DOM; tests/ui-boss-bar.test.ts).
 *
 * While `DungeonHudState.boss` is set (B's Vigil script sets it when the arena seals and clears it after the defeat
 * presentation), the BossBar replaces the room label at the top centre: the name (13 pt), a 360 × 10 pt life bar with a
 * lagging chunk (`laggingBar.ts`) and a marker at each phase threshold (the Vigil: 50 %), a 3 pt poise sub-bar, "BROKEN"
 * while the boss is staggered (`poise.staggeredUntil > w.time`, the punish window) and the kneel (invulnerable:
 * `invulnerableUntil > w.time`, the 1.5 s transition kneel; a spawn grace reads the same, which is just as true). Life,
 * poise and the kneel come from the boss ENTITY (`w.get(boss.entityId)`); name and phase from the HUD state.
 *
 * Geometry (`bossHudGeometry`, mirrored by hud.css `.hc-hud--boss`; both checked at 874 × 402 and 852 × 393, both hands,
 * bag shown or not): the bar is centred unless the top-left vitals would reach it — left-handed with the bag shown the
 * vitals start right of pause + bag — then it slides right just far enough to keep BOSS_BAR.GAP from them. The vitals'
 * bars shrink (≥ VITALS_MIN) to end GAP before a centred bar. The target frame moves below the pause / bag row (it no
 * longer fits beside a 360 pt bar) and is hidden while it would show the boss itself (the bar is the boss's frame; the
 * boss's statuses show in the bar's name row).
 */
import { VIGIL_PHASE2_AT, VIGIL_PHASES } from '../../content/dungeons/ossuary/boss';
import type { BossHudState, Entity } from '../../sim/types';

/** The numbers hud.css uses for the boss mode (tests/ui-boss-bar.test.ts parses the CSS against them). */
export const BOSS_BAR = {
  /** Bar width and life-bar height (SPEC §6.12: 360 × 10 pt). */
  W: 360,
  H: 10,
  /** Name size (13 pt). */
  NAME_PX: 13,
  /** Poise sub-bar height (3 pt) and the gap above it. */
  POISE_H: 3,
  POISE_GAP: 3,
  /** Name row height (the boss's status icons, 22 pt, share it) and the gap under it. */
  HEAD_H: 22,
  HEAD_GAP: 3,
  /** Kept between the vitals' life bar and the boss bar (pt). */
  GAP: 8,
  /** The vitals' bars never shrink below this in boss mode (pt). */
  VITALS_MIN: 96,
  VITALS_MAX: 212,
  /** The vitals' level seal (46 pt) plus its column gap (10 pt), left of the bars. */
  SEAL_COL: 56,
  /** Boss mode: the target frame's top below the HUD's top edge (under the pause / bag row). */
  TARGET_TOP: 50,
  /** Boss mode: the target frame keeps this far from the screen centre (the widest banner's half-width + 10). */
  TARGET_RESERVE: 230,
  TARGET_MIN: 120,
  TARGET_MAX: 160,
  /** The boss's status icons in the name row. */
  STATUSES: 4,
} as const;

/** The block's height: name row, the life bar, the poise sub-bar (≤ the 60 pt top HUD band less the 10 pt edge). */
export const BOSS_BLOCK_H = BOSS_BAR.HEAD_H + BOSS_BAR.HEAD_GAP + BOSS_BAR.H + BOSS_BAR.POISE_GAP + BOSS_BAR.POISE_H;

/** Text shown while the boss is staggered (SPEC §6.12). */
export const BROKEN_TEXT = 'BROKEN';

export interface BossBarView {
  entityId: number;
  name: string;
  /** Life fraction 0..1 (0 once the entity is gone or dead). */
  life: number;
  /** Poise fraction 0..1 (1 when the boss has no poise). */
  poise: number;
  /** Staggered: the punish window ("BROKEN"). */
  broken: boolean;
  /** Invulnerable (the transition kneel). */
  kneeling: boolean;
  alive: boolean;
  phase: number;
  phases: number;
  /** Life fractions where a later phase begins (the Vigil: [0.5]). */
  markers: readonly number[];
}

const VIGIL_MARKERS: readonly number[] = [VIGIL_PHASE2_AT];
const markerCache = new Map<number, readonly number[]>();

/** Phase thresholds of a fight with `phases` phases: the Vigil's from content, any other count evenly spaced. */
export function phaseMarkers(phases: number): readonly number[] {
  const n = Math.max(1, Math.floor(phases));
  if (n === VIGIL_PHASES) return VIGIL_MARKERS;
  let m = markerCache.get(n);
  if (!m) {
    m = Array.from({ length: n - 1 }, (_, k) => (n - 1 - k) / n);
    markerCache.set(n, m);
  }
  return m;
}

const clamp01 = (v: number): number => (v > 0 ? (v < 1 ? v : 1) : 0);

export function newBossBarView(): BossBarView {
  return { entityId: -1, name: '', life: 1, poise: 1, broken: false, kneeling: false, alive: true, phase: 1, phases: 1, markers: [] };
}

/** The bar's state from the HUD state and the boss entity at world time `time`. `out` is reused (no allocation). */
export function bossBarView(state: BossHudState, boss: Entity | undefined, time: number, out: BossBarView = newBossBarView()): BossBarView {
  out.entityId = state.entityId;
  out.name = state.name;
  out.phase = state.phase;
  out.phases = state.phases;
  out.markers = phaseMarkers(state.phases);
  const h = boss?.health;
  const alive = !!boss && boss.alive && !boss.remove;
  out.alive = alive;
  out.life = alive && h && h.max > 0 && Number.isFinite(h.max) ? clamp01(h.hp / h.max) : 0;
  const p = boss?.poise;
  out.broken = alive && !!p && p.staggeredUntil > time;
  out.poise = out.broken ? 0 : p && p.max > 0 ? clamp01(p.current / p.max) : 1;
  out.kneeling = alive && !!boss && boss.invulnerableUntil > time;
  return out;
}

/** Screen-reader text of the bar ("The Ashen Vigil, 62 % life, phase 2 of 2, broken"). */
export function bossBarLabel(v: BossBarView): string {
  const parts = [v.name, `${Math.round(v.life * 100)} % life`];
  if (v.phases > 1) parts.push(`phase ${v.phase} of ${v.phases}`);
  if (v.broken) parts.push('broken');
  if (v.kneeling) parts.push('invulnerable');
  return parts.join(', ');
}

// ───────── geometry (mirrors hud.css; pure) ─────────

export interface BossGeometryInput {
  width: number;
  height: number;
  safe: { top: number; right: number; bottom: number; left: number };
  leftHanded: boolean;
  /** The bag control is shown (`Hud.setBagShown`). */
  bagShown: boolean;
}

export interface Span { x0: number; x1: number; y0: number; y1: number }

export interface BossGeometry {
  /** The vitals' bar width and the right edge of their life bar. */
  vitalsW: number;
  vitalsRight: number;
  /** The boss block (name row, life bar, poise). */
  bar: Span;
  /** The target frame in boss mode (row 2, under pause / bag). */
  target: Span;
  /** The widest banner's box (centred, `min(440, 54vw)`), for the target frame check. */
  bannerMax: { x0: number; x1: number };
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** `--hud-clear-l` / `--hud-clear-r` (hud.css: 60 pt pause clearance, 112 pt with the bag; mirrored left-handed). */
export function hudClear(leftHanded: boolean, bagShown: boolean): { l: number; r: number } {
  const c = bagShown ? 112 : 60;
  return leftHanded ? { l: c, r: 0 } : { l: 0, r: c };
}

/** The boss mode's layout at a viewport (the same numbers as hud.css; see the module doc). */
export function bossHudGeometry(i: BossGeometryInput): BossGeometry {
  const B = BOSS_BAR;
  const edgeL = Math.max(i.safe.left, 12), edgeR = Math.max(i.safe.right, 12), edgeT = Math.max(i.safe.top, 10);
  const clear = hudClear(i.leftHanded, i.bagShown);
  const half = B.W / 2;
  const vitalsW = clamp(i.width / 2 - half - B.GAP - B.SEAL_COL - edgeL - clear.l, B.VITALS_MIN, B.VITALS_MAX);
  const vitalsRight = edgeL + clear.l + B.SEAL_COL + vitalsW;
  const centre = Math.max(i.width / 2, vitalsRight + B.GAP + half);
  const tw = clamp(i.width / 2 - B.TARGET_RESERVE - edgeR, B.TARGET_MIN, B.TARGET_MAX);
  const bannerHalf = Math.min(440, 0.54 * i.width) / 2;
  return {
    vitalsW, vitalsRight,
    bar: { x0: centre - half, x1: centre + half, y0: edgeT, y1: edgeT + BOSS_BLOCK_H },
    target: { x0: i.width - edgeR - tw, x1: i.width - edgeR, y0: edgeT + B.TARGET_TOP, y1: edgeT + B.TARGET_TOP + 58 },
    bannerMax: { x0: i.width / 2 - bannerHalf, x1: i.width / 2 + bannerHalf },
  };
}
