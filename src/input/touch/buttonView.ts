/**
 * One round on-screen control: dark iron disk with gold trim, glyph, and the state overlays its kind
 * needs (cooldown sweep + seconds, crimson "unusable" tint, Rage rim + glow, gold Riposte glow + ring,
 * dodge pips + recharge arc, potion charges + fill arc, ready pulse, pressed scale-down).
 *
 * Every setter compares against the last value written and touches the DOM only on change, so the
 * presenter can call them every frame. Arc lengths are quantised before comparison.
 */
import { glyphMarkup } from './glyphs';

export type ButtonVariant = 'attack' | 'ability' | 'dodge' | 'potion' | 'pause' | 'bag';

/** Boolean visual states, each mapped to one `is-*` class. */
export const ButtonFlag = { Pressed: 1, Unusable: 2, Dim: 4, Empty: 8, Full: 16, Riposte: 32 } as const;
export type ButtonFlag = (typeof ButtonFlag)[keyof typeof ButtonFlag];
const FLAG_CLASS: Record<ButtonFlag, string> = { 1: 'is-pressed', 2: 'is-unusable', 4: 'is-dim', 8: 'is-empty', 16: 'is-full', 32: 'is-riposte' };

const SVG_NS = 'http://www.w3.org/2000/svg';
const CD_R = 23;
const CD_C = 2 * Math.PI * CD_R;
const RIM_R = 47.5;
const RIM_C = 2 * Math.PI * RIM_R;
/** Arc lengths are written in steps of this many SVG units (≈ 1/200 of a turn on the rim). */
const ARC_STEP = 1.5;

const PULSE_FRAMES: Keyframe[] = [
  { opacity: 0.95, transform: 'scale(1)' },
  { opacity: 0, transform: 'scale(1.38)' },
];
const PULSE_TIMING: KeyframeAnimationOptions = { duration: 480, easing: 'cubic-bezier(.2,.7,.3,1)' };

const RIM_STROKE: Record<ButtonVariant, string> = { attack: 'rage', dodge: 'gold', potion: 'blood', ability: '', pause: '', bag: '' };

function skeleton(p: string, v: ButtonVariant): string {
  const rim = RIM_STROKE[v]
    ? `<circle class="hc-rim" r="${RIM_R}" fill="none" stroke="url(#${p}${RIM_STROKE[v]})" stroke-width="${v === 'attack' ? 5 : 4}" transform="rotate(-90)" stroke-dasharray="0 ${RIM_C.toFixed(2)}"/>`
    : '';
  const cd = v === 'ability'
    ? `<circle class="hc-cd" r="${CD_R}" fill="none" stroke="rgba(6,5,8,0.72)" stroke-width="${CD_R * 2}" transform="rotate(-90)" stroke-dasharray="0 ${CD_C.toFixed(2)}"/>`
    : '';
  return `${v === 'attack' ? '<div class="hc-ctl__glow"></div><div class="hc-ctl__riposte"></div>' : ''}
<div class="hc-ctl__body">
  <svg viewBox="-50 -50 100 100" aria-hidden="true" focusable="false">
    <circle r="47.5" fill="url(#${p}iron)"/>
    <circle r="47.5" fill="url(#${p}inner)"/>
    <circle r="44" fill="none" stroke="rgba(240,207,120,0.17)" stroke-width="0.9"/>
    <circle r="47.5" fill="none" stroke="#24252b" stroke-width="4.5"/>
    <circle r="49.7" fill="none" stroke="url(#${p}gold)" stroke-width="1.4" opacity="0.85"/>
    <g class="hc-glyph"></g>
    ${cd}${rim}${v === 'dodge' ? '<g class="hc-pips"></g>' : ''}
  </svg>
  ${v === 'ability' ? '<div class="hc-ctl__tint"></div><span class="hc-ctl__label"></span>' : ''}
</div>
${v === 'potion' ? '<span class="hc-ctl__badge"></span>' : ''}
${v === 'bag' ? '<span class="hc-ctl__badge hc-ctl__badge--bag" hidden></span><span class="hc-ctl__dot" hidden></span>' : ''}
<div class="hc-ctl__pulse"></div>`;
}

export class ButtonView {
  readonly el: HTMLDivElement;
  readonly variant: ButtonVariant;
  private readonly prefix: string;
  private readonly glyph: SVGGElement;
  private readonly cd: SVGCircleElement | null;
  private readonly rim: SVGCircleElement | null;
  private readonly pips: SVGGElement | null;
  private readonly label: HTMLSpanElement | null;
  private readonly badge: HTMLSpanElement | null;
  private readonly pulseEl: HTMLDivElement;
  private pipEls: SVGCircleElement[] = [];

  private flags = 0;
  private icon: string | null = null;
  private aria = '';
  private cdLen = -1;
  private rimLen = -1;
  private labelKey = Number.NaN;
  private badgeValue = -1;
  private pipMax = -1;
  private pipOn = -1;
  private px = Number.NaN;
  private py = Number.NaN;
  private pr = Number.NaN;
  // M2 bag control state (variant 'bag' only)
  private readonly dot: HTMLSpanElement | null;
  private shown = true;
  private bagText = '';
  private bagRarity: string | null = null;

  constructor(doc: Document, prefix: string, variant: ButtonVariant) {
    this.variant = variant;
    this.prefix = prefix;
    const el = doc.createElement('div');
    el.className = `hc-ctl hc-ctl--${variant}`;
    el.setAttribute('role', 'button');
    el.innerHTML = skeleton(prefix, variant);
    this.el = el;
    this.glyph = el.querySelector('.hc-glyph') as SVGGElement;
    this.cd = el.querySelector('.hc-cd');
    this.rim = el.querySelector('.hc-rim');
    this.pips = el.querySelector('.hc-pips');
    this.label = el.querySelector('.hc-ctl__label');
    this.badge = el.querySelector('.hc-ctl__badge');
    this.dot = el.querySelector('.hc-ctl__dot');
    this.pulseEl = el.querySelector('.hc-ctl__pulse') as HTMLDivElement;
  }

  /** Show or hide the control entirely (M2: the bag is hidden in the lab). */
  setShown(on: boolean): void {
    if (on === this.shown) return;
    this.shown = on;
    this.el.classList.toggle('is-hidden', !on);
  }

  get isShown(): boolean { return this.shown; }

  /**
   * M2 bag control (variant 'bag'): badge text ('' hides it: no unseen Magic+ item; '!' = bag full; else the
   * unseen Magic+ count) and the best unseen rarity's dot (null hides it). Diffed like every setter.
   */
  setBagState(text: string, rarity: string | null): void {
    if (this.badge && text !== this.bagText) {
      this.bagText = text;
      this.badge.textContent = text;
      this.badge.hidden = text === '';
      this.badge.classList.toggle('is-full', text === '!');
    }
    if (this.dot && rarity !== this.bagRarity) {
      this.bagRarity = rarity;
      this.dot.hidden = rarity === null;
      if (rarity) this.dot.dataset.rarity = rarity;
      else delete this.dot.dataset.rarity;
    }
  }

  /** Current bag badge text (tests, smoke). */
  get bagBadgeText(): string { return this.bagText; }

  /** Position the control: centre (x, y) and visual radius r, in layer points. */
  place(x: number, y: number, r: number): void {
    if (x === this.px && y === this.py && r === this.pr) return;
    const s = this.el.style;
    if (r !== this.pr) {
      s.width = s.height = `${(2 * r).toFixed(1)}px`;
      s.setProperty('--hc-fs', `${(r * 0.56).toFixed(1)}px`);
      s.setProperty('--hc-fs-badge', `${Math.max(10, r * 0.5).toFixed(1)}px`);
    }
    s.transform = `translate3d(${(x - r).toFixed(1)}px,${(y - r).toFixed(1)}px,0)`;
    this.px = x; this.py = y; this.pr = r;
  }

  setFlag(flag: ButtonFlag, on: boolean): void {
    const has = (this.flags & flag) !== 0;
    if (has === on) return;
    this.flags = on ? this.flags | flag : this.flags & ~flag;
    this.el.classList.toggle(FLAG_CLASS[flag], on);
    if (flag === ButtonFlag.Unusable) {
      if (on) this.el.setAttribute('aria-disabled', 'true');
      else this.el.removeAttribute('aria-disabled');
    }
  }

  hasFlag(flag: ButtonFlag): boolean { return (this.flags & flag) !== 0; }

  setIcon(id: string): void {
    if (id === this.icon) return;
    this.icon = id;
    this.glyph.innerHTML = glyphMarkup(id, this.prefix);
  }

  setAriaLabel(name: string): void {
    if (name === this.aria) return;
    this.aria = name;
    this.el.setAttribute('aria-label', name);
  }

  /** Cooldown pie: 1 = full dark disk, 0 = clear. */
  setCooldown(frac: number): void {
    if (!this.cd) return;
    const len = quantise(frac, CD_C);
    if (len === this.cdLen) return;
    this.cdLen = len;
    this.cd.setAttribute('stroke-dasharray', `${len.toFixed(1)} ${CD_C.toFixed(2)}`);
  }

  /** Rim arc fill 0..1 (Rage on attack, recharge on dodge, refill on potion). */
  setRim(frac: number): void {
    if (!this.rim) return;
    const len = quantise(frac, RIM_C);
    if (len === this.rimLen) return;
    this.rimLen = len;
    this.rim.setAttribute('stroke-dasharray', `${len.toFixed(1)} ${RIM_C.toFixed(2)}`);
  }

  /** Cooldown label by key (see cooldownLabelKey); `text` is only built when the key changed. */
  setLabel(key: number, text: (key: number) => string): void {
    if (!this.label || key === this.labelKey) return;
    this.labelKey = key;
    this.label.textContent = text(key);
  }

  setBadge(value: number): void {
    if (!this.badge || value === this.badgeValue) return;
    this.badgeValue = value;
    this.badge.textContent = String(value);
  }

  /** Dodge charge pips along the top of the rim. */
  setPips(on: number, max: number): void {
    if (!this.pips) return;
    if (max !== this.pipMax) {
      this.pipMax = max;
      this.pipOn = -1;
      this.pips.textContent = '';
      this.pipEls = [];
      const doc = this.pips.ownerDocument;
      for (let i = 0; i < max; i++) {
        const a = (-90 + (i - (max - 1) / 2) * 21) * (Math.PI / 180);
        const c = doc.createElementNS(SVG_NS, 'circle');
        c.setAttribute('cx', (Math.cos(a) * 38.5).toFixed(2));
        c.setAttribute('cy', (Math.sin(a) * 38.5).toFixed(2));
        c.setAttribute('r', '4.6');
        c.setAttribute('stroke', '#0b0a0c');
        c.setAttribute('stroke-width', '1.4');
        this.pips.appendChild(c);
        this.pipEls.push(c);
      }
    }
    if (on === this.pipOn) return;
    this.pipOn = on;
    for (let i = 0; i < this.pipEls.length; i++) {
      this.pipEls[i].setAttribute('fill', i < on ? `url(#${this.prefix}gold)` : 'rgba(30,28,34,0.95)');
    }
  }

  /** Brief bright ring expanding from the button (cooldown finished / charge regained). */
  pulse(): void {
    if (typeof this.pulseEl.animate === 'function') this.pulseEl.animate(PULSE_FRAMES, PULSE_TIMING);
  }
}

function quantise(frac: number, circumference: number): number {
  const f = frac > 1 ? 1 : frac > 0 ? frac : 0;
  return Math.round((f * circumference) / ARC_STEP) * ARC_STEP;
}
