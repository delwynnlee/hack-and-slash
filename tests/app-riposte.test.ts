/**
 * Riposte (perfect dodge, D2) on the platform side: the FX tracker behind the attack button's gold
 * glow (src/app/riposteGlow.ts), the controls presenter flag and pulse, the ring cue routing and the
 * medium haptic.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, type ControlsView } from '../src/app/contracts';
import { ControlsViewBuilder } from '../src/app/controlsView';
import { RIPOSTE_FALLBACK_SEC, RiposteGlow } from '../src/app/riposteGlow';
import { createLabWorld } from '../src/app/run';
import { routeFx, RIPOSTE_CUE_VOLUME } from '../src/audio/engine/fxRouting';
import { Haptics, RIPOSTE_HAPTIC } from '../src/audio/Haptics';
import type { HapticDriver } from '../src/audio/haptics/drivers';
import type { HapticPattern } from '../src/audio/haptics/patterns';
import { renderSound } from '../src/audio/synth/render';
import { BAKE_ORDER, SOUNDS } from '../src/audio/synth/catalog';
import { ButtonFlag } from '../src/input/touch/buttonView';
import { ControlsPresenter, type ButtonSink } from '../src/input/touch/controlsPresenter';
import type { FxEvent } from '../src/sim/types';

const rip = (phase: 'ready' | 'spent' | 'expired', entityId = 1, until?: number): FxEvent =>
  ({ type: 'riposte', entityId, phase, pos: { x: 2, y: 3 }, ...(until !== undefined ? { until } : {}) });

describe('RiposteGlow', () => {
  it('arms on the player\'s ready event and counts the window down to zero', () => {
    const g = new RiposteGlow();
    g.handleFx([rip('ready', 1, 11.2)], 1, 10);
    expect(g.armed(10)).toBe(true);
    expect(g.fraction(10)).toBe(1);
    expect(g.fraction(10.6)).toBeCloseTo(0.5, 5);
    expect(g.fraction(11.2)).toBe(0);
    expect(g.armed(11.3)).toBe(false);
  });

  it('disarms on spent / expired, ignores other entities, falls back to 1.2 s without until', () => {
    const g = new RiposteGlow();
    g.handleFx([rip('ready', 7)], 1, 0);
    expect(g.armed(0)).toBe(false);
    g.handleFx([rip('ready', 1)], 1, 5);
    expect(g.fraction(5 + RIPOSTE_FALLBACK_SEC / 2)).toBeCloseTo(0.5, 5);
    g.handleFx([rip('spent', 1)], 1, 5.3);
    expect(g.armed(5.3)).toBe(false);
    g.handleFx([rip('ready', 1, 7)], 1, 6);
    g.handleFx([rip('expired', 1)], 1, 7);
    expect(g.fraction(6.5)).toBe(0);
    g.handleFx([rip('ready', 1, 9)], 1, 8);
    g.reset();
    expect(g.armed(8)).toBe(false);
  });

  it('the controls view starts unarmed', () => {
    const w = createLabWorld('hollow', 1);
    const v = new ControlsViewBuilder().build(w.player()!);
    expect(v.riposte).toBe(0);
  });
});

class Sink implements ButtonSink {
  flags = new Map<number, boolean>();
  pulses = 0;
  setFlag(flag: ButtonFlag, on: boolean): void { this.flags.set(flag, on); }
  setIcon(): void {}
  setAriaLabel(): void {}
  setCooldown(): void {}
  setRim(): void {}
  setLabel(): void {}
  setBadge(): void {}
  setPips(): void {}
  pulse(): void { this.pulses++; }
}

function view(riposte?: number): ControlsView {
  const slot = { abilityId: null, icon: null, name: '', cooldownFrac: 0, cooldownLeft: 0, usable: false, aim: 'none' as const, range: 0 };
  return {
    slots: [{ ...slot }, { ...slot }, { ...slot }], dodge: { charges: 2, max: 2, rechargeFrac: 0 }, potion: { charges: 3, max: 3, fill: 0 }, resourceFrac: 0,
    ...(riposte !== undefined ? { riposte } : {}),
  };
}

describe('attack button Riposte glow (presenter)', () => {
  it('sets the Riposte flag while armed and pulses once when it arms', () => {
    const attack = new Sink();
    const p = new ControlsPresenter({ attack, abilities: [new Sink(), new Sink(), new Sink()], dodge: new Sink(), potion: new Sink() });
    p.update(view(0), 0, true);
    expect(attack.flags.get(ButtonFlag.Riposte)).toBe(false);
    p.update(view(1), 16, true);
    expect(attack.flags.get(ButtonFlag.Riposte)).toBe(true);
    expect(attack.pulses).toBe(1);
    p.update(view(0.5), 32, true);
    expect(attack.pulses).toBe(1);
    p.update(view(0), 48, true);
    expect(attack.flags.get(ButtonFlag.Riposte)).toBe(false);
    // Views without the field (older shells) never glow.
    p.update(view(), 64, true);
    expect(attack.flags.get(ButtonFlag.Riposte)).toBe(false);
  });
});

describe('Riposte cue and haptic', () => {
  it('routes the ready event to the ring cue at the event position, nothing for spent / expired', () => {
    const calls: unknown[][] = [];
    routeFx([rip('ready'), rip('spent'), rip('expired')], { play: (...a) => { calls.push(a); } });
    expect(calls).toEqual([['cue_riposte', { x: 2, y: 3 }, RIPOSTE_CUE_VOLUME, 1]]);
  });

  it('the ring is baked early, centred, high priority, bright and audible', () => {
    const def = SOUNDS.cue_riposte;
    expect(def.spatial).toBe(false);
    expect(def.priority).toBeGreaterThan(SOUNDS.hit_flesh.priority);
    expect(BAKE_ORDER.indexOf('cue_riposte')).toBeLessThan(BAKE_ORDER.indexOf('death_beast'));
    const buf = renderSound('cue_riposte', def, 0);
    let peak = 0, crossings = 0;
    const n = Math.round(0.3 * def.rate);
    for (let i = 0; i < buf.length; i++) peak = Math.max(peak, Math.abs(buf[i]));
    for (let i = 1; i < n; i++) if ((buf[i - 1] < 0) !== (buf[i] < 0)) crossings++;
    expect(peak).toBeGreaterThan(0.1);
    // Bright: the dominant pitch (zero-crossing rate / 2) is above 1 kHz.
    expect((crossings / 2) / 0.3).toBeGreaterThan(1000);
  });

  it('plays a medium haptic when a Riposte arms (best-effort, settings respected)', () => {
    const played: HapticPattern[] = [];
    const driver: HapticDriver = { kind: 'vibrate', play: (p) => { played.push(p); }, dispose: () => undefined };
    const h = new Haptics(DEFAULT_SETTINGS, driver, () => 0);
    h.handleFx([rip('spent')]);
    expect(played).toEqual([]);
    h.handleFx([rip('ready')]);
    expect(played).toEqual([RIPOSTE_HAPTIC]);
    h.handleFx([rip('ready'), { type: 'haptic', pattern: 'heavy' }]);
    expect(played.at(-1)).toBe('heavy');
    h.applySettings({ ...DEFAULT_SETTINGS, haptics: false });
    h.handleFx([rip('ready')]);
    expect(played).toHaveLength(2);
  });
});
