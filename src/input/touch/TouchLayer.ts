/**
 * DOM of the touch-control layer: a full-size element appended to the game root that receives all
 * game-surface pointer input, plus the visual controls inside it (buttons, joystick, ghost).
 *
 * The visuals never receive events themselves (pointer-events: none); hit-testing is done in JS
 * against the computed layout, which keeps multi-touch routing deterministic and lets hit areas be
 * larger than the art. A zero-size probe element resolves env(safe-area-inset-*) (overridable with
 * the --hc-safe-top/right/bottom/left custom properties, e.g. to preview a notched phone).
 *
 * The layer is `position: absolute; inset: 0` inside the root; a statically positioned root is made
 * `position: relative` so the layer covers it. No z-index is set: the shell orders canvas / layer / HUD.
 */
import type { ControlId, Insets } from '../types';
import type { ControlLayout } from '../math/layout';
import { ButtonFlag, ButtonView } from './buttonView';
import { defsMarkup } from './glyphs';
import { JoystickView } from './joystickView';
import { acquireStyles, releaseStyles } from './styles';

let instances = 0;

export class TouchLayer {
  /** The game layer element (pointer target). */
  readonly el: HTMLDivElement;
  readonly attack: ButtonView;
  readonly abilities: readonly [ButtonView, ButtonView, ButtonView];
  readonly dodge: ButtonView;
  readonly potion: ButtonView;
  readonly pause: ButtonView;
  /** M2 bag control (SPEC §7.3): hidden until the shell's ControlsView.bag is non-null (never in the lab). */
  readonly bag: ButtonView;
  readonly joystick: JoystickView;
  private readonly controls: HTMLDivElement;
  private readonly probe: HTMLDivElement;
  private readonly doc: Document;
  private visible = true;
  private enabled = true;
  private opacity = -1;

  constructor(root: HTMLElement) {
    const doc = root.ownerDocument;
    this.doc = doc;
    acquireStyles(doc);
    const prefix = `hc${instances++}-`;

    const el = doc.createElement('div');
    el.className = 'hc-input';
    el.setAttribute('data-hc-input', '');
    this.el = el;

    const defs = doc.createElement('div');
    defs.className = 'hc-input__defs';
    defs.innerHTML = `<svg width="0" height="0" aria-hidden="true" focusable="false">${defsMarkup(prefix)}</svg>`;
    el.appendChild(defs);

    this.probe = doc.createElement('div');
    this.probe.className = 'hc-input__probe';
    el.appendChild(this.probe);

    this.controls = doc.createElement('div');
    this.controls.className = 'hc-input__controls';
    el.appendChild(this.controls);

    this.joystick = new JoystickView(doc, prefix, this.controls);
    this.attack = new ButtonView(doc, prefix, 'attack');
    this.abilities = [new ButtonView(doc, prefix, 'ability'), new ButtonView(doc, prefix, 'ability'), new ButtonView(doc, prefix, 'ability')];
    this.dodge = new ButtonView(doc, prefix, 'dodge');
    this.potion = new ButtonView(doc, prefix, 'potion');
    this.pause = new ButtonView(doc, prefix, 'pause');
    this.attack.setIcon('grave_cleave');
    this.attack.setAriaLabel('Attack');
    this.dodge.setIcon('dodge');
    this.dodge.setAriaLabel('Dodge');
    this.potion.setIcon('potion');
    this.potion.setAriaLabel('Potion');
    this.pause.setIcon('pause');
    this.pause.setAriaLabel('Pause');
    this.bag = new ButtonView(doc, prefix, 'bag');
    this.bag.setIcon('bag');
    this.bag.setAriaLabel('Bag');
    this.bag.setShown(false);
    for (const b of [this.attack, ...this.abilities, this.dodge, this.potion, this.pause, this.bag]) this.controls.appendChild(b.el);

    if (getComputedStyle(root).position === 'static') root.style.position = 'relative';
    root.appendChild(el);
  }

  /** Current safe-area insets in points. */
  readInsets(): Insets {
    const cs = getComputedStyle(this.probe);
    return {
      top: parseFloat(cs.paddingTop) || 0,
      right: parseFloat(cs.paddingRight) || 0,
      bottom: parseFloat(cs.paddingBottom) || 0,
      left: parseFloat(cs.paddingLeft) || 0,
    };
  }

  applyLayout(l: ControlLayout): void {
    // Badges and other side-specific details sit on the side facing the screen centre.
    this.el.classList.toggle('hc-input--lh', l.leftHanded);
    this.attack.place(l.attack.x, l.attack.y, l.attack.r);
    for (let i = 0; i < 3; i++) this.abilities[i].place(l.abilities[i].x, l.abilities[i].y, l.abilities[i].r);
    this.dodge.place(l.dodge.x, l.dodge.y, l.dodge.r);
    this.potion.place(l.potion.x, l.potion.y, l.potion.r);
    this.pause.place(l.pause.x, l.pause.y, l.pause.r);
    this.bag.place(l.bag.x, l.bag.y, l.bag.r);
    this.joystick.place(l.joystick);
  }

  /** The view of a control (the M2 bag included; it is hidden while the shell shows no bag). */
  button(id: ControlId): ButtonView | null {
    switch (id) {
      case 'attack': return this.attack;
      case 'ability0': return this.abilities[0];
      case 'ability1': return this.abilities[1];
      case 'ability2': return this.abilities[2];
      case 'dodge': return this.dodge;
      case 'potion': return this.potion;
      case 'pause': return this.pause;
      case 'bag': return this.bag;
    }
  }

  setPressed(id: ControlId, pressed: boolean): void {
    this.button(id)?.setFlag(ButtonFlag.Pressed, pressed);
  }

  /** Show or fade out the visual controls (auto-hide for keyboard / gamepad). */
  setVisible(visible: boolean): void {
    if (visible === this.visible) return;
    this.visible = visible;
    this.el.classList.toggle('hc-input--hidden', !visible);
  }

  get controlsVisible(): boolean { return this.visible && this.enabled; }

  /** Disabled = removed from hit-testing and hidden entirely (menus open). */
  setEnabled(enabled: boolean): void {
    if (enabled === this.enabled) return;
    this.enabled = enabled;
    this.el.classList.toggle('hc-input--disabled', !enabled);
  }

  setOpacity(opacity: number): void {
    const o = Math.round(Math.min(1, Math.max(0.3, opacity)) * 100) / 100;
    if (o === this.opacity) return;
    this.opacity = o;
    this.el.style.setProperty('--hc-opacity', String(o));
  }

  setReducedMotion(reduced: boolean): void {
    this.el.classList.toggle('hc-input--reduced', reduced);
  }

  destroy(): void {
    this.el.remove();
    releaseStyles(this.doc);
  }
}
