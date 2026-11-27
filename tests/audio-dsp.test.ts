import { describe, expect, it } from 'vitest';
import {
  fadeEdges, foldLoopTail, loopCrossfade, maxWindowRms, mixInto, normalizeLoudness, peakAbs, resampleLinear, softClip,
} from '../src/audio/dsp/buffer';
import { Curve, CurveGen } from '../src/audio/dsp/curve';
import { EnvGen, envDuration, envValue, smoothstep01, type EnvSpec } from '../src/audio/dsp/envelope';
import { DcBlocker, OnePole, Svf } from '../src/audio/dsp/filters';
import { oscSample, polyBlep, Resonator } from '../src/audio/dsp/oscillators';
import { Noise, NoiseSource } from '../src/audio/dsp/random';

const rms = (a: ArrayLike<number>): number => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * a[i];
  return Math.sqrt(s / a.length);
};

describe('noise generator', () => {
  it('is deterministic per seed and differs between seeds', () => {
    const a = new Noise(1234), b = new Noise(1234), c = new Noise(1235);
    const sa: number[] = [], sb: number[] = [], sc: number[] = [];
    for (let i = 0; i < 64; i++) { sa.push(a.nextU32()); sb.push(b.nextU32()); sc.push(c.nextU32()); }
    expect(sa).toEqual(sb);
    expect(sa).not.toEqual(sc);
  });

  it('handles seed 0 and produces well-spread uniform values', () => {
    const n = new Noise(0);
    let sum = 0, min = 1, max = 0;
    for (let i = 0; i < 20000; i++) {
      const u = n.uniform();
      expect(u).toBeGreaterThanOrEqual(0);
      expect(u).toBeLessThan(1);
      sum += u; min = Math.min(min, u); max = Math.max(max, u);
    }
    expect(sum / 20000).toBeCloseTo(0.5, 1);
    expect(min).toBeLessThan(0.01);
    expect(max).toBeGreaterThan(0.99);
  });

  it('range helpers stay inside their bounds', () => {
    const n = new Noise(99);
    for (let i = 0; i < 1000; i++) {
      const w = n.white();
      expect(w).toBeGreaterThanOrEqual(-1);
      expect(w).toBeLessThan(1);
      const l = n.logRange(100, 1000);
      expect(l).toBeGreaterThanOrEqual(100);
      expect(l).toBeLessThanOrEqual(1000);
      const k = n.int(2, 4);
      expect([2, 3, 4]).toContain(k);
      const v = n.vary(0.1);
      expect(v).toBeGreaterThanOrEqual(0.9);
      expect(v).toBeLessThan(1.1);
    }
  });

  it('coloured noise sources share a common RMS and darken with colour', () => {
    const measure = (color: 'white' | 'pink' | 'brown') => {
      const src = new NoiseSource(new Noise(7), color);
      const x = new Float64Array(100000);
      for (let i = 0; i < x.length; i++) x[i] = src.next();
      const diff = new Float64Array(x.length - 1);
      for (let i = 1; i < x.length; i++) diff[i - 1] = x[i] - x[i - 1];
      return { level: rms(x), hf: rms(diff) / rms(x) };
    };
    const w = measure('white'), p = measure('pink'), b = measure('brown');
    for (const m of [w, p, b]) expect(m.level).toBeCloseTo(0.5, 1);
    expect(p.hf).toBeLessThan(w.hf);
    expect(b.hf).toBeLessThan(p.hf);
  });

  it('coloured noise is deterministic for the same seed', () => {
    const a = new NoiseSource(new Noise(5), 'pink'), b = new NoiseSource(new Noise(5), 'pink');
    for (let i = 0; i < 500; i++) expect(a.next()).toBe(b.next());
  });
});

describe('envelopes', () => {
  it('attack rises smoothly, hold stays at 1, exp decay reaches −60 dB at T60', () => {
    const env: EnvSpec = { a: 0.1, h: 0.05, d: 0.5 };
    expect(envValue(env, -0.01)).toBe(0);
    expect(envValue(env, 0)).toBe(0);
    expect(envValue(env, 0.05)).toBeCloseTo(0.5, 12);
    expect(envValue(env, 0.1)).toBe(1);
    expect(envValue(env, 0.12)).toBe(1);
    expect(envValue(env, 0.15 + 0.5)).toBeCloseTo(0.001, 9);
    expect(envValue(env, 0.15 + 0.25)).toBeCloseTo(Math.sqrt(0.001), 9);
    expect(envDuration(env)).toBeCloseTo(0.65, 12);
  });

  it('smooth and linear decays end exactly at zero', () => {
    expect(envValue({ a: 0, d: 0.2, shape: 'smooth' }, 0.1)).toBeCloseTo(0.5, 12);
    expect(envValue({ a: 0, d: 0.2, shape: 'smooth' }, 0.2)).toBe(0);
    expect(envValue({ a: 0, d: 0.2, shape: 'linear' }, 0.05)).toBeCloseTo(0.75, 12);
    expect(envValue({ a: 0, d: 0.2, shape: 'linear' }, 0.3)).toBe(0);
  });

  it('a zero attack starts at full level', () => {
    expect(envValue({ a: 0, d: 0.1 }, 0)).toBe(1);
    expect(new EnvGen({ a: 0, d: 0.1 }, 1000).next()).toBe(1);
  });

  it('EnvGen matches the scalar envelope sample by sample for every shape', () => {
    const sr = 8000;
    const specs: EnvSpec[] = [
      { a: 0.013, h: 0.02, d: 0.3 },
      { a: 0.05, d: 0.2, shape: 'smooth' },
      { a: 0.0, h: 0.01, d: 0.1, shape: 'linear' },
      { a: 0.2, d: 1.1, shape: 'exp' },
    ];
    for (const env of specs) {
      const gen = new EnvGen(env, sr);
      const n = EnvGen.length(env, sr);
      for (let i = 0; i < n; i++) expect(Math.abs(gen.next() - envValue(env, i / sr))).toBeLessThan(1e-6);
    }
  });

  it('smoothstep01 is clamped and symmetric', () => {
    expect(smoothstep01(-1)).toBe(0);
    expect(smoothstep01(2)).toBe(1);
    expect(smoothstep01(0.25) + smoothstep01(0.75)).toBeCloseTo(1, 12);
  });
});

describe('curves', () => {
  it('holds constants and the end values outside the breakpoints', () => {
    expect(new Curve(440).at(3)).toBe(440);
    const c = new Curve([0.1, 100, 0.2, 400]);
    expect(c.at(0)).toBe(100);
    expect(c.at(1)).toBe(400);
  });

  it('interpolates geometrically in exp mode and linearly in lin mode', () => {
    expect(new Curve([0, 100, 1, 400]).at(0.5)).toBeCloseTo(200, 9);
    expect(new Curve([0, 100, 1, 400], 'lin').at(0.5)).toBeCloseTo(250, 9);
    const peak = new Curve([0, 300, 0.1, 1200, 0.3, 300]);
    expect(peak.at(0.1)).toBeCloseTo(1200, 9);
    expect(peak.at(0.2)).toBeCloseTo(600, 9);
  });

  it('CurveGen tracks Curve.at without drift', () => {
    const sr = 16000;
    for (const mode of ['exp', 'lin'] as const) {
      const curve = new Curve([0.01, 80, 0.25, 2400, 0.26, 2400, 0.7, 120], mode);
      const gen = new CurveGen(curve, sr);
      for (let i = 0; i < sr; i++) {
        const want = curve.at(i / sr);
        expect(Math.abs(gen.next() - want) / want).toBeLessThan(1e-6);
      }
    }
  });

  it('rejects malformed breakpoint lists', () => {
    expect(() => new Curve([0, 1, 2])).toThrow();
    expect(() => new Curve([0.5, 1, 0.1, 2])).toThrow();
  });
});

describe('filters', () => {
  const sine = (f: number, sr: number, n: number): Float64Array => {
    const out = new Float64Array(n);
    for (let i = 0; i < n; i++) out[i] = Math.sin((2 * Math.PI * f * i) / sr);
    return out;
  };
  const steadyGain = (process: (x: number) => number, f: number, sr: number): number => {
    const x = sine(f, sr, sr);
    const y = new Float64Array(x.length);
    for (let i = 0; i < x.length; i++) y[i] = process(x[i]);
    return rms(y.subarray(sr / 2)) / rms(x.subarray(sr / 2));
  };

  it('Svf low-pass passes lows and cuts highs', () => {
    const sr = 32000;
    const lp1 = new Svf(sr, 'lp', 500, 0.707);
    expect(steadyGain((x) => lp1.process(x), 100, sr)).toBeGreaterThan(0.95);
    const lp2 = new Svf(sr, 'lp', 500, 0.707);
    expect(steadyGain((x) => lp2.process(x), 4000, sr)).toBeLessThan(0.03);
  });

  it('Svf band-pass has unity gain at its centre regardless of Q', () => {
    const sr = 32000;
    for (const q of [0.7, 2, 8]) {
      const bp = new Svf(sr, 'bp', 1000, q);
      expect(steadyGain((x) => bp.process(x), 1000, sr)).toBeCloseTo(1, 2);
    }
    const narrow = new Svf(sr, 'bp', 1000, 8);
    expect(steadyGain((x) => narrow.process(x), 3000, sr)).toBeLessThan(0.1);
  });

  it('Svf high-pass removes DC and stays stable at extreme settings', () => {
    const hp = new Svf(16000, 'hp', 200, 0.707);
    let y = 1;
    for (let i = 0; i < 16000; i++) y = hp.process(1);
    expect(Math.abs(y)).toBeLessThan(1e-3);
    const wild = new Svf(16000, 'lp', 1e9, 0.001);
    const noise = new Noise(3);
    for (let i = 0; i < 20000; i++) {
      if (i % 16 === 0) wild.set(noise.range(1, 20000), noise.range(0.01, 30));
      expect(Number.isFinite(wild.process(noise.white()))).toBe(true);
    }
  });

  it('OnePole and DcBlocker shape as expected', () => {
    const sr = 16000;
    const lp = new OnePole(sr, 200);
    expect(steadyGain((x) => lp.lp(x), 50, sr)).toBeGreaterThan(0.9);
    const lp2 = new OnePole(sr, 200);
    expect(steadyGain((x) => lp2.lp(x), 5000, sr)).toBeLessThan(0.1);
    const hp = new OnePole(sr, 200);
    expect(steadyGain((x) => hp.hp(x), 5000, sr)).toBeGreaterThan(0.95);
    const dc = new DcBlocker();
    let y = 0;
    for (let i = 0; i < 5000; i++) y = dc.process(0.5);
    expect(Math.abs(y)).toBeLessThan(1e-4);
  });
});

describe('oscillators', () => {
  it('polyBLEP only corrects next to the discontinuity', () => {
    expect(polyBlep(0.5, 0.01)).toBe(0);
    expect(polyBlep(0.001, 0.01)).not.toBe(0);
    expect(polyBlep(0.999, 0.01)).not.toBe(0);
    expect(polyBlep(0.5, 0)).toBe(0);
  });

  it('waves stay in [-1, 1]', () => {
    for (const wave of ['sine', 'saw', 'square', 'tri'] as const) {
      for (let p = 0; p < 1; p += 0.001) {
        const v = oscSample(wave, p, 0.01);
        expect(v).toBeGreaterThanOrEqual(-1.0001);
        expect(v).toBeLessThanOrEqual(1.0001);
      }
    }
    expect(oscSample('tri', 0.25, 0.01)).toBeCloseTo(0, 12);
    expect(oscSample('tri', 0.5, 0.01)).toBeCloseTo(1, 12);
  });

  it('Resonator produces an exactly damped sine', () => {
    const sr = 8000, f = 440, t60 = 0.5, amp = 0.8;
    const res = new Resonator(f, t60, amp, sr);
    const r = Math.exp(-Math.log(1000) / (t60 * sr));
    const w = (2 * Math.PI * f) / sr;
    for (let n = 0; n < 4000; n++) {
      expect(res.next()).toBeCloseTo(amp * Math.pow(r, n) * Math.sin(w * n), 6);
    }
  });

  it('Resonator is silent above Nyquist or with no decay', () => {
    expect(new Resonator(9000, 1, 1, 16000).silent).toBe(true);
    expect(new Resonator(440, 0, 1, 16000).silent).toBe(true);
    const silent = new Resonator(9000, 1, 1, 16000);
    for (let i = 0; i < 10; i++) expect(Math.abs(silent.next())).toBe(0);
  });
});

describe('buffer utilities', () => {
  it('mixInto adds with gain and clips to the destination', () => {
    const dst = new Float32Array(4);
    mixInto(dst, Float32Array.of(1, 1, 1), 2, 0.5);
    expect(Array.from(dst)).toEqual([0, 0, 0.5, 0.5]);
    mixInto(dst, Float32Array.of(1, 1), -1, 1);
    expect(Array.from(dst)).toEqual([1, 0, 0.5, 0.5]);
  });

  it('measures peak and windowed RMS', () => {
    const buf = new Float32Array(1000);
    for (let i = 400; i < 500; i++) buf[i] = i % 2 === 0 ? 0.5 : -0.5;
    expect(peakAbs(buf)).toBe(0.5);
    expect(maxWindowRms(buf, 100)).toBeCloseTo(0.5, 6);
    expect(maxWindowRms(buf, 1000)).toBeCloseTo(Math.sqrt(0.25 * 0.1), 6);
    expect(maxWindowRms(new Float32Array(0), 10)).toBe(0);
  });

  it('normalises loudness to the target while respecting the peak ceiling', () => {
    const sr = 1000;
    const steady = new Float32Array(1000).fill(0.1);
    normalizeLoudness([steady], sr, 0.25, 0.95);
    expect(maxWindowRms(steady, 50)).toBeCloseTo(0.25, 5);
    const spiky = new Float32Array(1000);
    spiky[10] = 0.5;
    normalizeLoudness([spiky], sr, 0.25, 0.95);
    expect(peakAbs(spiky)).toBeCloseTo(0.95, 5);
    expect(normalizeLoudness([new Float32Array(10)], sr, 0.25, 0.95)).toBe(0);
  });

  it('softClip is odd, monotonic and bounded', () => {
    let prev = -Infinity;
    for (let x = -5; x <= 5; x += 0.01) {
      const y = softClip(x);
      expect(y).toBeGreaterThanOrEqual(prev);
      expect(Math.abs(y)).toBeLessThanOrEqual(1);
      expect(softClip(-x)).toBeCloseTo(-y, 12);
      prev = y;
    }
    expect(softClip(0.1)).toBeCloseTo(Math.tanh(0.1), 3);
  });

  it('fadeEdges silences both ends without touching the middle', () => {
    const buf = new Float32Array(100).fill(1);
    fadeEdges(buf, 1000, 0.01, 0.02);
    expect(buf[0]).toBeLessThan(0.1);
    expect(buf[99]).toBeLessThan(0.05);
    expect(buf[50]).toBe(1);
  });

  it('loopCrossfade makes the wrap point continuous', () => {
    const src = new Float32Array(1200);
    const n = new Noise(11);
    for (let i = 0; i < src.length; i++) src[i] = n.white();
    const loop = loopCrossfade(src, 1000, 200);
    expect(loop.length).toBe(1000);
    // The last loop sample is followed, in the original render, by src[1000], which is what the
    // cross-faded head starts with.
    expect(loop[0]).toBeCloseTo(src[1000] * Math.cos((0.5 / 200) * (Math.PI / 2)) + src[0] * Math.sin((0.5 / 200) * (Math.PI / 2)), 6);
    expect(loop[999]).toBe(src[999]);
    expect(loop[500]).toBe(src[500]);
    expect(() => loopCrossfade(src, 1100, 200)).toThrow();
  });

  it('foldLoopTail wraps ringing tails onto the start', () => {
    const src = Float32Array.of(1, 2, 3, 4, 10, 20);
    expect(Array.from(foldLoopTail(src, 4))).toEqual([11, 22, 3, 4]);
  });

  it('resampleLinear preserves duration and interpolates', () => {
    const src = Float32Array.of(0, 1, 2, 3, 4);
    const up = resampleLinear(src, 1000, 2000);
    expect(up.length).toBe(9);
    expect(up[1]).toBeCloseTo(0.5, 6);
    expect(up[8]).toBeCloseTo(4, 6);
    const same = resampleLinear(src, 1000, 1000);
    expect(Array.from(same)).toEqual([0, 1, 2, 3, 4]);
    expect(same).not.toBe(src);
  });
});
