/**
 * The Ashen Vigil's presentation clock (SPEC §6.12; Inc 3 hand-off R12, R15). Owner: stream D. Pure (no Pixi): the
 * Renderer feeds it FxEvent 'boss' and `DungeonHudState.boss`; it answers, at any sim time, how each rim brazier burns,
 * which cue (toll, ignition, gutter) fires between two frames, the boss's kneel and its ember blade's glow.
 *
 * Timeline (seconds of SIM time — the sim keeps running through every presentation, no time scaling, so the kneel and
 * the braziers stay in step with B's invulnerable window and loot burst):
 *  - no fight seen ('none'): the arena's braziers burn as ordinary décor;
 *  - 'enter' (the arena sealed, phase 1): the braziers sink to a low smoulder over BANK_SEC ('banked' — a render reading
 *    of "the braziers ignite one by one" at the transition: they cannot ignite if they already burn);
 *  - 'phase' (the 50 % transition starts): the Vigil kneels for VIGIL_TRANSITION_SEC (1.5 s, then stands in
 *    KNEEL_RISE_SEC); VIGIL_BELL_TOLLS (3) toll cues at 0, 0.5, 1.0 s; brazier i ignites at i × 1.5 / 6 s (0 … 1.25 s,
 *    clockwise on screen from the top), each ramping up over IGNITE_SEC with a flare; then 'lit';
 *  - 'enter' with phase ≥ 2, or only a HUD state of phase 2 (a resume at the phase start: no transition replay) → 'lit';
 *  - 'defeated' (the kill): the Vigil sinks to one knee and plants its blade (VIGIL_DEFEAT_SEC 2.0 s, then holds); one
 *    toll; brazier i gutters out at i × VIGIL_GUTTER_STEP_SEC (0 … 1.25 s) over GUTTER_SEC, with a sputter flare
 *    (`reducedFlashes` drops the flare FX, never the gutter); the last is out by 1.55 s < 2.0 s; then 'out';
 *  - during any telegraph (`w.telegraphs` non-empty) while a fight is presented, the brazier LIGHT eases to
 *    1 − VIGIL_TELEGRAPH_DIM (−30 %, STATUS issue 9) — `telegraphDim`.
 */
import {
  VIGIL_BELL_TOLLS, VIGIL_BRAZIERS, VIGIL_DEFEAT_SEC, VIGIL_GUTTER_STEP_SEC, VIGIL_TELEGRAPH_DIM, VIGIL_TRANSITION_SEC,
} from '../../content/dungeons/ossuary/boss';
import { mapDungeonInfo } from '../../sim/dungeon/layout';
import type { MapData } from '../../sim/types';

export type VigilStage = 'none' | 'banked' | 'rekindle' | 'lit' | 'gutter' | 'out';

/** What the presentation has seen (event times in sim seconds; NaN = not seen). */
export interface VigilRecord {
  bossId: number;
  enterAt: number;
  enterPhase: number;
  phaseAt: number;
  defeatAt: number;
}

/** Brazier level while banked (phase 1): a low smoulder (flame and light scale). */
export const BANKED_LEVEL = 0.28;
/** Seconds the braziers take to sink to BANKED_LEVEL when the arena seals. */
export const BANK_SEC = 0.6;
/** Seconds one brazier takes to flare up when it ignites. */
export const IGNITE_SEC = 0.22;
/** Seconds one brazier takes to gutter out. */
export const GUTTER_SEC = 0.3;
/** Seconds a flare (ignition / gutter sputter) lasts. */
export const FLARE_SEC = 0.4;
/** Seconds the Vigil takes to stand up after the 1.5 s transition kneel. */
export const KNEEL_RISE_SEC = 0.4;
/** Rate (1/s) at which the brazier light eases toward its telegraph dim. */
export const DIM_RATE = 9;
/** Ember-blade glow (skeleton.glow) while banked and while lit. */
export const BLADE_GLOW = { banked: 0.55, lit: 1 } as const;

export function emptyVigilRecord(): VigilRecord {
  return { bossId: -1, enterAt: Number.NaN, enterPhase: 1, phaseAt: Number.NaN, defeatAt: Number.NaN };
}

/** Feed one FxEvent 'boss' (sim time `t`). Later events of a new boss id restart the record. */
export function recordBossEvent(rec: VigilRecord, ev: { event: 'enter' | 'phase' | 'defeated'; phase: number; entityId: number }, t: number): void {
  if (rec.bossId !== ev.entityId) { Object.assign(rec, emptyVigilRecord()); rec.bossId = ev.entityId; }
  if (ev.event === 'enter') { rec.enterAt = t; rec.enterPhase = ev.phase; }
  else if (ev.event === 'phase') rec.phaseAt = t;
  else rec.defeatAt = t;
}

/** Seconds after 'phase' at which brazier `i` (of `n`) ignites: one by one inside the 1.5 s kneel. */
export function rekindleAt(i: number, n = VIGIL_BRAZIERS): number {
  return (Math.max(0, Math.min(n - 1, i)) * VIGIL_TRANSITION_SEC) / Math.max(1, n);
}

/** Seconds after 'defeated' at which brazier `i` starts to gutter: VIGIL_GUTTER_STEP_SEC apart. */
export function gutterAt(i: number): number {
  return Math.max(0, i) * VIGIL_GUTTER_STEP_SEC;
}

/** Toll cue times (seconds after the event): the transition's VIGIL_BELL_TOLLS evenly over its kneel; the defeat's one. */
export function tollTimes(kind: 'phase' | 'defeated'): number[] {
  if (kind === 'defeated') return [0];
  return Array.from({ length: VIGIL_BELL_TOLLS }, (_, k) => (k * VIGIL_TRANSITION_SEC) / VIGIL_BELL_TOLLS);
}

const seen = (x: number): boolean => x === x;
const clamp01 = (x: number): number => (x <= 0 ? 0 : x >= 1 ? 1 : x);

/** Stage at sim time `t`; `hudPhase` = `DungeonHudState.boss.phase` (null when no boss state is set). */
export function vigilStage(rec: VigilRecord, hudPhase: number | null, t: number, n = VIGIL_BRAZIERS): VigilStage {
  if (seen(rec.defeatAt) && t >= rec.defeatAt) return t - rec.defeatAt < gutterAt(n - 1) + GUTTER_SEC ? 'gutter' : 'out';
  if (seen(rec.phaseAt) && t >= rec.phaseAt) return t - rec.phaseAt < rekindleAt(n - 1, n) + IGNITE_SEC ? 'rekindle' : 'lit';
  if (seen(rec.enterAt) && t >= rec.enterAt) return rec.enterPhase >= 2 ? 'lit' : 'banked';
  if (hudPhase !== null) return hudPhase >= 2 ? 'lit' : 'banked';
  return 'none';
}

export interface BrazierLook { level: number; flare: number }

/** Flare envelope `s` seconds after an ignition / gutter (1 → 0 over FLARE_SEC). */
function flareAt(s: number): number {
  if (s < 0 || s >= FLARE_SEC) return 0;
  const k = 1 - s / FLARE_SEC;
  return k * k;
}

function levelBefore(rec: VigilRecord, hudPhase: number | null, i: number, n: number, t: number, out: BrazierLook): BrazierLook {
  out.level = 1; out.flare = 0;
  if (seen(rec.phaseAt) && t >= rec.phaseAt) {
    const s = t - rec.phaseAt - rekindleAt(i, n);
    out.level = s < 0 ? BANKED_LEVEL : BANKED_LEVEL + (1 - BANKED_LEVEL) * clamp01(s / IGNITE_SEC);
    out.flare = flareAt(s);
    return out;
  }
  if (seen(rec.enterAt) && t >= rec.enterAt) {
    if (rec.enterPhase >= 2) return out;
    out.level = 1 - (1 - BANKED_LEVEL) * clamp01((t - rec.enterAt) / BANK_SEC);
    return out;
  }
  if (hudPhase !== null && hudPhase < 2) out.level = BANKED_LEVEL;
  return out;
}

/** How brazier `i` of `n` (clockwise order, `arenaBraziers`) burns at sim time `t`. Pure; writes into `out`. */
export function brazierLook(rec: VigilRecord, hudPhase: number | null, i: number, n: number, t: number, out: BrazierLook = { level: 1, flare: 0 }): BrazierLook {
  if (seen(rec.defeatAt) && t >= rec.defeatAt) {
    const from = levelBefore(rec, hudPhase, i, n, rec.defeatAt, out).level;
    const s = t - rec.defeatAt - gutterAt(i);
    out.level = s < 0 ? from : from * (1 - clamp01(s / GUTTER_SEC));
    out.flare = flareAt(s) * 0.8;
    return out;
  }
  return levelBefore(rec, hudPhase, i, n, t, out);
}

/** Brazier LIGHT multiplier eased toward 1 − VIGIL_TELEGRAPH_DIM while any telegraph is up (frame step `dt`). */
export function telegraphDim(current: number, anyTelegraph: boolean, dt: number): number {
  const target = anyTelegraph ? 1 - VIGIL_TELEGRAPH_DIM : 1;
  const k = 1 - Math.exp(-DIM_RATE * Math.max(0, dt));
  return current + (target - current) * k;
}

export type VigilCueKind = 'bank' | 'toll' | 'ignite' | 'gutter' | 'defeatToll';
export interface VigilCue { kind: VigilCueKind; index: number }

/**
 * Cues whose moment falls in (t0, t1] (one frame), in time order: 'bank' at 'enter' (phase 1), the transition's tolls
 * and ignitions, the defeat's toll and gutters. Pure; appends to `out` and returns it.
 */
export function vigilCues(rec: VigilRecord, t0: number, t1: number, n = VIGIL_BRAZIERS, out: VigilCue[] = []): VigilCue[] {
  const list: { at: number; cue: VigilCue }[] = [];
  const add = (at: number, kind: VigilCueKind, index: number): void => { if (at > t0 && at <= t1) list.push({ at, cue: { kind, index } }); };
  if (seen(rec.enterAt) && rec.enterPhase < 2) add(rec.enterAt, 'bank', 0);
  if (seen(rec.phaseAt)) {
    tollTimes('phase').forEach((s, k) => add(rec.phaseAt + s, 'toll', k));
    for (let i = 0; i < n; i++) add(rec.phaseAt + rekindleAt(i, n), 'ignite', i);
  }
  if (seen(rec.defeatAt)) {
    tollTimes('defeated').forEach((s, k) => add(rec.defeatAt + s, 'defeatToll', k));
    for (let i = 0; i < n; i++) add(rec.defeatAt + gutterAt(i), 'gutter', i);
  }
  list.sort((a, b) => a.at - b.at);
  for (const x of list) out.push(x.cue);
  return out;
}

/** The boss's render-only pose at sim time `t` (null = the sim's own anim). */
export function vigilKneel(rec: VigilRecord, t: number): { anim: 'kneel' | 'kneelRise'; u: number } | null {
  if (seen(rec.defeatAt) && t >= rec.defeatAt) return { anim: 'kneel', u: clamp01((t - rec.defeatAt) / VIGIL_DEFEAT_SEC) };
  if (seen(rec.phaseAt) && t >= rec.phaseAt) {
    const s = t - rec.phaseAt;
    if (s < VIGIL_TRANSITION_SEC) return { anim: 'kneel', u: s / VIGIL_TRANSITION_SEC };
    if (s < VIGIL_TRANSITION_SEC + KNEEL_RISE_SEC) return { anim: 'kneelRise', u: (s - VIGIL_TRANSITION_SEC) / KNEEL_RISE_SEC };
  }
  return null;
}

/** The ember blade's glow (skeleton.glow) at sim time `t`, or null outside a presented fight (the rig's glowBase). */
export function bladeGlow(rec: VigilRecord, hudPhase: number | null, t: number, n = VIGIL_BRAZIERS): number | null {
  const st = vigilStage(rec, hudPhase, t, n);
  switch (st) {
    case 'none': return null;
    case 'banked': return BLADE_GLOW.banked;
    case 'rekindle': {
      const s = t - rec.phaseAt;
      const k = clamp01(s / VIGIL_TRANSITION_SEC);
      // Each toll swells it a little.
      let toll = 0;
      for (const at of tollTimes('phase')) toll = Math.max(toll, flareAt(s - at));
      return Math.min(1.2, BLADE_GLOW.banked + (BLADE_GLOW.lit - BLADE_GLOW.banked) * k + 0.25 * toll);
    }
    case 'lit': return BLADE_GLOW.lit;
    case 'gutter': return BLADE_GLOW.lit * (1 - clamp01((t - rec.defeatAt) / (gutterAt(n - 1) + GUTTER_SEC)));
    default: return 0;
  }
}

/**
 * The arena's rim braziers in `map` (indices into `map.props`), clockwise on screen from the top around the arena's
 * centre: every 'brazier' prop inside the footprint of the layout's room of role 'boss' (a chamber map of the arena, or
 * the arena room of a floor-view map). Empty for any other map.
 */
export function arenaBraziers(map: MapData): number[] {
  const info = mapDungeonInfo(map);
  if (!info) return [];
  const boss = info.layout.rooms.find((r) => r.role === 'boss');
  if (!boss) return [];
  const rect = info.rooms.find((r) => r.roomId === boss.id);
  if (!rect) return [];
  const cx = rect.x + rect.w / 2, cy = rect.y + rect.h / 2;
  const out: { i: number; key: number }[] = [];
  map.props.forEach((p, i) => {
    if (p.kind !== 'brazier') return;
    if (p.pos.x < rect.x || p.pos.x >= rect.x + rect.w || p.pos.y < rect.y || p.pos.y >= rect.y + rect.h) return;
    const dx = p.pos.x - cx, dy = p.pos.y - cy;
    // Screen angle (iso: sx ∝ x − y, sy ∝ (x + y) / 2, y down) from the top of the screen, clockwise.
    const a = Math.atan2((dx + dy) / 2, dx - dy);
    out.push({ i, key: (a + Math.PI / 2 + Math.PI * 4) % (Math.PI * 2) });
  });
  out.sort((a, b) => a.key - b.key || a.i - b.i);
  return out.map((x) => x.i);
}
