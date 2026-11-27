/**
 * Floating combat text: pooled BitmapText in screen space (constant size regardless of zoom), anchored
 * to a world point (the struck entity's head when known) and re-projected every frame. Normal hits are
 * bone-white, crits larger gold with a punchy pop, player damage a bright red-orange, DoT/status
 * smaller; info text always shows, numbers respect the user's damage-number setting. Every glyph has a
 * black ~2 pt outline and a drop shadow (fonts.ts), so numbers read on the red-brown floor (D8).
 * 'riposte' is a render-only kind: the sim's "Riposte" info text, styled large and gold (D2).
 *
 * Readability rules (see numberLayout.ts): integers only; damage-over-time ticks on one target within
 * COALESCE_SEC merge into one growing number; overlapping numbers stack into a column (newest at the
 * head, older ones lifted); numbers are born below the top HUD band where the wave counter and the
 * announcement banner live, and fade out if stacking lifts them into it.
 */
import { BitmapText, Container } from 'pixi.js';
import type { Camera } from '../camera';
import { FONT_NUMBERS, NUMBER_FONT_SIZE } from './fonts';
import { formatAmount, numberSide, parseAmount, stackLifts, type StackItem } from './numberLayout';

export type TextKind = 'damage' | 'crit' | 'heal' | 'status' | 'info' | 'player_damage' | 'riposte';

interface Num {
  t: BitmapText;
  active: boolean;
  age: number;
  life: number;
  wx: number; wy: number; wz: number;
  ox: number;
  drift: number;
  scale: number;
  pop: number;
  kind: TextKind;
  /** Entity the text belongs to, −1 when unknown. */
  entity: number;
  /** Numeric amount (NaN for words). */
  value: number;
  /** Seconds since the amount last grew (DoT coalescing window). */
  fresh: number;
  /** Smoothed stacking lift (points). */
  lift: number;
  seq: number;
}

export interface NumberStyle { color: number; scale: number; life: number; pop: number; rise: number }

/** Per-kind look (exported for tests/render-numbers-style.test.ts). */
export const NUMBER_STYLE: Readonly<Record<TextKind, NumberStyle>> = {
  damage: { color: 0xf2ebdc, scale: 0.52, life: 0.85, pop: 0.55, rise: 24 },
  crit: { color: 0xffc94a, scale: 0.8, life: 1.05, pop: 1.0, rise: 30 },
  // Round 2: brighter red-orange (was 0xff4636, lost on the red-brown floor) and a little larger.
  player_damage: { color: 0xff6a3a, scale: 0.6, life: 0.95, pop: 0.6, rise: 22 },
  heal: { color: 0x9fd88a, scale: 0.5, life: 1, pop: 0.4, rise: 28 },
  status: { color: 0xd8a070, scale: 0.42, life: 0.8, pop: 0.3, rise: 16 },
  info: { color: 0xe8e2d0, scale: 0.42, life: 1.1, pop: 0.3, rise: 18 },
  riposte: { color: 0xffc83a, scale: 0.66, life: 1.25, pop: 0.9, rise: 26 },
};
const STYLE = NUMBER_STYLE;

const MAX = 56;
/** DoT ticks on one target within this many seconds of the last one add into the same number. */
const COALESCE_SEC = 0.55;
/** Without an entity id, DoT ticks this close (world units) count as the same target. */
const COALESCE_DIST = 0.35;
/** Fraction of the viewport height kept free of numbers at the top (wave counter + banner band). */
export const NUMBERS_TOP_BAND = 0.3;
/** Points over which a number fades once it rises into the top band. */
const BAND_FADE = 10;
const EDGE = 6;
const scr = { x: 0, y: 0 };
const side = { ox: 0, drift: 0 };

export class DamageNumbers {
  readonly container = new Container();
  private pool: Num[] = [];
  private seq = 0;
  private readonly order: Num[] = [];
  private readonly items: StackItem[] = [];
  private readonly lifts: number[] = [];
  enabled = true;

  /**
   * @param z world height of the anchor (head height when the entity is known)
   * @param entity id of the entity the text belongs to (−1 when unknown)
   */
  spawn(kind: TextKind, text: string, x: number, y: number, z: number, color: number | undefined, jitter: number, entity = -1): void {
    if (!this.enabled && kind !== 'info') return;
    const amount = parseAmount(text);
    if (amount !== null && kind === 'status' && this.coalesce(amount, x, y, z, entity)) return;
    let n = this.pool.find((p) => !p.active);
    if (!n) {
      if (this.pool.length < MAX) {
        const t = new BitmapText({ text: '', style: { fontFamily: FONT_NUMBERS, fontSize: NUMBER_FONT_SIZE } });
        t.anchor.set(0.5, 1);
        this.container.addChild(t);
        n = { t, active: false, age: 0, life: 1, wx: 0, wy: 0, wz: 0, ox: 0, drift: 0, scale: 1, pop: 0, kind, entity: -1, value: NaN, fresh: 0, lift: 0, seq: 0 };
        this.pool.push(n);
      } else n = this.pool.reduce((a, b) => (a.age / a.life > b.age / b.life ? a : b));
    }
    const st = STYLE[kind];
    this.seq++;
    n.active = true;
    n.kind = kind;
    n.seq = this.seq;
    n.age = 0;
    n.fresh = 0;
    n.life = st.life;
    n.wx = x; n.wy = y; n.wz = z;
    n.entity = entity;
    n.value = amount ?? NaN;
    // Small sideways scatter (the Revenant's own damage to the left); vertical separation comes from stacking.
    numberSide(kind === 'player_damage', jitter, side);
    n.ox = side.ox;
    n.drift = side.drift;
    n.lift = 0;
    const shown = amount === null ? text : formatAmount(amount);
    n.scale = st.scale * (kind === 'crit' && shown.length > 4 ? 0.92 : 1);
    n.pop = st.pop;
    n.t.text = shown;
    n.t.tint = color ?? st.color;
    n.t.visible = true;
    n.t.alpha = 1;
  }

  /** Add a DoT tick to a live number on the same target; true when merged. */
  private coalesce(amount: number, x: number, y: number, z: number, entity: number): boolean {
    for (const n of this.pool) {
      if (!n.active || n.kind !== 'status' || !Number.isFinite(n.value) || n.fresh > COALESCE_SEC) continue;
      const same = entity >= 0 ? n.entity === entity : n.entity < 0 && Math.hypot(n.wx - x, n.wy - y) < COALESCE_DIST;
      if (!same) continue;
      n.value += amount;
      n.t.text = formatAmount(n.value);
      n.fresh = 0;
      // Stay readable while ticking: restart the hold, keep the current rise, pop a little.
      n.age = Math.min(n.age, 0.12);
      n.wx = x; n.wy = y; n.wz = z;
      return true;
    }
    return false;
  }

  update(dt: number, cam: Camera): void {
    const order = this.order;
    order.length = 0;
    for (const n of this.pool) {
      if (!n.active) continue;
      n.age += dt;
      n.fresh += dt;
      if (n.age >= n.life) { n.active = false; n.t.visible = false; continue; }
      order.push(n);
    }
    if (order.length === 0) return;
    order.sort((a, b) => b.seq - a.seq);
    const items = this.items;
    items.length = order.length;
    const minTop = cam.viewH * NUMBERS_TOP_BAND;
    // Natural placement.
    for (let i = 0; i < order.length; i++) {
      const n = order[i];
      const k = n.age / n.life;
      const st = STYLE[n.kind];
      const pop = n.age < 0.1 ? 1 + n.pop * (1 - n.age / 0.1) : 1 + Math.max(0, 0.08 - (n.age - 0.1)) * n.pop;
      const rise = st.rise * (1 - Math.pow(1 - Math.min(1, k * 1.4), 3));
      cam.project(n.wx, n.wy, n.wz, scr);
      let shake = 0;
      if ((n.kind === 'crit' || n.kind === 'riposte') && n.age < 0.18) shake = Math.sin(n.age * 90) * 2.2 * (1 - n.age / 0.18);
      n.t.scale.set(n.scale * pop);
      n.t.alpha = k > 0.62 ? (1 - k) / 0.38 : 1;
      const w = n.t.width, h = n.t.height;
      let cx = scr.x + n.ox + n.drift * k + shake;
      cx = Math.min(cam.viewW - EDGE - w * 0.5, Math.max(EDGE + w * 0.5, cx));
      const it = items[i] ?? (items[i] = { cx: 0, bottom: 0, w: 0, h: 0 });
      it.cx = cx; it.w = w; it.h = h * 0.82;
      // A number born inside the top HUD band starts just below it.
      it.bottom = Math.max(scr.y - rise, minTop + it.h);
    }
    // Stack newest-first, then ease each number's lift (up fast, down slowly) to avoid jumps.
    const lifts = stackLifts(items, this.lifts);
    const up = Math.min(1, dt * 20), down = Math.min(1, dt * 4);
    for (let i = 0; i < order.length; i++) {
      const n = order[i];
      const want = lifts[i];
      n.lift += (want - n.lift) * (want > n.lift ? up : down);
      const it = items[i];
      const bottom = it.bottom - n.lift;
      // Older numbers pushed up into the top HUD band (wave counter, announcements) fade out there.
      const intrude = minTop - (bottom - it.h);
      if (intrude > 0) n.t.alpha *= Math.max(0, 1 - intrude / BAND_FADE);
      n.t.position.set(Math.round(it.cx), Math.round(bottom));
    }
  }

  get count(): number { return this.pool.reduce((c, n) => c + (n.active ? 1 : 0), 0); }

  clear(): void { for (const n of this.pool) { n.active = false; n.t.visible = false; } }

  destroy(): void { this.container.destroy({ children: true }); this.pool = []; }
}
