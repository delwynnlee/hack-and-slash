import { describe, expect, it } from 'vitest';
import { Camera, fitZoom, smoothDamp } from '../src/render/camera';
import { depthKey, isoToWorld, isoX, isoY, projectDir, worldAngleToScreen } from '../src/render/iso';

function makeCamera(): Camera {
  const cam = new Camera();
  cam.setViewport(852, 393);
  cam.snapTo(12.3, 7.9);
  return cam;
}

describe('iso projection', () => {
  it('matches the ARCHITECTURE.md formula', () => {
    expect(isoX(3, 1)).toBe(64);
    expect(isoY(3, 1)).toBe(64);
    expect(isoY(3, 1, 1)).toBe(32);
  });

  it('inverts ground points exactly', () => {
    const out = { x: 0, y: 0 };
    for (const [x, y] of [[0, 0], [5.5, -2.25], [-3, 17], [25.9, 0.1]]) {
      isoToWorld(isoX(x, y), isoY(x, y), out);
      expect(out.x).toBeCloseTo(x, 10);
      expect(out.y).toBeCloseTo(y, 10);
    }
  });

  it('projects directions linearly', () => {
    const out = { x: 0, y: 0 };
    projectDir(1, 0, 0, out);
    expect(out).toEqual({ x: 32, y: 16 });
    projectDir(0, 0, 1, out);
    expect(out).toEqual({ x: 0, y: -32 });
  });

  it('sorts by x + y with z as a tie-breaker', () => {
    expect(depthKey(2, 3)).toBeLessThan(depthKey(3, 3));
    expect(depthKey(2, 3, 1)).toBeGreaterThan(depthKey(2, 3, 0));
    expect(depthKey(2, 3, 5)).toBeLessThan(depthKey(2.2, 3));
  });

  it('maps world angles to screen angles', () => {
    expect(worldAngleToScreen(0)).toBeCloseTo(Math.atan2(16, 32), 10);
    expect(worldAngleToScreen(-Math.PI / 4)).toBeCloseTo(0, 10); // world (1,-1) → screen right
    expect(worldAngleToScreen(Math.PI / 4)).toBeCloseTo(Math.PI / 2, 10); // world (1,1) → screen down
  });
});

describe('Camera', () => {
  it('frames ~17.5 tile diamonds across a landscape phone', () => {
    const z = fitZoom(852, 393);
    expect(852 / (64 * z)).toBeCloseTo(17.5, 6);
    // Portrait uses the long axis so framing does not collapse.
    expect(fitZoom(393, 852)).toBeCloseTo(z, 10);
    // Clamped on huge displays.
    expect(fitZoom(10000, 5000)).toBeLessThanOrEqual(2.4);
  });

  it('puts the camera centre in the middle of the viewport', () => {
    const cam = makeCamera();
    const s = cam.worldToScreen({ x: cam.x, y: cam.y });
    expect(s.x).toBeCloseTo(426, 9);
    expect(s.y).toBeCloseTo(196.5, 9);
  });

  it('round-trips worldToScreen → screenToWorld', () => {
    const cam = makeCamera();
    for (const p of [{ x: 0, y: 0 }, { x: 12.3, y: 7.9 }, { x: 20.5, y: 3.25 }, { x: -4, y: 31 }]) {
      const back = cam.screenToWorld(cam.worldToScreen(p));
      expect(back.x).toBeCloseTo(p.x, 9);
      expect(back.y).toBeCloseTo(p.y, 9);
    }
  });

  it('round-trips screenToWorld → worldToScreen', () => {
    const cam = makeCamera();
    for (const s of [{ x: 0, y: 0 }, { x: 852, y: 393 }, { x: 100.5, y: 300.25 }]) {
      const back = cam.worldToScreen(cam.screenToWorld(s));
      expect(back.x).toBeCloseTo(s.x, 9);
      expect(back.y).toBeCloseTo(s.y, 9);
    }
  });

  it('stays consistent while shaking', () => {
    const cam = makeCamera();
    cam.addTrauma(1, 0.5);
    cam.updateShake(0.05, 1);
    expect(Math.abs(cam.shakeX) + Math.abs(cam.shakeY)).toBeGreaterThan(0);
    const p = { x: 9.75, y: 11.5 };
    const back = cam.screenToWorld(cam.worldToScreen(p));
    expect(back.x).toBeCloseTo(p.x, 9);
    expect(back.y).toBeCloseTo(p.y, 9);
  });

  it('lifts points by z exactly 32 points per unit at zoom 1', () => {
    const cam = makeCamera();
    const a = cam.worldToScreen({ x: 3, y: 4 }, 0);
    const b = cam.worldToScreen({ x: 3, y: 4 }, 1.5);
    expect(a.y - b.y).toBeCloseTo(1.5 * 32 * cam.zoom, 9);
    expect(a.x).toBeCloseTo(b.x, 9);
  });

  it('converts screen directions into world directions that project back onto them', () => {
    const cam = makeCamera();
    for (const d of [{ x: 1, y: 0 }, { x: 0, y: -1 }, { x: -0.6, y: 0.8 }, { x: 0.3, y: 0.95 }]) {
      const w = cam.screenDirToWorld(d);
      expect(Math.hypot(w.x, w.y)).toBeCloseTo(1, 9);
      const o = cam.worldToScreen({ x: 0, y: 0 });
      const t = cam.worldToScreen(w);
      const sx = t.x - o.x, sy = t.y - o.y;
      const sl = Math.hypot(sx, sy), dl = Math.hypot(d.x, d.y);
      expect(sx / sl).toBeCloseTo(d.x / dl, 9);
      expect(sy / sl).toBeCloseTo(d.y / dl, 9);
    }
    expect(cam.screenDirToWorld({ x: 1, y: 0 }).x).toBeCloseTo(Math.SQRT1_2, 9);
    expect(cam.screenDirToWorld({ x: 1, y: 0 }).y).toBeCloseTo(-Math.SQRT1_2, 9);
    expect(cam.screenDirToWorld({ x: 0, y: 0 })).toEqual({ x: 0, y: 0 });
  });

  it('reports units per point along the projected world x axis', () => {
    const cam = makeCamera();
    const a = cam.worldToScreen({ x: 5, y: 5 });
    const b = cam.worldToScreen({ x: 6, y: 5 });
    const points = Math.hypot(b.x - a.x, b.y - a.y);
    expect(points * cam.unitsPerPoint()).toBeCloseTo(1, 9);
  });

  it('follows with a critically damped spring and never overshoots a static target', () => {
    const cam = makeCamera();
    cam.snapTo(0, 0);
    let prev = 0;
    for (let i = 0; i < 240; i++) {
      cam.follow(4, 0, 0, 0, 1 / 120);
      expect(cam.x).toBeGreaterThanOrEqual(prev - 1e-9);
      expect(cam.x).toBeLessThanOrEqual(4 + 1e-6);
      prev = cam.x;
    }
    expect(cam.x).toBeCloseTo(4, 2);
  });

  it('leads toward movement, bounded', () => {
    const cam = makeCamera();
    cam.snapTo(0, 0);
    for (let i = 0; i < 600; i++) cam.follow(0, 0, 50, 0, 1 / 60);
    expect(cam.x).toBeGreaterThan(1);
    expect(cam.x).toBeLessThanOrEqual(1.3 + 1e-3);
  });

  it('snaps on teleports', () => {
    const cam = makeCamera();
    cam.snapTo(0, 0);
    cam.follow(40, 40, 0, 0, 1 / 60);
    expect(cam.x).toBe(40);
    expect(cam.y).toBe(40);
  });

  it('decays shake to rest and respects the user scale', () => {
    const cam = makeCamera();
    cam.addTrauma(0.5, 0.4);
    cam.updateShake(1 / 60, 0);
    expect(cam.shakeX).toBe(0);
    for (let i = 0; i < 120; i++) cam.updateShake(1 / 60, 1);
    expect(cam.trauma).toBe(0);
    expect(cam.shakeX).toBe(0);
  });

  it('smoothDamp converges', () => {
    const st = { v: 0 };
    let x = 0;
    for (let i = 0; i < 200; i++) x = smoothDamp(x, 10, st, 0.2, 1 / 60);
    expect(x).toBeCloseTo(10, 3);
  });

  it('bounds the visible ground', () => {
    const cam = makeCamera();
    const b = { x0: 0, y0: 0, x1: 0, y1: 0 };
    cam.visibleWorldBounds(0, b);
    for (const s of [{ x: 0, y: 0 }, { x: 852, y: 0 }, { x: 0, y: 393 }, { x: 852, y: 393 }, { x: 426, y: 196 }]) {
      const w = cam.screenToWorld(s);
      expect(w.x).toBeGreaterThanOrEqual(b.x0 - 1e-9);
      expect(w.x).toBeLessThanOrEqual(b.x1 + 1e-9);
      expect(w.y).toBeGreaterThanOrEqual(b.y0 - 1e-9);
      expect(w.y).toBeLessThanOrEqual(b.y1 + 1e-9);
    }
  });
});
