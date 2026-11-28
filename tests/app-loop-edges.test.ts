/**
 * Edge-triggered intent fields across catch-up steps (SPEC §2.3; stream F): one frame of three fixed steps runs
 * through the REAL shell path (FixedStepper + FrameIntent, tests/helpers/frameDriver.ts). A loot label tap
 * (`pickupId`), a keyboard G / gamepad pickup (`pickupNearest`) and every M1 press fire on the first step only;
 * held levels survive every step.
 */
import { describe, expect, it } from 'vitest';
import { clearEdges } from '../src/app/intentEdges';
import { IntentAccumulator, composeIntent } from '../src/input/intent';
import { emptyIntent, type InputIntent } from '../src/sim/types';
import { driveFrame, edgesOf } from './helpers/frameDriver';

function pressed(): InputIntent {
  const acc = new IntentAccumulator();
  acc.pressAttack();
  acc.pressDodge();
  acc.pressPotion();
  acc.pressAbility(1, null);
  acc.selectAt({ x: 3, y: 4 });
  acc.pickup(12);
  acc.pickupNearest();
  return composeIntent(acc, { moveX: 1, moveY: 0, aim: null, attackHeld: true, abilityHeld: [false, true, false], slotAim: ['none', 'none', 'none'] });
}

describe('app/intentEdges: one press per sampled intent', () => {
  it('a 3-step frame fires a label tap and a G press once, on the first step', () => {
    const seen: ReturnType<typeof edgesOf>[] = [];
    const held: { move: number; attackHeld: boolean }[] = [];
    const samples = driveFrame(3, pressed, (i) => { seen.push(edgesOf(i)); held.push({ move: i.move.x, attackHeld: i.attackHeld }); });
    expect(samples).toBe(1);
    expect(seen[0]).toEqual({ attack: true, dodge: true, potion: true, select: true, abilities: [false, true, false], pickupId: 12, pickupNearest: true });
    for (const later of seen.slice(1)) {
      expect(later).toEqual({ attack: false, dodge: false, potion: false, select: false, abilities: [false, false, false], pickupId: null, pickupNearest: false });
    }
    expect(held).toEqual([{ move: 1, attackHeld: true }, { move: 1, attackHeld: true }, { move: 1, attackHeld: true }]);
  });

  it('clearEdges resets the pickup fields of an already simulated intent', () => {
    const i = emptyIntent();
    i.pickupId = 4;
    i.pickupNearest = true;
    clearEdges(i);
    expect(i.pickupId).toBeNull();
    expect(i.pickupNearest).toBe(false);
  });

  it('a single-step frame keeps every edge', () => {
    const seen: ReturnType<typeof edgesOf>[] = [];
    driveFrame(1, pressed, (i) => seen.push(edgesOf(i)));
    expect(seen).toHaveLength(1);
    expect(seen[0].pickupId).toBe(12);
  });
});
