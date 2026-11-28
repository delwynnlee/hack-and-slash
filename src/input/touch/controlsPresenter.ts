/**
 * Maps the per-frame ControlsView onto the on-screen buttons (DOM-free logic, unit-tested in
 * tests/input-presenter.test.ts with fake sinks).
 *
 *  - The view is COPIED into an internal snapshot (the shell may reuse its object); the snapshot is
 *    also the input layer's source of truth for slot aim kinds, ranges and ability ids.
 *  - Discrete changes (icon, usable, charges, cooldown finished, flask usable) are written immediately; continuous
 *    ones (sweeps, fill arcs, seconds text) at most every CONTROLS_THROTTLE_MS. Each sink diffs again,
 *    so unchanged properties never touch the DOM.
 *  - While the controls are hidden nothing is written; the next visible update re-applies everything.
 *  - Transitions: a cooldown of ≥ PULSE_MIN_COOLDOWN s finishing, or a dodge/potion charge returning,
 *    triggers a brief ready pulse; a Riposte arming (ControlsView.riposte rising above 0) pulses the
 *    attack button, which glows gold while it stays armed.
 */
import type { ControlSlotView, ControlsView } from '../../app/contracts';
import { CONTROLS_THROTTLE_MS } from '../constants';
import { cooldownLabelKey, cooldownLabelText } from '../math/gesture';
import { ButtonFlag } from './buttonView';

/** The subset of ButtonView the presenter drives. */
export interface ButtonSink {
  setFlag(flag: ButtonFlag, on: boolean): void;
  setIcon(id: string): void;
  setAriaLabel(name: string): void;
  setCooldown(frac: number): void;
  setRim(frac: number): void;
  setLabel(key: number, text: (key: number) => string): void;
  setBadge(value: number): void;
  setPips(on: number, max: number): void;
  pulse(): void;
}

/** The M2 bag control's view (ButtonView variant 'bag'). */
export interface BagSink {
  setShown(on: boolean): void;
  /** '' = no badge, '!' = bag full, else the unseen Magic+ count; `rarity` = the best unseen rarity's dot. */
  setBagState(text: string, rarity: string | null): void;
}

export interface ControlSinks {
  attack: ButtonSink;
  abilities: readonly [ButtonSink, ButtonSink, ButtonSink];
  dodge: ButtonSink;
  potion: ButtonSink;
  /** M2 (optional: M1 tests build the presenter without it). */
  bag?: BagSink;
}

/** Badge text of the bag control (SPEC §7.3): "!" when full, else the unseen Magic+ count (≥ 100 shows "99"). */
export function bagBadgeText(bag: { badge: number; full: boolean } | null | undefined): string {
  if (!bag) return '';
  if (bag.full) return '!';
  const n = Math.floor(bag.badge);
  return n > 0 ? String(Math.min(99, n)) : '';
}

/** Cooldowns shorter than this (e.g. Reaping Gale's 0.5 s) finish without a pulse. */
export const PULSE_MIN_COOLDOWN = 1.5;
const RAGE_FULL = 0.995;
const EPS = 1e-3;

function makeSlot(): ControlSlotView {
  return { abilityId: null, icon: null, name: '', cooldownFrac: 0, cooldownLeft: 0, usable: true, aim: 'none', range: 0 };
}

export function createControlsSnapshot(): ControlsView {
  return {
    slots: [makeSlot(), makeSlot(), makeSlot()],
    dodge: { charges: 0, max: 0, rechargeFrac: 0 },
    potion: { charges: 0, max: 0, fill: 0, usable: true },
    resourceFrac: 0,
    riposte: 0,
    bag: null,
  };
}

function copySlot(src: ControlSlotView, dst: ControlSlotView): void {
  dst.abilityId = src.abilityId;
  dst.icon = src.icon;
  dst.name = src.name;
  dst.cooldownFrac = src.cooldownFrac;
  dst.cooldownLeft = src.cooldownLeft;
  dst.usable = src.usable;
  dst.aim = src.aim;
  dst.range = src.range;
}

export const isOnCooldown = (s: ControlSlotView): boolean => s.abilityId !== null && (s.cooldownLeft > EPS || s.cooldownFrac > EPS);

export class ControlsPresenter {
  /** Latest view received (copy). */
  readonly snapshot: ControlsView = createControlsSnapshot();
  /** True once updateControls has been called at least once. */
  hasView = false;
  private lastContinuous = Number.NEGATIVE_INFINITY;
  private stale = true;
  private readonly cdPeak: [number, number, number] = [0, 0, 0];
  /** Preallocated copy target of ControlsView.bag. */
  private readonly bagCopy: NonNullable<ControlsView['bag']> = { badge: 0, rarity: null, full: false };

  constructor(private readonly sinks: ControlSinks) {}

  /** True while the shell shows the bag control (ControlsView.bag non-null): it is hit-testable only then. */
  get bagShown(): boolean { return this.snapshot.bag != null; }

  /** Record a new view and write it to the controls if they are visible. */
  update(view: ControlsView, nowMs: number, visible: boolean): void {
    const snap = this.snapshot;
    const pulses = this.detectTransitions(view);
    for (let i = 0; i < 3; i++) copySlot(view.slots[i], snap.slots[i]);
    snap.dodge.charges = view.dodge.charges;
    snap.dodge.max = view.dodge.max;
    snap.dodge.rechargeFrac = view.dodge.rechargeFrac;
    snap.potion.charges = view.potion.charges;
    snap.potion.max = view.potion.max;
    snap.potion.fill = view.potion.fill;
    snap.potion.usable = view.potion.usable ?? view.potion.charges >= 1;
    snap.resourceFrac = view.resourceFrac;
    snap.riposte = view.riposte !== undefined && view.riposte > 0 ? view.riposte : 0;
    const bag = view.bag;
    if (bag) {
      this.bagCopy.badge = bag.badge;
      this.bagCopy.rarity = bag.rarity;
      this.bagCopy.full = bag.full;
      snap.bag = this.bagCopy;
    } else snap.bag = null;
    // Bag visibility follows the view at once, also while the controls are hidden (hit-testing reads it).
    this.sinks.bag?.setShown(bag != null);
    this.hasView = true;
    if (!visible) { this.stale = true; return; }
    this.flush(nowMs, this.stale);
    if (pulses !== 0) this.firePulses(pulses);
  }

  /** Re-apply the stored snapshot in full (controls shown again, or rebuilt). */
  refresh(nowMs: number): void {
    if (!this.hasView) return;
    this.flush(nowMs, true);
  }

  /** Bitmask of pulses: bits 0-2 ability slots, bit 3 dodge, bit 4 potion, bit 5 attack (Riposte armed). */
  private detectTransitions(view: ControlsView): number {
    if (!this.hasView) {
      for (let i = 0; i < 3; i++) this.cdPeak[i] = isOnCooldown(view.slots[i]) ? view.slots[i].cooldownLeft : 0;
      return 0;
    }
    let mask = 0;
    for (let i = 0; i < 3; i++) {
      const prev = this.snapshot.slots[i], next = view.slots[i];
      const was = isOnCooldown(prev), now = isOnCooldown(next);
      if (now) {
        this.cdPeak[i] = was && prev.abilityId === next.abilityId ? Math.max(this.cdPeak[i], next.cooldownLeft) : next.cooldownLeft;
      } else {
        if (was && prev.abilityId === next.abilityId && this.cdPeak[i] >= PULSE_MIN_COOLDOWN) mask |= 1 << i;
        this.cdPeak[i] = 0;
      }
    }
    if (view.dodge.charges > this.snapshot.dodge.charges && view.dodge.max === this.snapshot.dodge.max) mask |= 8;
    if (view.potion.charges > this.snapshot.potion.charges && view.potion.max === this.snapshot.potion.max) mask |= 16;
    if ((view.riposte ?? 0) > 0 && !((this.snapshot.riposte ?? 0) > 0)) mask |= 32;
    return mask;
  }

  private firePulses(mask: number): void {
    for (let i = 0; i < 3; i++) if (mask & (1 << i)) this.sinks.abilities[i].pulse();
    if (mask & 8) this.sinks.dodge.pulse();
    if (mask & 16) this.sinks.potion.pulse();
    if (mask & 32) this.sinks.attack.pulse();
  }

  private flush(nowMs: number, force: boolean): void {
    const due = force || nowMs - this.lastContinuous >= CONTROLS_THROTTLE_MS;
    if (due) this.lastContinuous = nowMs;
    this.stale = false;
    const snap = this.snapshot;

    for (let i = 0; i < 3; i++) {
      const slot = snap.slots[i];
      const sink = this.sinks.abilities[i];
      const empty = slot.abilityId === null;
      const onCd = isOnCooldown(slot);
      sink.setFlag(ButtonFlag.Empty, empty);
      sink.setIcon(slot.icon ?? slot.abilityId ?? '');
      sink.setAriaLabel(slot.name);
      sink.setFlag(ButtonFlag.Unusable, !empty && !slot.usable && !onCd);
      if (due || !onCd) {
        sink.setCooldown(onCd ? (slot.cooldownFrac > 0 ? slot.cooldownFrac : 1) : 0);
        sink.setLabel(onCd ? cooldownLabelKey(slot.cooldownLeft) : 0, cooldownLabelText);
      }
    }

    const rage = snap.resourceFrac;
    const full = rage >= RAGE_FULL;
    this.sinks.attack.setFlag(ButtonFlag.Full, full);
    this.sinks.attack.setFlag(ButtonFlag.Riposte, (snap.riposte ?? 0) > 0);
    if (due || full) this.sinks.attack.setRim(rage);

    const d = snap.dodge;
    this.sinks.dodge.setPips(Math.max(0, Math.min(d.charges, d.max)), Math.max(0, d.max));
    this.sinks.dodge.setFlag(ButtonFlag.Dim, d.charges <= 0);
    if (due || d.charges >= d.max) this.sinks.dodge.setRim(d.charges < d.max ? d.rechargeFrac : 0);

    const p = snap.potion;
    this.sinks.potion.setBadge(Math.max(0, p.charges));
    this.sinks.potion.setFlag(ButtonFlag.Dim, p.charges <= 0);
    // Refused presses (full life, no charge, dead) dim the flask like an unusable ability slot.
    this.sinks.potion.setFlag(ButtonFlag.Unusable, p.usable === false);
    if (due || p.charges >= p.max) this.sinks.potion.setRim(p.charges < p.max ? p.fill : 0);

    const b = this.sinks.bag;
    if (b) {
      b.setShown(snap.bag != null);
      b.setBagState(bagBadgeText(snap.bag), snap.bag && !snap.bag.full ? snap.bag.rarity : null);
    }
  }
}
