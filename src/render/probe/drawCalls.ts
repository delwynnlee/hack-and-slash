/**
 * Draw-call counter (SPEC §10 "Draw calls p95 ≤ 30"; report v3 "Render" row). Owner: stream D.
 *
 * Wraps the WebGL context's draw entry points (drawElements / drawArrays and their instanced variants) with a
 * counter that is only incremented between beginFrame() and endFrame() (the main stage render; the light map
 * and bakes are excluded). The wrappers forward every argument unchanged, so rendering is identical. When the
 * context cannot be reached (a WebGPU renderer, a test double), `lastFrame` stays null.
 */
import type { Renderer } from 'pixi.js';

type GlLike = Record<string, unknown>;
const ENTRY_POINTS = ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced'] as const;

export class DrawCallCounter {
  private gl: GlLike | null = null;
  private originals = new Map<string, unknown>();
  private counting = false;
  private n = 0;
  /** Draw calls of the latest counted frame (null = not instrumented). */
  lastFrame: number | null = null;

  attach(renderer: Renderer): void {
    const gl = (renderer as unknown as { gl?: GlLike }).gl;
    if (!gl || this.gl) return;
    this.gl = gl;
    for (const name of ENTRY_POINTS) {
      const fn = gl[name];
      if (typeof fn !== 'function') continue;
      this.originals.set(name, fn);
      const self = this;
      const f = fn as (a: unknown, b: unknown, c: unknown, d: unknown, e: unknown) => unknown;
      // Fixed arity (no rest array per call); WebGL ignores the extra undefined arguments.
      gl[name] = function (a: unknown, b: unknown, c: unknown, d: unknown, e: unknown): unknown {
        if (self.counting) self.n++;
        return f.call(gl, a, b, c, d, e);
      };
    }
    this.lastFrame = 0;
  }

  beginFrame(): void { this.n = 0; this.counting = this.gl !== null; }

  endFrame(): void {
    if (!this.counting) return;
    this.counting = false;
    this.lastFrame = this.n;
  }

  detach(): void {
    const gl = this.gl;
    if (!gl) return;
    for (const [name, fn] of this.originals) gl[name] = fn;
    this.originals.clear();
    this.gl = null;
    this.lastFrame = null;
  }
}
