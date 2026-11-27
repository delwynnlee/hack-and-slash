/**
 * Perf overlay: URL switch, windowed frame statistics, draw-call counting on a WebGL-like context,
 * and the DOM refresh throttle (≤ 4 writes per second).
 */
import { describe, expect, it } from 'vitest';
import { GlDrawCounter, PERF_REFRESH_MS, PerfOverlay, PerfRing, perfFromQuery, type PerfSample } from '../src/app/perfOverlay';

const sample = (now: number, over: Partial<PerfSample> = {}): PerfSample => ({ now, intervalMs: 16.7, simMs: 1, workMs: 3, steps: 1, entities: 10, ...over });

describe('perfFromQuery', () => {
  it('reads ?perf=1 / ?perf / ?perf=0 and ignores look-alikes', () => {
    expect(perfFromQuery('?perf=1')).toBe(true);
    expect(perfFromQuery('?perf')).toBe(true);
    expect(perfFromQuery('?a=2&perf=on')).toBe(true);
    expect(perfFromQuery('?perf=0')).toBe(false);
    expect(perfFromQuery('?perf=false&x=1')).toBe(false);
    expect(perfFromQuery('')).toBeNull();
    expect(perfFromQuery('?perfect=1')).toBeNull();
  });
});

describe('PerfRing', () => {
  it('computes percentiles over the last 2 s only', () => {
    const r = new PerfRing();
    // An old hitch outside the window must not count.
    r.record(sample(0, { intervalMs: 200, simMs: 30 }), 0);
    for (let i = 1; i <= 120; i++) r.record(sample(5000 + i * 16, { intervalMs: i === 60 ? 50 : 16, simMs: i === 60 ? 4 : 1, workMs: i === 60 ? 9 : 3, steps: i === 60 ? 3 : 1, entities: 12 }), 20);
    const st = r.compute(5000 + 120 * 16);
    expect(st.frames).toBe(120);
    expect(st.intervalP50).toBe(16);
    expect(st.intervalMax).toBe(50);
    expect(st.simMax).toBe(4);
    expect(st.simP50).toBe(1);
    expect(st.restMax).toBe(5);
    expect(st.stepsMax).toBe(3);
    expect(st.stepsMean).toBeCloseTo(122 / 120, 6);
    expect(st.drawMean).toBe(20);
    expect(st.entities).toBe(12);
    expect(st.fps).toBeGreaterThan(55);
  });

  it('wraps without growing and reports an empty window', () => {
    const r = new PerfRing();
    for (let i = 0; i < 2000; i++) r.record(sample(i * 8), 1);
    expect(r.compute(2000 * 8).frames).toBeLessThanOrEqual(320);
    expect(r.compute(1e9).frames).toBe(0);
  });
});

class FakeGlProto {
  drawn: string[] = [];
  drawElements(): void { this.drawn.push('e'); }
  drawArrays(): void { this.drawn.push('a'); }
  drawElementsInstanced(): void { this.drawn.push('ei'); }
  drawArraysInstanced(): void { this.drawn.push('ai'); }
}

describe('GlDrawCounter', () => {
  it('counts draws on the existing context and restores it on detach', () => {
    const gl = new FakeGlProto();
    const canvas = { getContext: (kind: string) => (kind === 'webgl2' ? gl : null) } as unknown as HTMLCanvasElement;
    const c = new GlDrawCounter();
    expect(c.attach(canvas)).toBe(true);
    const g = gl as unknown as WebGL2RenderingContext;
    g.drawElements(4, 6, 5123, 0);
    g.drawArrays(4, 0, 3);
    g.drawElementsInstanced(4, 6, 5123, 0, 2);
    g.drawArraysInstanced(4, 0, 3, 2);
    expect(gl.drawn).toEqual(['e', 'a', 'ei', 'ai']);
    expect(c.take()).toBe(4);
    expect(c.take()).toBe(0);
    c.detach();
    g.drawArrays(4, 0, 3);
    expect(c.calls).toBe(0);
    expect(Object.prototype.hasOwnProperty.call(gl, 'drawArrays')).toBe(false);
  });

  it('never creates a context on a canvas without WebGL', () => {
    const c = new GlDrawCounter();
    expect(c.attach({ getContext: () => null } as unknown as HTMLCanvasElement)).toBe(false);
    expect(c.attach(null)).toBe(false);
  });
});

/** Just enough DOM for the overlay. */
function fakeDoc() {
  let writes = 0;
  const el = {
    className: '', style: { cssText: '', display: '' } as Record<string, string>,
    setAttribute() {}, remove() { removed = true; },
    get textContent() { return ''; }, set textContent(_v: string) { writes++; },
  };
  let removed = false;
  const doc = { createElement: () => el, body: { appendChild() {} } } as unknown as Document;
  return { doc, el, writes: () => writes, removed: () => removed };
}

describe('PerfOverlay', () => {
  it('refreshes the DOM at most 4 times a second and only while shown', () => {
    const d = fakeDoc();
    const o = new PerfOverlay(d.doc, () => null, { renderer: () => ({ sprites: 1, particles: 2, resolution: 2, resolutionScale: 1 }), heapBytes: () => null });
    for (let t = 0; t < 1000; t += 8) o.frame(sample(t));
    expect(d.writes()).toBe(0);
    o.setVisible(true);
    expect(d.el.style.display).toBe('block');
    let t = 1000;
    for (; t < 3000; t += 1000 / 120) o.frame(sample(t, { intervalMs: 1000 / 120 }));
    expect(d.writes()).toBeGreaterThan(0);
    expect(d.writes()).toBeLessThanOrEqual(Math.ceil(2000 / PERF_REFRESH_MS) + 1);
    o.setVisible(false);
    expect(d.el.style.display).toBe('none');
    o.dispose();
    expect(d.removed()).toBe(true);
  });
});
