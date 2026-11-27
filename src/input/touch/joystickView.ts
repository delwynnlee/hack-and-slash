/**
 * Joystick visuals: a faint resting ghost (teaches where to put the thumb) and the live base + knob
 * that appear where the thumb lands. Only transforms and opacity classes change while moving; writes
 * are skipped when nothing moved more than a tenth of a point.
 */
import type { JoystickLayout } from '../math/layout';

/** The ring is drawn at r 47 in a -50..50 viewBox; the element is sized so r 47 = travel radius. */
const RING_R = 47;

function ringMarkup(p: string, ghost: boolean): string {
  const chevrons = ghost
    ? `<g fill="rgba(240,207,120,0.7)">${[0, 90, 180, 270].map((a) => `<path transform="rotate(${a})" d="M0 -41 L-5 -34 L5 -34 Z"/>`).join('')}</g>`
    : '';
  return `<svg viewBox="-50 -50 100 100" aria-hidden="true" focusable="false">
  <circle r="${RING_R}" fill="url(#${p}joy)"/>
  <circle r="${RING_R}" fill="none" stroke="rgba(28,28,34,0.9)" stroke-width="3"/>
  <circle r="${RING_R + 1.8}" fill="none" stroke="url(#${p}gold)" stroke-width="1" opacity="0.6"/>
  <circle r="${RING_R * 0.36}" fill="none" stroke="rgba(240,207,120,0.18)" stroke-width="0.8"/>
  ${chevrons}
</svg>`;
}

class Stick {
  readonly root: HTMLDivElement;
  readonly knob: HTMLDivElement;
  private bx = Number.NaN;
  private by = Number.NaN;
  private kx = Number.NaN;
  private ky = Number.NaN;
  private size = 0;
  private knobR = 0;

  constructor(doc: Document, prefix: string, ghost: boolean) {
    this.root = doc.createElement('div');
    this.root.className = `hc-joy ${ghost ? 'hc-joy--ghost' : 'hc-joy--live'}`;
    this.root.innerHTML = ringMarkup(prefix, ghost);
    this.knob = doc.createElement('div');
    this.knob.className = 'hc-joy__knob';
    this.root.appendChild(this.knob);
  }

  resize(radius: number, knobRadius: number): void {
    this.size = (radius * 50) / RING_R * 2;
    this.knobR = knobRadius;
    const s = this.root.style;
    s.width = s.height = `${this.size.toFixed(1)}px`;
    const k = this.knob.style;
    k.width = k.height = `${(knobRadius * 2).toFixed(1)}px`;
    this.bx = this.by = this.kx = this.ky = Number.NaN;
  }

  /** Centre of the ring (layer points) and knob offset from it. */
  set(x: number, y: number, dx: number, dy: number): void {
    // Written as negated <= so the NaN sentinel (nothing written yet) always forces a write.
    if (!(Math.abs(x - this.bx) <= 0.1 && Math.abs(y - this.by) <= 0.1)) {
      this.bx = x; this.by = y;
      const h = this.size / 2;
      this.root.style.transform = `translate3d(${(x - h).toFixed(1)}px,${(y - h).toFixed(1)}px,0)`;
    }
    if (!(Math.abs(dx - this.kx) <= 0.1 && Math.abs(dy - this.ky) <= 0.1)) {
      this.kx = dx; this.ky = dy;
      const o = this.size / 2 - this.knobR;
      this.knob.style.transform = `translate3d(${(o + dx).toFixed(1)}px,${(o + dy).toFixed(1)}px,0)`;
    }
  }
}

export class JoystickView {
  private readonly ghost: Stick;
  private readonly live: Stick;
  private active = false;

  constructor(doc: Document, prefix: string, parent: HTMLElement) {
    this.ghost = new Stick(doc, prefix, true);
    this.live = new Stick(doc, prefix, false);
    parent.appendChild(this.ghost.root);
    parent.appendChild(this.live.root);
  }

  place(l: JoystickLayout): void {
    this.ghost.resize(l.radius, l.knobRadius);
    this.live.resize(l.radius, l.knobRadius);
    this.ghost.set(l.ghostX, l.ghostY, 0, 0);
  }

  /** Show the live stick at (baseX, baseY) with the knob offset, or hide it (ghost returns). */
  update(active: boolean, baseX: number, baseY: number, knobDX: number, knobDY: number): void {
    if (active) this.live.set(baseX, baseY, knobDX, knobDY);
    if (active === this.active) return;
    this.active = active;
    this.live.root.classList.toggle('is-on', active);
    this.ghost.root.classList.toggle('is-off', active);
  }
}
