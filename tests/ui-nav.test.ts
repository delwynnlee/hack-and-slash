import { describe, expect, it } from 'vitest';
import { PadMenuReader, REPEAT_DELAY, REPEAT_INTERVAL, type PadLike } from '../src/ui/nav/padMenu';
import { pickInDirection, type Box } from '../src/ui/nav/spatial';

const box = (x: number, y: number, w = 100, h = 40): Box => ({ x, y, w, h });

describe('pickInDirection', () => {
  // A title-like layout: a column of buttons on the left, a column of cards on the right.
  const enter = box(40, 200, 300, 50);
  const settings = box(40, 260, 145, 44);
  const howTo = box(195, 260, 145, 44);
  const cards = [box(450, 40, 330, 76), box(450, 124, 330, 76), box(450, 208, 330, 76)];
  const all = [enter, settings, howTo, ...cards];
  const others = (from: Box): Box[] => all.filter((b) => b !== from);
  const pick = (from: Box, dir: 'up' | 'down' | 'left' | 'right'): Box | null => {
    const list = others(from);
    const i = pickInDirection(from, list, dir);
    return i < 0 ? null : list[i];
  };

  it('moves down and up within a column', () => {
    expect(pick(enter, 'down')).toBe(settings);
    expect(pick(settings, 'up')).toBe(enter);
    expect(pick(howTo, 'up')).toBe(enter);
    expect(pick(cards[0], 'down')).toBe(cards[1]);
    expect(pick(cards[2], 'up')).toBe(cards[1]);
  });

  it('moves sideways to the aligned neighbour', () => {
    expect(pick(settings, 'right')).toBe(howTo);
    expect(pick(howTo, 'left')).toBe(settings);
    expect(pick(enter, 'right')).toBe(cards[2]);
    expect(pick(cards[2], 'left')).toBe(enter);
  });

  it('returns -1 at the edges', () => {
    expect(pick(cards[0], 'up')).toBeNull();
    expect(pick(cards[1], 'right')).toBeNull();
    expect(pickInDirection(enter, [], 'down')).toBe(-1);
  });

  it('prefers a same-row neighbour over a closer diagonal one', () => {
    const from = box(0, 100, 80, 40);
    const sameRow = box(300, 105, 80, 40);
    const diagonal = box(100, 20, 80, 40);
    expect(pickInDirection(from, [diagonal, sameRow], 'right')).toBe(1);
  });
});

function pad(buttons: Record<number, boolean> = {}, axes: [number, number] = [0, 0]): PadLike {
  const list = Array.from({ length: 17 }, (_, i) => ({ pressed: !!buttons[i], value: buttons[i] ? 1 : 0 }));
  return { connected: true, axes, buttons: list };
}

describe('PadMenuReader', () => {
  it('ignores whatever is held on the first poll after reset', () => {
    const r = new PadMenuReader();
    expect(r.poll([pad({ 9: true, 0: true })], 0.016)).toEqual([]);
    expect(r.poll([pad({ 9: true, 0: true })], 0.016)).toEqual([]);
    expect(r.poll([pad({})], 0.016)).toEqual([]);
    expect(r.poll([pad({ 0: true })], 0.016)).toEqual(['confirm']);
    expect(r.poll([pad({ 1: true, 9: true })], 0.016)).toEqual(['back', 'start']);
  });

  it('moves once per D-pad press, then repeats while held', () => {
    const r = new PadMenuReader();
    r.poll([pad()], 0.016);
    expect(r.poll([pad({ 13: true })], 0.016)).toEqual(['down']);
    let repeats = 0;
    const dt = 0.01;
    const holdFor = REPEAT_DELAY + REPEAT_INTERVAL * 3 + dt / 2;
    for (let t = 0; t < holdFor; t += dt) repeats += r.poll([pad({ 13: true })], dt).length;
    expect(repeats).toBe(4);
    expect(r.poll([pad()], dt)).toEqual([]);
    expect(r.poll([pad({ 12: true })], dt)).toEqual(['up']);
  });

  it('reads the left stick past its threshold and merges several pads', () => {
    const r = new PadMenuReader();
    r.poll([null, pad()], 0.016);
    expect(r.poll([pad({}, [0.3, 0.2]), pad({}, [0.9, 0.1])], 0.016)).toEqual(['right']);
    expect(r.poll([pad({}, [0, -0.8]), null], 0.016)).toEqual(['up']);
    expect(r.poll([{ ...pad({ 0: true }), connected: false }], 0.016)).toEqual([]);
  });

  it('reuses the output array', () => {
    const r = new PadMenuReader();
    const out: ReturnType<PadMenuReader['poll']> = [];
    r.poll([pad()], 0.016, out);
    const same = r.poll([pad({ 14: true })], 0.016, out);
    expect(same).toBe(out);
    expect(out).toEqual(['left']);
  });
});
