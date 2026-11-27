/**
 * Buffer utilities for offline synthesis: mixing, level analysis, loudness normalisation, soft
 * clipping, click-free edges, seamless loops and resampling. All operate in place on Float32Arrays
 * unless they say otherwise.
 */

/** Add `src · gain` into `dst` starting at sample `offset` (clipped to `dst`). */
export function mixInto(dst: Float32Array, src: Float32Array, offset = 0, gain = 1): void {
  const start = Math.max(0, offset);
  const end = Math.min(dst.length, offset + src.length);
  for (let i = start; i < end; i++) dst[i] += src[i - offset] * gain;
}

export function scaleBuffer(buf: Float32Array, gain: number): void {
  for (let i = 0; i < buf.length; i++) buf[i] *= gain;
}

export function peakAbs(buf: Float32Array): number {
  let p = 0;
  for (let i = 0; i < buf.length; i++) {
    const v = buf[i] < 0 ? -buf[i] : buf[i];
    if (v > p) p = v;
  }
  return p;
}

/** Highest RMS over any window of `win` samples (short-term loudness proxy). */
export function maxWindowRms(buf: Float32Array, win: number): number {
  const n = buf.length;
  if (n === 0) return 0;
  const w = Math.max(1, Math.min(Math.round(win), n));
  let sum = 0;
  let best = 0;
  for (let i = 0; i < n; i++) {
    const v = buf[i];
    sum += v * v;
    if (i >= w) {
      const old = buf[i - w];
      sum -= old * old;
    }
    if (i >= w - 1 && sum > best) best = sum;
  }
  return Math.sqrt(Math.max(0, best) / w);
}

/** Loudness window used for normalisation (seconds). */
export const LOUDNESS_WINDOW = 0.05;

/**
 * Scale every channel by one gain so the loudest 50 ms window reaches `targetRms`, without any peak
 * exceeding `ceiling`. Returns the applied gain (0 for silence).
 */
export function normalizeLoudness(channels: readonly Float32Array[], sr: number, targetRms: number, ceiling: number): number {
  let rms = 0;
  let peak = 0;
  const win = LOUDNESS_WINDOW * sr;
  for (const ch of channels) {
    rms = Math.max(rms, maxWindowRms(ch, win));
    peak = Math.max(peak, peakAbs(ch));
  }
  if (rms <= 1e-9 || peak <= 1e-9) return 0;
  const gain = Math.min(targetRms / rms, ceiling / peak);
  for (const ch of channels) scaleBuffer(ch, gain);
  return gain;
}

/** Rational soft clipper ≈ tanh for |x| ≤ 3, monotonic, hard-limited to ±1 beyond. */
export function softClip(x: number): number {
  if (x >= 3) return 1;
  if (x <= -3) return -1;
  const x2 = x * x;
  return (x * (27 + x2)) / (27 + 9 * x2);
}

/** Smoothstep fade-in over `fadeIn` seconds and fade-out over the last `fadeOut` seconds. */
export function fadeEdges(buf: Float32Array, sr: number, fadeIn: number, fadeOut: number): void {
  const n = buf.length;
  const fi = Math.min(n, Math.round(fadeIn * sr));
  for (let i = 0; i < fi; i++) {
    const u = (i + 1) / (fi + 1);
    buf[i] *= u * u * (3 - 2 * u);
  }
  const fo = Math.min(n, Math.round(fadeOut * sr));
  for (let i = 0; i < fo; i++) {
    const u = (i + 1) / (fo + 1);
    buf[n - 1 - i] *= u * u * (3 - 2 * u);
  }
}

/**
 * Seamless loop from a render of `loopLen + xfade` samples: the tail past `loopLen` is cross-faded
 * (equal power, for uncorrelated material such as noise) into the head. Returns a new array of
 * `loopLen` samples whose last sample flows continuously into its first.
 */
export function loopCrossfade(buf: Float32Array, loopLen: number, xfade: number): Float32Array {
  if (buf.length < loopLen + xfade) throw new Error('loopCrossfade: render is shorter than loop + crossfade');
  const out = buf.slice(0, loopLen);
  for (let i = 0; i < xfade; i++) {
    const u = ((i + 0.5) / xfade) * (Math.PI / 2);
    out[i] = buf[i] * Math.sin(u) + buf[loopLen + i] * Math.cos(u);
  }
  return out;
}

/**
 * Seamless loop for periodic material rendered with ringing tails (drum patterns): everything past
 * `loopLen` is wrapped and added back onto the start. Returns a new array of `loopLen` samples.
 */
export function foldLoopTail(buf: Float32Array, loopLen: number): Float32Array {
  const out = buf.slice(0, loopLen);
  for (let i = loopLen; i < buf.length; i++) out[i % loopLen] += buf[i];
  return out;
}

/** Linear-interpolation resample (bake-time fallback when a device rejects a buffer sample rate). */
export function resampleLinear(src: Float32Array, fromRate: number, toRate: number): Float32Array {
  if (fromRate === toRate) return src.slice();
  const ratio = fromRate / toRate;
  const n = Math.max(1, Math.floor((src.length - 1) / ratio) + 1);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = i * ratio;
    const i0 = Math.floor(p);
    const i1 = Math.min(src.length - 1, i0 + 1);
    const f = p - i0;
    out[i] = src[i0] * (1 - f) + src[i1] * f;
  }
  return out;
}
