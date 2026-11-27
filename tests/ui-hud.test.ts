import { describe, expect, it } from 'vitest';
import { AnnounceQueue, HOLD_SEC, HURRY_HOLD_SEC, LEAVE_SEC } from '../src/ui/hud/announceQueue';
import { LaggingBar } from '../src/ui/hud/laggingBar';
import { ClassSlot, IntSlot, ScaleSlot, StyleNumberSlot, TextSlot } from '../src/ui/hud/slots';
import { waveView } from '../src/ui/hud/waveText';
import type { DirectorState } from '../src/sim/types';

/** Minimal element stand-in that counts DOM writes. */
function fakeElement() {
  const writes = { text: 0, transform: 0, classes: 0, props: 0 };
  const classes = new Set<string>();
  const props = new Map<string, string>();
  let text = '';
  let transform = '';
  const el = {
    get textContent() { return text; },
    set textContent(v: string) { writes.text++; text = v; },
    style: {
      get transform() { return transform; },
      set transform(v: string) { writes.transform++; transform = v; },
      setProperty(k: string, v: string) { writes.props++; props.set(k, v); },
    },
    classList: { toggle(c: string, on: boolean) { writes.classes++; if (on) classes.add(c); else classes.delete(c); return on; } },
  };
  return { el: el as unknown as HTMLElement, writes, classes, props, get text() { return text; }, get transform() { return transform; } };
}

const step = (bar: LaggingBar, target: number, seconds: number, dt = 1 / 60): void => {
  for (let t = 0; t < seconds - 1e-9; t += dt) bar.update(target, dt);
};

describe('LaggingBar', () => {
  it('holds the trail after damage, then drains it to the value', () => {
    const bar = new LaggingBar();
    bar.reset(1);
    bar.update(0.6, 1 / 60);
    expect(bar.value).toBe(0.6);
    expect(bar.trail).toBe(1);
    step(bar, 0.6, 0.4);
    expect(bar.trail).toBe(1);
    step(bar, 0.6, 0.3);
    expect(bar.trail).toBeLessThan(1);
    expect(bar.trail).toBeGreaterThan(0.6);
    step(bar, 0.6, 2);
    expect(bar.trail).toBe(0.6);
    expect(bar.gap).toBe(0);
  });

  it('restarts the hold on every new hit so rapid hits merge', () => {
    const bar = new LaggingBar();
    bar.reset(1);
    for (let i = 1; i <= 5; i++) {
      bar.update(1 - i * 0.05, 1 / 60);
      step(bar, 1 - i * 0.05, 0.3);
    }
    expect(bar.trail).toBe(1);
    expect(bar.value).toBeCloseTo(0.75);
  });

  it('heals immediately and never leaves the trail below the value', () => {
    const bar = new LaggingBar();
    bar.reset(0.5);
    bar.update(0.3, 1 / 60);
    bar.update(0.9, 1 / 60);
    expect(bar.value).toBe(0.9);
    expect(bar.trail).toBe(0.9);
  });

  it('clamps out-of-range targets', () => {
    const bar = new LaggingBar();
    bar.reset(4);
    expect(bar.value).toBe(1);
    bar.update(-3, 1 / 60);
    expect(bar.value).toBe(0);
    bar.update(NaN, 1 / 60);
    expect(bar.value).toBe(0);
  });
});

describe('AnnounceQueue', () => {
  it('shows, holds for the style duration, then hides', () => {
    const q = new AnnounceQueue();
    q.push({ text: 'Wave 3', style: 'wave' });
    expect(q.update(0)).toEqual({ kind: 'show', item: { text: 'Wave 3', sub: undefined, style: 'wave' } });
    expect(q.update(HOLD_SEC.wave - 0.05)).toBeNull();
    expect(q.update(0.1)).toEqual({ kind: 'hide' });
    expect(q.update(LEAVE_SEC + 0.01)).toBeNull();
    expect(q.visible).toBeNull();
  });

  it('waits for the leave transition before showing the next banner, and hurries when others wait', () => {
    const q = new AnnounceQueue();
    q.push({ text: 'Wave 6', style: 'wave' });
    q.push({ text: 'Elite: Frenzied Husk', style: 'elite' });
    expect(q.update(0)?.kind).toBe('show');
    expect(q.update(HURRY_HOLD_SEC + 0.01)).toEqual({ kind: 'hide' });
    expect(q.update(LEAVE_SEC / 2)).toBeNull();
    const next = q.update(LEAVE_SEC);
    expect(next).toEqual({ kind: 'show', item: { text: 'Elite: Frenzied Husk', sub: undefined, style: 'elite' } });
    expect(q.update(HOLD_SEC.elite - 0.1)).toBeNull();
  });

  it('drops duplicates and the oldest waiting banner on overflow', () => {
    const q = new AnnounceQueue();
    q.push({ text: 'A', style: 'info' });
    q.update(0);
    q.push({ text: 'A', style: 'info' });
    expect(q.pending).toBe(0);
    for (const t of ['B', 'C', 'D', 'E', 'F']) q.push({ text: t, style: 'info' });
    expect(q.pending).toBe(4);
    q.clear();
    expect(q.pending).toBe(0);
    expect(q.update(1)).toBeNull();
  });

  it('a defeat banner pre-empts queued banners and cuts the visible one short', () => {
    const q = new AnnounceQueue();
    for (const t of ['Ironclad Grave Knight', 'Frenzied Gorehound', 'Ironclad Gorehound']) q.push({ text: t, style: 'elite' });
    expect(q.update(0)?.kind).toBe('show');
    q.push({ text: 'You have fallen', style: 'defeat' });
    expect(q.pending).toBe(1);
    expect(q.update(0.01)).toEqual({ kind: 'hide' });
    expect(q.update(LEAVE_SEC + 0.01)).toEqual({ kind: 'show', item: { text: 'You have fallen', sub: undefined, style: 'defeat' } });
    expect(q.update(HOLD_SEC.defeat - 0.1)).toBeNull();
  });

  it('victory and defeat linger longer than wave banners', () => {
    expect(HOLD_SEC.victory).toBeGreaterThan(HOLD_SEC.wave);
    expect(HOLD_SEC.defeat).toBeGreaterThan(HOLD_SEC.wave);
  });
});

describe('waveView', () => {
  const d = (over: Partial<DirectorState>): DirectorState => ({
    mode: 'lab', phase: 'fighting', wave: 3, totalWaves: 10, countdown: 0, enemiesAlive: 5, enemiesRemainingInWave: 5, elapsed: 0, dummyDps: 0, ...over,
  });

  it('fighting shows the wave and the foes remaining', () => {
    expect(waveView(d({}))).toMatchObject({ wave: 3, total: 10, label: 'Wave', sub: '5 foes remain', tone: 'fight' });
    expect(waveView(d({ enemiesRemainingInWave: 1, enemiesAlive: 1 })).sub).toBe('1 foe remains');
    expect(waveView(d({ enemiesRemainingInWave: 0, enemiesAlive: 2 })).sub).toBe('2 foes remain');
    expect(waveView(d({ wave: 10 })).label).toBe('Final wave');
  });

  it('intro and intermission count down to the next wave', () => {
    expect(waveView(d({ phase: 'intro', wave: 0, countdown: 2.2 }))).toMatchObject({ wave: 1, sub: 'Begins in 3', tone: 'countdown' });
    expect(waveView(d({ phase: 'intermission', wave: 4, countdown: 0.4 }))).toMatchObject({ wave: 5, sub: 'Begins in 1' });
    expect(waveView(d({ phase: 'intermission', wave: 9, countdown: 3 })).label).toBe('Final wave');
  });

  it('victory and defeat keep the count (the centre banner says the words)', () => {
    expect(waveView(d({ phase: 'victory', wave: 10 }))).toMatchObject({ label: 'Wave', wave: 10, total: 10, headline: '', sub: 'All waves cleared', tone: 'victory' });
    expect(waveView(d({ phase: 'defeat', wave: 7 }))).toMatchObject({ label: 'Wave', wave: 7, headline: '', sub: 'Fallen', tone: 'defeat' });
    expect(waveView(d({ phase: 'defeat', wave: 0 }))).toMatchObject({ headline: 'Fallen', sub: 'Before the first wave', tone: 'defeat' });
    // Never the banner's own words.
    expect(waveView(d({ phase: 'victory', wave: 10 })).headline).not.toBe('Victory');
  });

  it('reuses the output object', () => {
    const out = waveView(d({}));
    expect(waveView(d({ wave: 4 }), out)).toBe(out);
    expect(out.wave).toBe(4);
  });
});

describe('HUD write slots touch the DOM only on change', () => {
  it('TextSlot / IntSlot', () => {
    const f = fakeElement();
    const text = new TextSlot(f.el);
    for (let i = 0; i < 10; i++) text.set('Wave 3');
    text.set('Wave 4');
    expect(f.writes.text).toBe(2);

    const g = fakeElement();
    const int = new IntSlot(g.el, (n) => `${n} hp`);
    for (let i = 0; i < 30; i++) int.set(120.2);
    int.set(119.6);
    int.set(119);
    expect(g.writes.text).toBe(2);
    expect(g.text).toBe('119 hp');
  });

  it('ScaleSlot ignores sub-threshold changes but always lands exactly on 0 and 1', () => {
    const f = fakeElement();
    const s = new ScaleSlot(f.el);
    s.set(0.5);
    s.set(0.5005);
    s.set(0.5009);
    expect(f.writes.transform).toBe(1);
    s.set(0.51);
    expect(f.writes.transform).toBe(2);
    s.set(0.9995);
    s.set(1);
    expect(f.transform).toBe('scaleX(1.0000)');
    s.set(1);
    s.set(7);
    s.set(0.0004);
    s.set(0);
    s.set(-2);
    expect(f.transform).toBe('scaleX(0.0000)');
    expect(f.writes.transform).toBe(6);
  });

  it('ClassSlot / StyleNumberSlot', () => {
    const f = fakeElement();
    const c = new ClassSlot(f.el, 'is-low');
    c.set(true); c.set(true); c.set(false); c.set(false);
    expect(f.writes.classes).toBe(2);
    expect(f.classes.has('is-low')).toBe(false);

    const g = fakeElement();
    const o = new StyleNumberSlot(g.el, 'opacity', 0.05);
    o.set(0.41); o.set(0.39); o.set(0.42);
    expect(g.writes.props).toBe(1);
    o.set(0.6);
    expect(g.props.get('opacity')).toBe('0.600');
  });
});
