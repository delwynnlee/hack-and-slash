/**
 * Floating combat text: pooled BitmapText in screen space (constant size regardless of zoom), anchored
 * to a world point and re-projected every frame. Normal hits are bone-white, crits larger gold with a
 * punchy pop, player damage red, DoT/status smaller; info text always shows, numbers respect the
 * user's damage-number setting.
 */
import { BitmapText, Container } from 'pixi.js';
import type { Camera } from '../camera';
import { FONT_NUMBERS } from './fonts';

export type TextKind = 'damage' | 'crit' | 'heal' | 'status' | 'info' | 'player_damage';

interface Num {
  t: BitmapText;
  active: boolean;
  age: number;
  life: number;
  wx: number; wy: number; wz: number;
  ox: number; oy: number;
  drift: number;
  scale: number;
  pop: number;
  kind: TextKind;
}

const STYLE: Record<TextKind, { color: number; scale: number; life: number; pop: number; rise: number }> = {
  damage: { color: 0xf2ebdc, scale: 0.5, life: 0.8, pop: 0.55, rise: 26 },
  crit: { color: 0xffc94a, scale: 0.78, life: 1.05, pop: 1.0, rise: 32 },
  player_damage: { color: 0xff4636, scale: 0.56, life: 0.9, pop: 0.6, rise: 24 },
  heal: { color: 0x9fd88a, scale: 0.5, life: 1, pop: 0.4, rise: 30 },
  status: { color: 0xd8a070, scale: 0.38, life: 0.7, pop: 0.3, rise: 18 },
  info: { color: 0xe8e2d0, scale: 0.42, life: 1.1, pop: 0.3, rise: 20 },
};

const MAX = 56;
const scr = { x: 0, y: 0 };

export class DamageNumbers {
  readonly container = new Container();
  private pool: Num[] = [];
  private seq = 0;
  enabled = true;

  spawn(kind: TextKind, text: string, x: number, y: number, z: number, color: number | undefined, jitter: number): void {
    if (!this.enabled && kind !== 'info') return;
    let n = this.pool.find((p) => !p.active);
    if (!n) {
      if (this.pool.length < MAX) {
        const t = new BitmapText({ text: '', style: { fontFamily: FONT_NUMBERS, fontSize: 30 } });
        t.anchor.set(0.5, 1);
        this.container.addChild(t);
        n = { t, active: false, age: 0, life: 1, wx: 0, wy: 0, wz: 0, ox: 0, oy: 0, drift: 0, scale: 1, pop: 0, kind };
        this.pool.push(n);
      } else n = this.pool.reduce((a, b) => (a.age / a.life > b.age / b.life ? a : b));
    }
    const st = STYLE[kind];
    this.seq++;
    n.active = true;
    n.kind = kind;
    n.age = 0;
    n.life = st.life;
    n.wx = x; n.wy = y; n.wz = z;
    // Fan successive numbers out so bursts stay legible.
    const fan = ((this.seq % 5) - 2) * 7;
    n.ox = fan + (jitter - 0.5) * 10;
    n.oy = -((this.seq % 3) * 5);
    n.drift = (jitter - 0.5) * 18 + fan * 0.6;
    n.scale = st.scale * (kind === 'crit' && text.length > 4 ? 0.92 : 1);
    n.pop = st.pop;
    n.t.text = text;
    n.t.tint = color ?? st.color;
    n.t.visible = true;
    n.t.alpha = 1;
  }

  update(dt: number, cam: Camera): void {
    for (const n of this.pool) {
      if (!n.active) continue;
      n.age += dt;
      if (n.age >= n.life) { n.active = false; n.t.visible = false; continue; }
      const k = n.age / n.life;
      const st = STYLE[n.kind];
      const pop = n.age < 0.1 ? 1 + n.pop * (1 - n.age / 0.1) : 1 + Math.max(0, 0.08 - (n.age - 0.1)) * n.pop;
      const rise = st.rise * (1 - Math.pow(1 - Math.min(1, k * 1.4), 3));
      cam.project(n.wx, n.wy, n.wz, scr);
      let shake = 0;
      if (n.kind === 'crit' && n.age < 0.18) shake = Math.sin(n.age * 90) * 2.2 * (1 - n.age / 0.18);
      n.t.position.set(Math.round(scr.x + n.ox + n.drift * k + shake), Math.round(scr.y + n.oy - rise));
      n.t.scale.set(n.scale * pop);
      n.t.alpha = k > 0.62 ? (1 - k) / 0.38 : 1;
    }
  }

  get count(): number { return this.pool.reduce((c, n) => c + (n.active ? 1 : 0), 0); }

  clear(): void { for (const n of this.pool) { n.active = false; n.t.visible = false; } }

  destroy(): void { this.container.destroy({ children: true }); this.pool = []; }
}
