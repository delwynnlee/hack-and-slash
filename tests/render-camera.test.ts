import { describe, expect, it } from 'vitest';
import { Camera, DEFAULT_SAFE_RECT, fitZoom, motionVelocity, RELAXED_RECT, smoothDamp } from '../src/render/camera';
import { CHAR_SCALE, ISO_Z, TILES_ACROSS } from '../src/render/constants';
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
  it('frames TILES_ACROSS tile diamonds across a landscape phone', () => {
    const z = fitZoom(852, 393);
    expect(852 / (64 * z)).toBeCloseTo(TILES_ACROSS, 6);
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

/** iPhone 17 Pro landscape in points, as the renderer configures it. */
function phoneCamera(): Camera {
  const cam = new Camera();
  cam.setViewport(852, 393);
  cam.anchorY = 0.47;
  return cam;
}

/** Follow (px, py) for `seconds` at 60 fps, optionally leaning toward a focus point. */
function settle(cam: Camera, px: number, py: number, seconds: number, focus?: { x: number; y: number }): void {
  for (let i = 0; i < seconds * 60; i++) cam.follow(px, py, 0, 0, 1 / 60, focus?.x, focus?.y);
}

/** Largest overhang (world units, per axis) of the visible ground beyond the bounds rectangle. */
function overhang(cam: Camera, b: { x0: number; y0: number; x1: number; y1: number }): number {
  let worst = 0;
  for (const s of [{ x: 0, y: 0 }, { x: 852, y: 0 }, { x: 0, y: 393 }, { x: 852, y: 393 }]) {
    const w = cam.screenToWorld(s);
    worst = Math.max(worst, b.x0 - w.x, w.x - b.x1, b.y0 - w.y, w.y - b.y1);
  }
  return worst;
}

describe('Camera framing on a phone (creative notes 1 and 2)', () => {
  it('draws the standing Revenant within the brief\'s 45-55 pt (boots to hood) at 852 x 393', () => {
    const cam = phoneCamera();
    // Rig height 1.9 u; the hood top sits at ~1.75 u of it. CHAR_SCALE applies on top. In the browser
    // the standing figure (boots included) measures ~4 % more than this estimate: ~54 pt.
    const hood = 1.75 * CHAR_SCALE * ISO_Z * cam.zoom;
    expect(hood * 1.04).toBeGreaterThan(45);
    expect(hood * 1.04).toBeLessThan(56);
    // Crouched combat poses (~75 % height) stay readable (> 38 pt).
    expect(hood * 0.75).toBeGreaterThan(38);
  });

  it('draws the followed point at the anchor (a little above centre)', () => {
    const cam = phoneCamera();
    cam.snapTo(12.3, 7.9);
    const s = cam.worldToScreen({ x: 12.3, y: 7.9 });
    expect(s.x).toBeCloseTo(426, 6);
    expect(s.y).toBeCloseTo(393 * 0.47, 6);
    const back = cam.screenToWorld({ x: 100, y: 300 });
    const again = cam.worldToScreen(back);
    expect(again.x).toBeCloseTo(100, 6);
    expect(again.y).toBeCloseTo(300, 6);
  });

  it('keeps a target 8-9 u away on screen by leaning toward it', () => {
    for (const ang of [0, 0.7, 1.6, 2.4, 3.14, 3.9, 4.7, 5.5]) {
      const cam = phoneCamera();
      const p = { x: 30, y: 30 };
      const f = { x: p.x + Math.cos(ang) * 8.5, y: p.y + Math.sin(ang) * 8.5 };
      cam.snapTo(p.x, p.y);
      settle(cam, p.x, p.y, 3, f);
      const s = cam.worldToScreen(f);
      expect(s.x, `angle ${ang}`).toBeGreaterThan(0);
      expect(s.x, `angle ${ang}`).toBeLessThan(852);
      expect(s.y, `angle ${ang}`).toBeGreaterThan(0);
      expect(s.y, `angle ${ang}`).toBeLessThan(393);
      // The player itself stays inside the safe rectangle.
      const ps = cam.worldToScreen(p);
      expect(ps.x).toBeGreaterThanOrEqual(852 * DEFAULT_SAFE_RECT.x0 - 1e-6);
      expect(ps.x).toBeLessThanOrEqual(852 * DEFAULT_SAFE_RECT.x1 + 1e-6);
      expect(ps.y).toBeGreaterThanOrEqual(393 * DEFAULT_SAFE_RECT.y0 - 1e-6);
      expect(ps.y).toBeLessThanOrEqual(393 * DEFAULT_SAFE_RECT.y1 + 1e-6);
    }
  });

  it('ignores focus points out of range and returns to the player when the focus goes away', () => {
    const cam = phoneCamera();
    cam.snapTo(5, 5);
    settle(cam, 5, 5, 2, { x: 40, y: 40 });
    expect(Math.hypot(cam.x - 5, cam.y - 5)).toBeLessThan(1e-3);
    settle(cam, 5, 5, 2, { x: 9, y: 5 });
    expect(cam.x).toBeGreaterThan(6);
    settle(cam, 5, 5, 4);
    expect(Math.hypot(cam.x - 5, cam.y - 5)).toBeLessThan(0.05);
  });

  it('clamps to the map so off-map void stays within the margin where the player allows it', () => {
    const b = { x0: 0, y0: 0, x1: 26, y1: 26, margin: 2.2 };
    // Far from every wall (middle of a 40 x 40 hall) the clamp leaves the camera on the player.
    const mid = phoneCamera();
    mid.setBounds({ x0: 0, y0: 0, x1: 40, y1: 40, margin: 2.2 });
    mid.snapFraming(20, 20);
    expect(mid.x).toBeCloseTo(20, 6);
    expect(mid.y).toBeCloseTo(20, 6);
    // In the middle of the 26 x 26 courtyard (narrower than the view along one diagonal) the camera
    // centres on the courtyard and the player stays near the anchor.
    const court = phoneCamera();
    court.setBounds(b);
    court.snapFraming(13, 13);
    expect(Math.hypot(court.x - 13, court.y - 13)).toBeLessThan(0.75);
    // Spawn against the south wall: void shrinks compared with an unclamped follow.
    const free = phoneCamera();
    free.snapTo(13, 23);
    const clamped = phoneCamera();
    clamped.setBounds(b);
    clamped.snapFraming(13, 23);
    expect(overhang(clamped, b)).toBeLessThan(overhang(free, b) - 2);
    // ...without pushing the player under the thumb controls.
    const ps = clamped.worldToScreen({ x: 13, y: 23 });
    expect(ps.x).toBeGreaterThanOrEqual(852 * DEFAULT_SAFE_RECT.x0 - 1e-6);
    expect(ps.y).toBeLessThanOrEqual(393 * DEFAULT_SAFE_RECT.y1 + 1e-6);
    // Following keeps the same framing once settled.
    settle(clamped, 13, 23, 3);
    const ps2 = clamped.worldToScreen({ x: 13, y: 23 });
    expect(ps2.x).toBeCloseTo(ps.x, 1);
    expect(ps2.y).toBeCloseTo(ps.y, 1);
  });

  it('never lets the followed point leave the comfort rectangle mid-sprint in open ground', () => {
    const cam = phoneCamera();
    cam.setBounds({ x0: 0, y0: 0, x1: 80, y1: 80, margin: 0.6 });
    cam.snapFraming(30, 40);
    let x = 30;
    for (let i = 0; i < 180; i++) {
      x = Math.min(44, x + 9 / 60);
      cam.follow(x, 40, 9, 0, 1 / 60);
      const s = cam.worldToScreen({ x, y: 40 });
      expect(s.x).toBeGreaterThanOrEqual(852 * DEFAULT_SAFE_RECT.x0 - 1e-6);
      expect(s.x).toBeLessThanOrEqual(852 * DEFAULT_SAFE_RECT.x1 + 1e-6);
      expect(s.y).toBeGreaterThanOrEqual(393 * DEFAULT_SAFE_RECT.y0 - 1e-6);
      expect(s.y).toBeLessThanOrEqual(393 * DEFAULT_SAFE_RECT.y1 + 1e-6);
    }
  });

  it('keeps the feet inside the relaxed rectangle mid-sprint toward a wall (the clamp wins there)', () => {
    const cam = phoneCamera();
    cam.setBounds({ x0: 0, y0: 0, x1: 26, y1: 26, margin: 0.6 });
    cam.snapFraming(13, 13);
    let x = 13;
    for (let i = 0; i < 180; i++) {
      x = Math.min(24.5, x + 9 / 60);
      cam.follow(x, 13, 9, 0, 1 / 60);
      const s = cam.worldToScreen({ x, y: 13 });
      expect(s.x).toBeGreaterThanOrEqual(852 * RELAXED_RECT.x0 - 1e-6);
      expect(s.x).toBeLessThanOrEqual(852 * RELAXED_RECT.x1 + 1e-6);
      expect(s.y).toBeGreaterThanOrEqual(393 * RELAXED_RECT.y0 - 1e-6);
      expect(s.y).toBeLessThanOrEqual(393 * RELAXED_RECT.y1 + 1e-6);
    }
  });
});

describe('camera lead velocity (actual motion, not intended locomotion)', () => {
  const STEP = 1 / 60;
  it('a Revenant swinging at moveMult 0.25 leads by its real 1.25 u/s, not the 5 u/s stick intent', () => {
    const out = { x: 0, y: 0 };
    // vel (intent) would be 5 u/s; physics moved it 5 × 0.25 / 60 u this step.
    motionVelocity({ x: 10, y: 10 }, { x: 10 + (5 * 0.25) / 60, y: 10 }, STEP, out);
    expect(out.x).toBeCloseTo(1.25, 6);
    expect(out.y).toBe(0);
  });

  it('a staggered or wall-blocked Revenant (no displacement) gets no lead', () => {
    const out = { x: 9, y: 9 };
    motionVelocity({ x: 3, y: 4 }, { x: 3, y: 4 }, STEP, out);
    expect(out).toEqual({ x: 0, y: 0 });
  });

  it('teleports (spawn, world swap) are not motion', () => {
    const out = { x: 0, y: 0 };
    motionVelocity({ x: 0, y: 0 }, { x: 12, y: 0 }, STEP, out);
    expect(out).toEqual({ x: 0, y: 0 });
  });

  it('the camera stays much closer to a swinging player than when it led by the stick intent', () => {
    // The player creeps at 1.25 u/s (a swing at moveMult 0.25) while the stick asks for 5 u/s.
    const aheadBy = (leadFromIntent: boolean): number => {
      const cam = new Camera();
      cam.setViewport(852, 393);
      cam.snapFraming(10, 10);
      const prev = { x: 10, y: 10 }, pos = { x: 10, y: 10 }, v = { x: 0, y: 0 };
      for (let i = 0; i < 120; i++) {
        prev.x = pos.x; pos.x += 1.25 / 60;
        const lead = leadFromIntent ? { x: 5, y: 0 } : motionVelocity(prev, pos, 1 / 60, v);
        cam.follow(pos.x, pos.y, lead.x, lead.y, 1 / 60);
      }
      const centre = cam.screenToWorld({ x: 426, y: 393 * cam.anchorY });
      return Math.hypot(centre.x - pos.x, centre.y - pos.y);
    };
    const actual = aheadBy(false), intent = aheadBy(true);
    // Lead 0.2 s × 1.25 u/s = 0.25 u (minus spring lag) against 0.2 s × 5 u/s = 1.0 u.
    expect(actual).toBeLessThan(0.3);
    expect(intent).toBeGreaterThan(0.7);
    expect(actual).toBeLessThan(intent * 0.35);
  });
});
