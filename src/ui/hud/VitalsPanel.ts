/**
 * Top-left HUD cluster: level seal, tier name, life bar (crimson fill, lagging damage trail, barrier
 * overlay, numbers), Rage bar (dark ember, glows when full) and the player's own status icons.
 *
 * M2 (SPEC §7.3): a profile hero (PlayerState.heroId set) shows "Revenant" instead of the tier and a 3 pt XP bar
 * beneath the bars (xp / xpToNext); the level seal pulses for LEVEL_PULSE_SEC on level-up (`pulseLevel`).
 * The lab (no heroId / xp) is unchanged.
 */
import type { Entity } from '../../sim/types';
import { tierInfo } from '../tiers';
import { LaggingBar } from './laggingBar';
import { ClassSlot, IntSlot, ScaleSlot, TextSlot } from './slots';
import { StatusRow } from './StatusRow';

const LOW_LIFE = 0.3;
/** Seconds the level seal pulses after a level-up. */
export const LEVEL_PULSE_SEC = 1.6;

export class VitalsPanel {
  readonly el: HTMLElement;
  /** Life fraction after the last update (for the vignette). */
  lifeFrac = 1;
  alive = true;

  private readonly life = new LaggingBar();
  private readonly lifeFill: ScaleSlot;
  private readonly lifeTrail: ScaleSlot;
  private readonly barrier: ScaleSlot;
  private readonly lifeNow: IntSlot;
  private readonly lifeMax: IntSlot;
  private readonly rageFill: ScaleSlot;
  private readonly level: IntSlot;
  private readonly tier: TextSlot;
  private readonly rageFull: ClassSlot;
  private readonly low: ClassSlot;
  private readonly shielded: ClassSlot;
  private readonly hasRage: ClassSlot;
  private readonly statuses: StatusRow;
  private readonly xpFill: ScaleSlot;
  private readonly hasXp: ClassSlot;
  private readonly pulsing: ClassSlot;
  private pulseLeft = 0;
  private primed = false;

  constructor(doc: Document) {
    const el = doc.createElement('div');
    el.className = 'hc-vitals';
    el.innerHTML = `
<div class="hc-seal" aria-hidden="true"><span class="hc-seal__lv"></span></div>
<div class="hc-vitals__tag"><span class="hc-vitals__tier"></span></div>
<div class="hc-bar hc-bar--life" role="img" aria-label="Life">
  <i class="hc-bar__trail"></i><i class="hc-bar__fill"></i><i class="hc-bar__barrier"></i><i class="hc-bar__gloss"></i>
  <span class="hc-bar__text"><span class="hc-life-now"></span><span class="hc-bar__sep">/</span><span class="hc-life-max"></span></span>
</div>
<div class="hc-bar hc-bar--rage" role="img" aria-label="Rage"><i class="hc-bar__fill"></i><i class="hc-bar__gloss"></i></div>
<div class="hc-bar hc-bar--xp" role="img" aria-label="Experience"><i class="hc-bar__fill"></i></div>`;
    this.el = el;
    const q = <T extends HTMLElement>(sel: string): T => el.querySelector(sel) as T;
    this.lifeFill = new ScaleSlot(q('.hc-bar--life .hc-bar__fill'));
    this.lifeTrail = new ScaleSlot(q('.hc-bar--life .hc-bar__trail'));
    this.barrier = new ScaleSlot(q('.hc-bar--life .hc-bar__barrier'));
    this.lifeNow = new IntSlot(q('.hc-life-now'));
    this.lifeMax = new IntSlot(q('.hc-life-max'));
    this.rageFill = new ScaleSlot(q('.hc-bar--rage .hc-bar__fill'));
    this.level = new IntSlot(q('.hc-seal__lv'));
    this.tier = new TextSlot(q('.hc-vitals__tier'));
    this.rageFull = new ClassSlot(q('.hc-bar--rage'), 'is-full');
    this.low = new ClassSlot(el, 'is-low');
    this.shielded = new ClassSlot(q('.hc-bar--life'), 'is-shielded');
    this.hasRage = new ClassSlot(el, 'has-rage');
    this.xpFill = new ScaleSlot(q('.hc-bar--xp .hc-bar__fill'));
    this.hasXp = new ClassSlot(el, 'has-xp');
    this.pulsing = new ClassSlot(q('.hc-seal'), 'is-pulse');
    this.statuses = new StatusRow(doc, 5, 'hc-statuses--player');
    el.appendChild(this.statuses.el);
  }

  update(player: Entity, dt: number): void {
    const h = player.health;
    const max = h && h.max > 0 && Number.isFinite(h.max) ? h.max : 1;
    const hp = h ? Math.max(0, Math.min(h.hp, max)) : max;
    const frac = hp / max;
    if (!this.primed) {
      this.life.reset(frac);
      this.primed = true;
    } else {
      this.life.update(frac, dt);
    }
    this.lifeFrac = frac;
    this.alive = player.alive && hp > 0;
    this.lifeFill.set(this.life.value);
    this.lifeTrail.set(this.life.trail);
    const barrier = h ? Math.max(0, h.barrier) / max : 0;
    this.barrier.set(barrier);
    this.shielded.set(barrier > 0.001);
    this.lifeNow.set(hp > 0 && hp < 1 ? 1 : Math.ceil(hp));
    this.lifeMax.set(max);
    this.low.set(this.alive && frac < LOW_LIFE);

    const r = player.resource;
    this.hasRage.set(!!r);
    if (r && r.max > 0) {
      const rf = Math.max(0, Math.min(1, r.current / r.max));
      this.rageFill.set(rf);
      this.rageFull.set(rf >= 0.999);
    }

    const p = player.player;
    if (p) {
      this.level.set(p.level);
      this.tier.set(p.heroId ? 'Revenant' : tierInfo(p.powerTier).name);
      const xp = p.xp, next = p.xpToNext;
      const hero = xp !== undefined && next !== undefined;
      this.hasXp.set(hero);
      if (hero) this.xpFill.set(next > 0 ? Math.max(0, Math.min(1, xp / next)) : 1);
    }
    if (this.pulseLeft > 0) {
      this.pulseLeft -= dt;
      this.pulsing.set(this.pulseLeft > 0);
    }
    this.statuses.update(player.statuses);
  }

  /** Level-up: pulse the seal (SPEC §7.3). */
  pulseLevel(): void {
    this.pulseLeft = LEVEL_PULSE_SEC;
    this.pulsing.set(true);
  }

  /** Forget the trail (new run / new player entity). */
  reset(): void {
    this.primed = false;
    this.pulseLeft = 0;
    this.pulsing.set(false);
  }
}
