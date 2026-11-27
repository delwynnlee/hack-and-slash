/**
 * Flask usability in the controls view: the shell's ControlsView.potion.usable must agree with the
 * simulation's own refusal rule (no charge, full life, dead), and the touch presenter must dim the
 * flask exactly when a press would be refused.
 */
import { describe, expect, it } from 'vitest';
import type { ControlsView } from '../src/app/contracts';
import { ControlsViewBuilder } from '../src/app/controlsView';
import { ButtonFlag } from '../src/input/touch/buttonView';
import { ControlsPresenter, type ButtonSink } from '../src/input/touch/controlsPresenter';
import { createArenaMap } from '../src/sim/arena';
import { createPlayer } from '../src/sim/player';
import { SIM_DT, stepWorld } from '../src/sim/step';
import { emptyIntent, type Entity } from '../src/sim/types';
import { World } from '../src/sim/world';

function lab(): { w: World; p: Entity } {
  const w = new World(createArenaMap(), 7);
  const p = createPlayer(w, { ...w.map.playerSpawn }, 'hollow');
  return { w, p };
}

/** Press the flask once and report whether the simulation accepted it (a charge was spent). */
function pressFlask(w: World, p: Entity): boolean {
  const before = p.player!.potionCharges;
  const intent = emptyIntent();
  intent.potionPressed = true;
  stepWorld(w, intent, SIM_DT);
  return p.player!.potionCharges < before;
}

describe('ControlsView.potion.usable', () => {
  it('is false at full life and the simulation refuses the press', () => {
    const { w, p } = lab();
    const v = new ControlsViewBuilder().build(p);
    expect(v.potion.charges).toBe(3);
    expect(v.potion.usable).toBe(false);
    expect(pressFlask(w, p)).toBe(false);
  });

  it('is true when wounded with a charge, and the simulation accepts the press', () => {
    const { w, p } = lab();
    p.health!.hp = p.health!.max * 0.5;
    const b = new ControlsViewBuilder();
    expect(b.build(p).potion.usable).toBe(true);
    expect(pressFlask(w, p)).toBe(true);
  });

  it('is false with no whole charge left, even when wounded', () => {
    const { w, p } = lab();
    p.health!.hp = p.health!.max * 0.5;
    p.player!.potionCharges = 0;
    p.player!.potionFill = 0.9;
    const v = new ControlsViewBuilder().build(p);
    expect(v.potion.usable).toBe(false);
    expect(v.potion.fill).toBeCloseTo(0.9, 6);
    expect(pressFlask(w, p)).toBe(false);
  });

  it('is false once the Revenant is dead', () => {
    const { p } = lab();
    p.health!.hp = 0;
    p.alive = false;
    expect(new ControlsViewBuilder().build(p).potion.usable).toBe(false);
  });

  it('tracks the same rule frame by frame (reused view object)', () => {
    const { p } = lab();
    const b = new ControlsViewBuilder();
    const v = b.build(p);
    expect(v.potion.usable).toBe(false);
    p.health!.hp -= 1;
    expect(b.build(p)).toBe(v);
    expect(v.potion.usable).toBe(true);
    p.health!.hp = p.health!.max;
    expect(b.build(p).potion.usable).toBe(false);
  });
});

class FlagSink implements ButtonSink {
  readonly flags = new Map<number, boolean>();
  setFlag(flag: ButtonFlag, on: boolean): void { this.flags.set(flag, on); }
  setIcon(): void {}
  setAriaLabel(): void {}
  setCooldown(): void {}
  setRim(): void {}
  setLabel(): void {}
  setBadge(): void {}
  setPips(): void {}
  pulse(): void {}
}

function controls(potion: ControlsView['potion']): ControlsView {
  const slot = { abilityId: 'reaping_gale', icon: 'reaping_gale', name: 'Reaping Gale', cooldownFrac: 0, cooldownLeft: 0, usable: true, aim: 'none' as const, range: 0 };
  return { slots: [{ ...slot }, { ...slot }, { ...slot }], dodge: { charges: 2, max: 2, rechargeFrac: 0 }, potion, resourceFrac: 0 };
}

describe('touch presenter: flask usability', () => {
  const setup = () => {
    const potion = new FlagSink();
    const sinks = { attack: new FlagSink(), abilities: [new FlagSink(), new FlagSink(), new FlagSink()] as const, dodge: new FlagSink(), potion };
    return { potion, p: new ControlsPresenter(sinks) };
  };

  it('marks the flask unusable at full life (charges left) and clears it when wounded', () => {
    const { potion, p } = setup();
    p.update(controls({ charges: 3, max: 3, fill: 0, usable: false }), 0, true);
    expect(potion.flags.get(ButtonFlag.Unusable)).toBe(true);
    expect(potion.flags.get(ButtonFlag.Dim)).toBe(false);
    p.update(controls({ charges: 3, max: 3, fill: 0, usable: true }), 1, true);
    expect(potion.flags.get(ButtonFlag.Unusable)).toBe(false);
  });

  it('dims and disables an empty flask', () => {
    const { potion, p } = setup();
    p.update(controls({ charges: 0, max: 3, fill: 0.4, usable: false }), 0, true);
    expect(potion.flags.get(ButtonFlag.Unusable)).toBe(true);
    expect(potion.flags.get(ButtonFlag.Dim)).toBe(true);
  });

  it('falls back to "has a charge" when a view omits the field', () => {
    const { potion, p } = setup();
    p.update(controls({ charges: 2, max: 3, fill: 0 }), 0, true);
    expect(potion.flags.get(ButtonFlag.Unusable)).toBe(false);
    p.update(controls({ charges: 0, max: 3, fill: 0 }), 1, true);
    expect(potion.flags.get(ButtonFlag.Unusable)).toBe(true);
    expect(p.snapshot.potion.usable).toBe(false);
  });
});
