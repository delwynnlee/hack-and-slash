/**
 * Top-right target frame for the player's current target: name, elite tag, health bar with a lagging
 * trail, and the target's active statuses. Fades out when there is no living target. The training
 * dummy (endless life) shows a full bone-coloured bar.
 */
import type { Entity } from '../../sim/types';
import { LaggingBar } from './laggingBar';
import { ClassSlot, ScaleSlot } from './slots';
import { StatusRow } from './StatusRow';

export class TargetFrame {
  readonly el: HTMLElement;
  private readonly name: HTMLElement;
  private readonly bar = new LaggingBar();
  private readonly fill: ScaleSlot;
  private readonly trail: ScaleSlot;
  private readonly shown: ClassSlot;
  private readonly statuses: StatusRow;
  private targetId: number | null = null;

  constructor(doc: Document) {
    const el = doc.createElement('div');
    el.className = 'hc-target';
    el.setAttribute('aria-hidden', 'true');
    el.innerHTML = `
<div class="hc-target__name"></div>
<div class="hc-bar hc-bar--target"><i class="hc-bar__trail"></i><i class="hc-bar__fill"></i><i class="hc-bar__gloss"></i></div>
<div class="hc-target__foot"><span class="hc-target__elite">Elite</span></div>`;
    this.el = el;
    this.name = el.querySelector('.hc-target__name') as HTMLElement;
    this.fill = new ScaleSlot(el.querySelector('.hc-bar--target .hc-bar__fill') as HTMLElement);
    this.trail = new ScaleSlot(el.querySelector('.hc-bar--target .hc-bar__trail') as HTMLElement);
    this.shown = new ClassSlot(el, 'is-on');
    this.statuses = new StatusRow(doc, 6, 'hc-statuses--target');
    (el.querySelector('.hc-target__foot') as HTMLElement).appendChild(this.statuses.el);
  }

  /** `target` = the player's current target, or undefined. */
  update(target: Entity | undefined, dt: number): void {
    const valid = !!target && target.alive && !target.remove && target.kind !== 'player';
    this.shown.set(valid);
    if (!valid || !target) {
      this.targetId = null;
      return;
    }
    const h = target.health;
    const endless = target.kind === 'dummy' || !h || !Number.isFinite(h.max) || h.max <= 0;
    const frac = endless || !h ? 1 : Math.max(0, Math.min(1, h.hp / h.max));
    if (target.id !== this.targetId) {
      this.targetId = target.id;
      this.name.textContent = target.name || 'Unknown';
      this.el.classList.toggle('is-elite', target.vis.elite);
      this.el.classList.toggle('is-endless', endless);
      this.el.classList.toggle('is-ally', target.team !== 'enemy');
      this.bar.reset(frac);
    } else {
      this.bar.update(frac, dt);
    }
    this.fill.set(this.bar.value);
    this.trail.set(this.bar.trail);
    this.statuses.update(target.statuses);
  }

  reset(): void {
    this.targetId = null;
    this.shown.set(false);
  }
}
