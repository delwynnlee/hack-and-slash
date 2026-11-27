/**
 * A pooled row of status icons (glyph, stack count, remaining-time sliver). The pool is built once;
 * update() rewrites only the slots whose status, stacks or quantised remaining time changed.
 */
import type { StatusId, StatusInstance } from '../../sim/types';
import { STATUS_META, STATUS_SPRITE_ID_PREFIX } from './statusIcons';

const SVG_NS = 'http://www.w3.org/2000/svg';
/** Remaining-time sliver resolution (32 steps keeps writes rare). */
const TIME_STEPS = 32;

interface Slot {
  el: HTMLElement;
  use: SVGUseElement;
  count: HTMLElement;
  time: HTMLElement;
  id: StatusId | null;
  stacks: number;
  step: number;
}

export class StatusRow {
  readonly el: HTMLElement;
  private readonly slots: Slot[] = [];
  private shown = 0;

  constructor(doc: Document, capacity: number, className: string) {
    this.el = doc.createElement('div');
    this.el.className = `hc-statuses ${className}`;
    for (let i = 0; i < capacity; i++) {
      const el = doc.createElement('span');
      el.className = 'hc-st';
      el.hidden = true;
      const svg = doc.createElementNS(SVG_NS, 'svg');
      svg.setAttribute('class', 'hc-st__glyph');
      svg.setAttribute('aria-hidden', 'true');
      const use = doc.createElementNS(SVG_NS, 'use');
      svg.appendChild(use);
      const count = doc.createElement('b');
      count.className = 'hc-st__n';
      const time = doc.createElement('i');
      time.className = 'hc-st__t';
      el.append(svg, count, time);
      this.el.appendChild(el);
      this.slots.push({ el, use, count, time, id: null, stacks: -1, step: -1 });
    }
  }

  update(statuses: readonly StatusInstance[] | null | undefined): void {
    const n = statuses ? Math.min(statuses.length, this.slots.length) : 0;
    for (let i = 0; i < n; i++) {
      const s = (statuses as readonly StatusInstance[])[i];
      const slot = this.slots[i];
      if (slot.id !== s.id) {
        slot.id = s.id;
        const meta = STATUS_META[s.id];
        slot.use.setAttribute('href', `#${STATUS_SPRITE_ID_PREFIX}${s.id}`);
        slot.el.className = `hc-st hc-st--${s.id}${meta && !meta.harmful ? ' is-boon' : ''}`;
        slot.el.setAttribute('aria-label', meta ? meta.label : s.id);
        slot.stacks = -1;
        slot.step = -1;
      }
      const stacks = s.stacks > 1 ? Math.min(99, Math.floor(s.stacks)) : 0;
      if (stacks !== slot.stacks) {
        slot.stacks = stacks;
        slot.count.textContent = stacks > 0 ? String(stacks) : '';
      }
      const frac = s.duration > 0 && Number.isFinite(s.remaining) ? Math.max(0, Math.min(1, s.remaining / s.duration)) : 1;
      const step = Math.ceil(frac * TIME_STEPS);
      if (step !== slot.step) {
        slot.step = step;
        slot.time.style.transform = `scaleX(${(step / TIME_STEPS).toFixed(4)})`;
      }
      if (i >= this.shown) slot.el.hidden = false;
    }
    for (let i = n; i < this.shown; i++) {
      this.slots[i].el.hidden = true;
      this.slots[i].id = null;
    }
    this.shown = n;
  }
}
