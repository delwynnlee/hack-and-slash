import { describe, expect, it } from 'vitest';
import type { ControlSlotView, ControlsView } from '../src/app/contracts';
import { CONTROLS_THROTTLE_MS } from '../src/input/constants';
import { ButtonFlag } from '../src/input/touch/buttonView';
import { ControlsPresenter, type ButtonSink } from '../src/input/touch/controlsPresenter';

class FakeSink implements ButtonSink {
  flags = new Map<number, boolean>();
  icon = '';
  aria = '';
  cooldown = -1;
  rim = -1;
  label = '';
  badge = -1;
  pips: [number, number] = [-1, -1];
  pulses = 0;
  writes = 0;
  setFlag(flag: ButtonFlag, on: boolean): void { this.flags.set(flag, on); }
  setIcon(id: string): void { this.icon = id; }
  setAriaLabel(name: string): void { this.aria = name; }
  setCooldown(frac: number): void { if (frac !== this.cooldown) this.writes++; this.cooldown = frac; }
  setRim(frac: number): void { if (frac !== this.rim) this.writes++; this.rim = frac; }
  setLabel(key: number, text: (key: number) => string): void { this.label = text(key); }
  setBadge(value: number): void { this.badge = value; }
  setPips(on: number, max: number): void { this.pips = [on, max]; }
  pulse(): void { this.pulses++; }
}

function slot(over: Partial<ControlSlotView> = {}): ControlSlotView {
  return { abilityId: 'ruinous_leap', icon: 'ruinous_leap', name: 'Ruinous Leap', cooldownFrac: 0, cooldownLeft: 0, usable: true, aim: 'location', range: 7, ...over };
}

function view(over: Partial<ControlsView> = {}): ControlsView {
  return {
    slots: [slot(), slot({ abilityId: 'reaping_gale', icon: 'reaping_gale', name: 'Reaping Gale', aim: 'none', range: 0 }), slot({ abilityId: 'earthsplitter', icon: 'earthsplitter', name: 'Earthsplitter', aim: 'direction', range: 8 })],
    dodge: { charges: 2, max: 2, rechargeFrac: 0 },
    potion: { charges: 3, max: 3, fill: 0 },
    resourceFrac: 0,
    ...over,
  };
}

function setup() {
  const sinks = { attack: new FakeSink(), abilities: [new FakeSink(), new FakeSink(), new FakeSink()] as const, dodge: new FakeSink(), potion: new FakeSink() };
  return { sinks, p: new ControlsPresenter(sinks) };
}

describe('controls presenter', () => {
  it('copies the view (the shell may reuse its object)', () => {
    const { p } = setup();
    const v = view();
    p.update(v, 0, true);
    v.slots[0].aim = 'none';
    v.slots[0].abilityId = null;
    expect(p.snapshot.slots[0].aim).toBe('location');
    expect(p.snapshot.slots[0].abilityId).toBe('ruinous_leap');
    expect(p.hasView).toBe(true);
  });

  it('shows the cooldown sweep and seconds, and clears them when ready', () => {
    const { p, sinks } = setup();
    p.update(view({ slots: [slot({ cooldownFrac: 0.8, cooldownLeft: 5.6, usable: false }), view().slots[1], view().slots[2]] }), 0, true);
    const s = sinks.abilities[0];
    expect(s.cooldown).toBeCloseTo(0.8, 9);
    expect(s.label).toBe('6');
    // On cooldown → not tinted crimson even though usable is false.
    expect(s.flags.get(ButtonFlag.Unusable)).toBe(false);
    p.update(view(), 1000, true);
    expect(s.cooldown).toBe(0);
    expect(s.label).toBe('');
  });

  it('tints abilities that are off cooldown but unaffordable', () => {
    const { p, sinks } = setup();
    p.update(view({ slots: [view().slots[0], slot({ abilityId: 'reaping_gale', aim: 'none', usable: false }), view().slots[2]] }), 0, true);
    expect(sinks.abilities[1].flags.get(ButtonFlag.Unusable)).toBe(true);
    expect(sinks.abilities[0].flags.get(ButtonFlag.Unusable)).toBe(false);
  });

  it('pulses once when a long cooldown completes, not for short ones', () => {
    const { p, sinks } = setup();
    p.update(view(), 0, true);
    p.update(view({ slots: [slot({ cooldownFrac: 1, cooldownLeft: 7 }), slot({ abilityId: 'reaping_gale', cooldownFrac: 1, cooldownLeft: 0.5 }), view().slots[2]] }), 100, true);
    p.update(view({ slots: [slot({ cooldownFrac: 0.01, cooldownLeft: 0.07 }), slot({ abilityId: 'reaping_gale', cooldownFrac: 0.1, cooldownLeft: 0.05 }), view().slots[2]] }), 200, true);
    expect(sinks.abilities[0].pulses).toBe(0);
    p.update(view({ slots: [slot(), slot({ abilityId: 'reaping_gale' }), view().slots[2]] }), 300, true);
    expect(sinks.abilities[0].pulses).toBe(1);
    expect(sinks.abilities[1].pulses).toBe(0);
    p.update(view({ slots: [slot(), slot({ abilityId: 'reaping_gale' }), view().slots[2]] }), 400, true);
    expect(sinks.abilities[0].pulses).toBe(1);
  });

  it('throttles continuous writes but applies discrete changes immediately', () => {
    const { p, sinks } = setup();
    p.update(view({ resourceFrac: 0.1 }), 0, true);
    const rim0 = sinks.attack.rim;
    p.update(view({ resourceFrac: 0.2 }), CONTROLS_THROTTLE_MS / 3, true);
    expect(sinks.attack.rim).toBe(rim0);
    p.update(view({ resourceFrac: 0.3 }), CONTROLS_THROTTLE_MS + 1, true);
    expect(sinks.attack.rim).toBeCloseTo(0.3, 9);
    // Full rage glows (and fills) right away.
    p.update(view({ resourceFrac: 1 }), CONTROLS_THROTTLE_MS + 2, true);
    expect(sinks.attack.flags.get(ButtonFlag.Full)).toBe(true);
    expect(sinks.attack.rim).toBe(1);
  });

  it('writes nothing while hidden and catches up when shown', () => {
    const { p, sinks } = setup();
    p.update(view({ resourceFrac: 0.4 }), 0, false);
    expect(sinks.attack.writes).toBe(0);
    p.update(view({ resourceFrac: 0.5 }), 5, true);
    expect(sinks.attack.rim).toBeCloseTo(0.5, 9);
  });

  it('drives dodge pips, recharge arc and potion charges / fill', () => {
    const { p, sinks } = setup();
    p.update(view({ dodge: { charges: 1, max: 2, rechargeFrac: 0.4 }, potion: { charges: 0, max: 3, fill: 0.25 } }), 0, true);
    expect(sinks.dodge.pips).toEqual([1, 2]);
    expect(sinks.dodge.rim).toBeCloseTo(0.4, 9);
    expect(sinks.dodge.flags.get(ButtonFlag.Dim)).toBe(false);
    expect(sinks.potion.badge).toBe(0);
    expect(sinks.potion.rim).toBeCloseTo(0.25, 9);
    expect(sinks.potion.flags.get(ButtonFlag.Dim)).toBe(true);
    p.update(view({ dodge: { charges: 2, max: 2, rechargeFrac: 0 }, potion: { charges: 1, max: 3, fill: 0 } }), 10, true);
    expect(sinks.dodge.pulses).toBe(1);
    expect(sinks.potion.pulses).toBe(1);
    expect(sinks.dodge.rim).toBe(0);
  });

  it('marks empty slots', () => {
    const { p, sinks } = setup();
    p.update(view({ slots: [slot({ abilityId: null, icon: null, name: '' }), view().slots[1], view().slots[2]] }), 0, true);
    expect(sinks.abilities[0].flags.get(ButtonFlag.Empty)).toBe(true);
    expect(sinks.abilities[1].icon).toBe('reaping_gale');
    expect(sinks.abilities[2].aria).toBe('Earthsplitter');
  });
});
