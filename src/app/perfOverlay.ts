/**
 * Perf overlay — a small DOM panel for playtesting on the owner's iPhone.
 *
 * How to open it
 *  - URL: `?perf=1` forces it on, `?perf=0` forces it off (e.g. http://<lan-ip>:5173/?perf=1 in Safari).
 *  - Installed Home-Screen app (its start URL cannot carry a query): Settings → "Show frame rate"
 *    (Settings.showFps) also opens this panel, next to the HUD's own FPS readout. No long-press or
 *    hidden gesture is involved.
 *
 * What it shows (over the last ~2 s of gameplay frames; refreshed 4×/s)
 *  - frame interval p50 / p95 / max (ms) and the resulting fps,
 *  - sim ms per frame (fixed steps only) p50 / p95 / max, and sim steps per frame (mean / max),
 *  - the rest of the shell's CPU work per frame (render submit, FX, HUD, audio) p95 / max,
 *  - WebGL draw calls per frame (mean / max; counted by wrapping the context's draw functions — the
 *    renderer does not count them itself. The shell owns one shared counter for the run telemetry
 *    and passes each frame's count in PerfSample.draws; a standalone overlay counts while open),
 *  - entity count, renderer debugStats() (sprites, particles, resolution × governor scale),
 *  - JS heap (Chromium only; iOS Safari does not expose it) and the AudioContext state.
 *
 * Cost: recording a frame writes a few numbers into preallocated typed arrays (no allocation). The
 * percentiles, debugStats() and text are computed only when the DOM is refreshed (≤ 4×/s).
 */

/** Window the statistics cover (ms) and DOM refresh interval (ms). */
export const PERF_WINDOW_MS = 2000;
export const PERF_REFRESH_MS = 250;
/** Ring capacity: 2 s at 120 Hz plus headroom. */
const CAPACITY = 320;

/** Overlay URL switch: true = forced on, false = forced off, null = follow Settings.showFps. */
export function perfFromQuery(search: string): boolean | null {
  const m = /[?&]perf(?:=([^&]*))?(?:&|$)/.exec(search);
  if (!m) return null;
  const v = (m[1] ?? '1').toLowerCase();
  return !(v === '0' || v === 'false' || v === 'off');
}

export interface PerfSample {
  /** Frame timestamp (ms, rAF clock). */
  now: number;
  /** Interval since the previous rendered frame (ms). */
  intervalMs: number;
  /** Fixed simulation steps of this frame (ms). */
  simMs: number;
  /** Whole shell work of this frame incl. the simulation (ms). */
  workMs: number;
  steps: number;
  entities: number;
  /** Draw calls of this frame, when the caller counts them (shared counter); else the overlay counts. */
  draws?: number;
}

/** Window statistics (all ms unless noted). */
export interface PerfStats {
  frames: number;
  fps: number;
  intervalP50: number; intervalP95: number; intervalMax: number;
  simP50: number; simP95: number; simMax: number;
  restP95: number; restMax: number;
  stepsMean: number; stepsMax: number;
  drawMean: number; drawMax: number;
  entities: number;
}

/** Extra readouts pulled at refresh time only. */
export interface PerfSources {
  renderer?: () => { sprites: number; particles: number; resolutionScale?: number; resolution?: number; governor?: boolean };
  audioState?: () => string;
  heapBytes?: () => number | null;
  /** A draw counter owned (attached and drained) by the caller; the overlay then only reads PerfSample.draws. */
  sharedDraws?: GlDrawCounter;
}

/**
 * Fixed-capacity ring of per-frame samples with windowed percentiles. record() never allocates;
 * compute() sorts preallocated scratch arrays in place.
 */
export class PerfRing {
  private readonly t = new Float64Array(CAPACITY);
  private readonly interval = new Float32Array(CAPACITY);
  private readonly sim = new Float32Array(CAPACITY);
  private readonly rest = new Float32Array(CAPACITY);
  private readonly steps = new Uint8Array(CAPACITY);
  private readonly draws = new Uint16Array(CAPACITY);
  private readonly ents = new Uint16Array(CAPACITY);
  private readonly scratchA = new Float64Array(CAPACITY);
  private readonly scratchB = new Float64Array(CAPACITY);
  private readonly scratchC = new Float64Array(CAPACITY);
  private head = 0;
  private count = 0;
  readonly stats: PerfStats = {
    frames: 0, fps: 0, intervalP50: 0, intervalP95: 0, intervalMax: 0, simP50: 0, simP95: 0, simMax: 0,
    restP95: 0, restMax: 0, stepsMean: 0, stepsMax: 0, drawMean: 0, drawMax: 0, entities: 0,
  };

  record(s: PerfSample, drawCalls: number): void {
    const i = this.head;
    this.t[i] = s.now;
    this.interval[i] = s.intervalMs;
    this.sim[i] = s.simMs;
    this.rest[i] = Math.max(0, s.workMs - s.simMs);
    this.steps[i] = s.steps > 255 ? 255 : s.steps;
    this.draws[i] = drawCalls > 65535 ? 65535 : drawCalls;
    this.ents[i] = s.entities > 65535 ? 65535 : s.entities;
    this.head = (i + 1) % CAPACITY;
    if (this.count < CAPACITY) this.count++;
  }

  clear(): void {
    this.head = 0;
    this.count = 0;
  }

  /** Statistics over the frames recorded within `windowMs` before `now` (updates and returns `stats`). */
  compute(now: number, windowMs = PERF_WINDOW_MS): PerfStats {
    let n = 0, stepSum = 0, stepMax = 0, drawSum = 0, drawMax = 0, ivSum = 0, ents = 0;
    for (let k = 0; k < this.count; k++) {
      const i = (this.head - 1 - k + CAPACITY) % CAPACITY;
      if (now - this.t[i] > windowMs) break;
      if (k === 0) ents = this.ents[i];
      this.scratchA[n] = this.interval[i];
      this.scratchB[n] = this.sim[i];
      this.scratchC[n] = this.rest[i];
      ivSum += this.interval[i];
      stepSum += this.steps[i];
      if (this.steps[i] > stepMax) stepMax = this.steps[i];
      drawSum += this.draws[i];
      if (this.draws[i] > drawMax) drawMax = this.draws[i];
      n++;
    }
    const st = this.stats;
    st.frames = n;
    st.entities = ents;
    if (n === 0) {
      st.fps = st.intervalP50 = st.intervalP95 = st.intervalMax = st.simP50 = st.simP95 = st.simMax = 0;
      st.restP95 = st.restMax = st.stepsMean = st.stepsMax = st.drawMean = st.drawMax = 0;
      return st;
    }
    const a = this.scratchA.subarray(0, n).sort();
    const b = this.scratchB.subarray(0, n).sort();
    const c = this.scratchC.subarray(0, n).sort();
    st.fps = ivSum > 0 ? (1000 * n) / ivSum : 0;
    st.intervalP50 = pct(a, 0.5); st.intervalP95 = pct(a, 0.95); st.intervalMax = a[n - 1];
    st.simP50 = pct(b, 0.5); st.simP95 = pct(b, 0.95); st.simMax = b[n - 1];
    st.restP95 = pct(c, 0.95); st.restMax = c[n - 1];
    st.stepsMean = stepSum / n; st.stepsMax = stepMax;
    st.drawMean = drawSum / n; st.drawMax = drawMax;
    return st;
  }
}

function pct(sorted: Float64Array, p: number): number {
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * p)))];
}

/**
 * Counts WebGL draw calls by shadowing the context's draw functions with fixed-arity wrappers
 * (no per-call allocation). detach() removes the shadows and restores the prototype methods.
 */
export class GlDrawCounter {
  calls = 0;
  private gl: WebGLRenderingContext | WebGL2RenderingContext | null = null;
  private readonly names = ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced'] as const;

  /** Find the renderer's existing context on `canvas` (never creates one). */
  attach(canvas: HTMLCanvasElement | null): boolean {
    if (this.gl || !canvas) return !!this.gl;
    // getContext() returns the context the renderer created; with another kind (WebGPU / 2D) it is null.
    const gl = (canvas.getContext('webgl2') ?? canvas.getContext('webgl')) as (WebGL2RenderingContext & Record<string, unknown>) | null;
    if (!gl) return false;
    const proto = Object.getPrototypeOf(gl) as Record<string, (...args: number[]) => void>;
    const self = this;
    const de = proto.drawElements, da = proto.drawArrays, dei = proto.drawElementsInstanced, dai = proto.drawArraysInstanced;
    gl.drawElements = function (this: WebGLRenderingContext, m: number, c: number, t: number, o: number) { self.calls++; de.call(this, m, c, t, o); };
    gl.drawArrays = function (this: WebGLRenderingContext, m: number, f: number, c: number) { self.calls++; da.call(this, m, f, c); };
    if (typeof dei === 'function') {
      gl.drawElementsInstanced = function (this: WebGL2RenderingContext, m: number, c: number, t: number, o: number, n: number) { self.calls++; dei.call(this, m, c, t, o, n); };
    }
    if (typeof dai === 'function') {
      gl.drawArraysInstanced = function (this: WebGL2RenderingContext, m: number, f: number, c: number, n: number) { self.calls++; dai.call(this, m, f, c, n); };
    }
    this.gl = gl;
    return true;
  }

  get attached(): boolean { return this.gl !== null; }

  /** Calls since the previous take(). */
  take(): number {
    const n = this.calls;
    this.calls = 0;
    return n;
  }

  detach(): void {
    const gl = this.gl as unknown as Record<string, unknown> | null;
    if (!gl) return;
    for (const name of this.names) {
      if (Object.prototype.hasOwnProperty.call(gl, name)) delete gl[name];
    }
    this.gl = null;
    this.calls = 0;
  }
}

const STYLE = [
  'position:fixed', 'z-index:60', 'pointer-events:none', 'margin:0',
  'left:max(env(safe-area-inset-left,0px),12px)', 'top:calc(max(env(safe-area-inset-top,0px),10px) + 56px)',
  'padding:4px 6px', 'border-radius:6px', 'background:rgba(6,5,8,0.72)', 'border:1px solid rgba(184,145,58,0.45)',
  'color:#e8dcc0', 'font:10px/1.35 ui-monospace,Menlo,monospace', 'white-space:pre', 'font-variant-numeric:tabular-nums',
  'contain:layout paint style',
].join(';');

const f1 = (v: number): string => (Number.isFinite(v) ? v.toFixed(1) : '-');
const f2 = (v: number): string => (Number.isFinite(v) ? v.toFixed(2) : '-');

export class PerfOverlay {
  readonly el: HTMLPreElement;
  readonly ring = new PerfRing();
  readonly draws: GlDrawCounter;
  private readonly ownsDraws: boolean;
  private visible = false;
  private lastDom = Number.NEGATIVE_INFINITY;
  private text = '';
  /** Milliseconds the last run start spent finishing audio bakes (0 = none were pending). */
  runStartBakeMs = 0;

  constructor(
    private readonly doc: Document,
    private readonly canvas: () => HTMLCanvasElement | null,
    private readonly sources: PerfSources = {},
  ) {
    this.draws = sources.sharedDraws ?? new GlDrawCounter();
    this.ownsDraws = !sources.sharedDraws;
    const el = doc.createElement('pre');
    el.className = 'hc-perf';
    el.setAttribute('aria-hidden', 'true');
    el.style.cssText = STYLE;
    el.style.display = 'none';
    this.el = el;
    (doc.body ?? doc.documentElement).appendChild(el);
  }

  get shown(): boolean { return this.visible; }

  setVisible(on: boolean): void {
    if (on === this.visible) return;
    this.visible = on;
    this.el.style.display = on ? 'block' : 'none';
    if (on) {
      if (this.ownsDraws) this.draws.attach(this.canvas());
      this.ring.clear();
      this.lastDom = Number.NEGATIVE_INFINITY;
    } else if (this.ownsDraws) {
      this.draws.detach();
    }
  }

  /** Record one gameplay frame (allocation-free) and refresh the text if due. */
  frame(s: PerfSample): void {
    if (!this.visible) return;
    let draws: number;
    if (this.ownsDraws) {
      if (!this.draws.attached) this.draws.attach(this.canvas());
      draws = this.draws.take();
    } else {
      draws = s.draws ?? 0;
    }
    this.ring.record(s, draws);
    if (s.now - this.lastDom >= PERF_REFRESH_MS) this.refresh(s.now);
  }

  /** A frame without gameplay (menus): drop draw calls counted meanwhile. */
  idle(): void {
    if (this.visible && this.ownsDraws) this.draws.take();
  }

  /** Clear the window (a new run started). */
  reset(): void {
    this.ring.clear();
  }

  dispose(): void {
    if (this.ownsDraws) this.draws.detach();
    this.el.remove();
  }

  private refresh(now: number): void {
    this.lastDom = now;
    const st = this.ring.compute(now);
    const r = this.sources.renderer?.();
    const heap = this.sources.heapBytes?.() ?? null;
    const audio = this.sources.audioState?.() ?? '-';
    const res = r && r.resolution !== undefined
      ? `res ${f2(r.resolution)}${r.resolutionScale !== undefined && r.resolutionScale < 1 ? ` (gov ×${f2(r.resolutionScale)})` : ''}`
      : '';
    const text =
      `fps ${f1(st.fps)}  frame p50 ${f1(st.intervalP50)} p95 ${f1(st.intervalP95)} max ${f1(st.intervalMax)} ms\n`
      + `sim p50 ${f2(st.simP50)} p95 ${f2(st.simP95)} max ${f2(st.simMax)} ms  steps ${f2(st.stepsMean)}/${st.stepsMax}\n`
      + `rest p95 ${f2(st.restP95)} max ${f2(st.restMax)} ms  draws ${f1(st.drawMean)}/${st.drawMax}${this.draws.attached ? '' : ' (n/a)'}\n`
      + `ents ${st.entities}  ${r ? `spr ${r.sprites} pts ${r.particles}  ${res}` : ''}\n`
      + `heap ${heap === null ? 'n/a' : `${f1(heap / 1048576)} MB`}  audio ${audio}${this.runStartBakeMs > 0 ? `  bake@start ${f1(this.runStartBakeMs)} ms` : ''}`;
    if (text !== this.text) {
      this.text = text;
      this.el.textContent = text;
    }
  }
}

/** performance.memory where it exists (Chromium); null elsewhere (Safari). */
export function jsHeapBytes(): number | null {
  const mem = (typeof performance !== 'undefined' ? (performance as Performance & { memory?: { usedJSHeapSize?: number } }).memory : undefined);
  return mem && typeof mem.usedJSHeapSize === 'number' ? mem.usedJSHeapSize : null;
}
