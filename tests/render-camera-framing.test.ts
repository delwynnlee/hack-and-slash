/**
 * Camera framing near map edges (creative decision D1, polish round 2): the bounds clamp wins near
 * walls and corners, the Revenant's body never stands under a touch control or the top HUD band
 * (zones from the real touch layout), MAP_OVERHANG ≤ 1 u, and the camera moves continuously while
 * the player walks into corners or slides along walls.
 */
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { computeLayout } from '../src/input/math/layout';
import {
  Camera, DEFAULT_SAFE_RECT, defaultFramingZones, framingZonesFromLayout, HUD_BAND_BOTTOM, RELAXED_RECT,
  type FramingZones,
} from '../src/render/camera';
import { MAP_OVERHANG } from '../src/render/constants';

const W = 852, H = 393;
const MAP = { x0: 0, y0: 0, x1: 26, y1: 26 };

function phone(zones: FramingZones | null = defaultFramingZones(W, H), margin = MAP_OVERHANG): Camera {
  const cam = new Camera();
  cam.setViewport(W, H);
  cam.anchorY = 0.47;
  cam.setControlZones(zones);
  cam.setBounds({ ...MAP, margin });
  return cam;
}

/** Distance from a circle centre to the Revenant's body box when its feet stand at (fx, fy). */
function bodyClearance(cam: Camera, fx: number, fy: number, c: { x: number; y: number; r: number }): number {
  const b = cam.bodyBox();
  const nx = Math.min(fx + b.halfWidth, Math.max(fx - b.halfWidth, c.x));
  const ny = Math.min(fy + b.down, Math.max(fy - b.up, c.y));
  return Math.hypot(c.x - nx, c.y - ny) - c.r;
}

/** Assert the body standing at world (px, py) clears every control, the HUD band and the relaxed rect. */
function expectClear(cam: Camera, px: number, py: number, zones: FramingZones, msg: string): void {
  const s = cam.worldToScreen({ x: px, y: py });
  const b = cam.bodyBox();
  expect(s.y - b.up, `${msg}: body top under the HUD band`).toBeGreaterThanOrEqual(zones.hudBottom - 1e-6);
  expect(s.x, msg).toBeGreaterThanOrEqual(W * RELAXED_RECT.x0 - 1e-6);
  expect(s.x, msg).toBeLessThanOrEqual(W * RELAXED_RECT.x1 + 1e-6);
  expect(s.y, msg).toBeGreaterThanOrEqual(H * RELAXED_RECT.y0 - 1e-6);
  expect(s.y, msg).toBeLessThanOrEqual(H * RELAXED_RECT.y1 + 1e-6);
  for (const c of zones.circles) expect(bodyClearance(cam, s.x, s.y, c), `${msg}: body over a control at (${c.x.toFixed(0)}, ${c.y.toFixed(0)})`).toBeGreaterThanOrEqual(-1e-3);
}

/** Share of a 48 × 24 grid of screen points whose ground point lies outside the map. */
function offMap(cam: Camera): number {
  let out = 0, n = 0;
  for (let gy = 0; gy < 24; gy++) for (let gx = 0; gx < 48; gx++) {
    const w = cam.screenToWorld({ x: (gx + 0.5) * W / 48, y: (gy + 0.5) * H / 24 });
    n++;
    if (w.x < MAP.x0 || w.y < MAP.y0 || w.x > MAP.x1 || w.y > MAP.y1) out++;
  }
  return out / n;
}

/** The pre-round-2 rule (HEAD c88a90c) for comparison: 2.6 u corner overhang clamp, then the comfort rectangle wins. */
function legacyOffMap(px: number, py: number): number {
  const cam = new Camera();
  cam.setViewport(W, H);
  cam.anchorY = 0.47;
  const z = cam.zoom, s = DEFAULT_SAFE_RECT, m = 2.6;
  const L = W * 0.5 / z / 32, T = H * 0.47 / z / 16, B = H * 0.53 / z / 16;
  const ex0 = (-L - T) * 0.5, ex1 = (L + B) * 0.5, ey0 = (-T - L) * 0.5, ey1 = (B + L) * 0.5;
  const clamp = (v: number, lo: number, hi: number): number => (lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v)));
  let cx = clamp(px, MAP.x0 - m - ex0, MAP.x1 + m - ex1), cy = clamp(py, MAP.y0 - m - ey0, MAP.y1 + m - ey1);
  const dx = ((px - py) - (cx - cy)) * 32, dy = ((px + py) - (cx + cy)) * 16;
  const ndx = Math.min((s.x1 * W - W / 2) / z, Math.max((s.x0 * W - W / 2) / z, dx));
  const ndy = Math.min((s.y1 * H - 0.47 * H) / z, Math.max((s.y0 * H - 0.47 * H) / z, dy));
  const sx = (dx - ndx) / 32, sy = (dy - ndy) / 16;
  cx += (sx + sy) * 0.5; cy += (sy - sx) * 0.5;
  cam.x = cx; cam.y = cy;
  return offMap(cam);
}

const WALK_SPOTS: readonly (readonly [number, number, string])[] = [
  [1.45, 1.45, 'corner N'], [12.5, 0.55, 'north gate'], [24.55, 1.45, 'corner E'], [25.45, 12.5, 'east gate'],
  [24.55, 24.55, 'corner S'], [13, 24.55, 'south wall'], [1.45, 24.55, 'corner W'], [0.55, 12.5, 'west gate'],
];

describe('framing zones from the touch layout', () => {
  it('covers every button and the resting joystick with its knob at full travel', () => {
    const l = computeLayout({ width: W, height: H, safe: { top: 0, right: 62, bottom: 21, left: 62 }, controlScale: 1, leftHanded: false });
    const z = framingZonesFromLayout(l);
    expect(z.circles).toHaveLength(8);
    expect(z.hudBottom).toBe(HUD_BAND_BOTTOM);
    const joy = z.circles[7];
    expect(joy.x).toBeCloseTo(l.joystick.ghostX, 9);
    expect(joy.r).toBeGreaterThan(l.joystick.radius + l.joystick.knobRadius);
    for (const c of [l.attack, ...l.abilities, l.dodge, l.potion, l.pause]) {
      expect(z.circles.some((k) => k.x === c.x && k.y === c.y && k.r > c.r)).toBe(true);
    }
  });

  it('mirrors the comfort rectangle for the left-handed layout', () => {
    const cam = phone(defaultFramingZones(W, H, 1, true));
    expect(cam.safe.x0).toBeCloseTo(1 - DEFAULT_SAFE_RECT.x1, 9);
    expect(cam.safe.x1).toBeCloseTo(1 - DEFAULT_SAFE_RECT.x0, 9);
    expect(phone().safe).toEqual(DEFAULT_SAFE_RECT);
  });

  it('ignores zones computed for another viewport (stale layout after a resize)', () => {
    const cam = phone(defaultFramingZones(600, 300));
    expect(cam.feetAllowed(W * 0.75, H * 0.66)).toBe(true);
    const real = phone();
    // The same spot puts the body over ability 1 / the dodge button with the real zones.
    expect(real.feetAllowed(W * 0.75, H * 0.66)).toBe(false);
  });
});

describe('camera near map edges (D1)', () => {
  it('MAP_OVERHANG is at most 1 u', () => {
    expect(MAP_OVERHANG).toBeGreaterThan(0);
    expect(MAP_OVERHANG).toBeLessThanOrEqual(1);
  });

  it('frames open ground exactly as before: feet at the anchor, inside the comfort rectangle', () => {
    const cam = phone();
    cam.setBounds({ x0: 0, y0: 0, x1: 60, y1: 60, margin: MAP_OVERHANG });
    cam.snapFraming(30, 30);
    const s = cam.worldToScreen({ x: 30, y: 30 });
    expect(s.x).toBeCloseTo(W * 0.5, 6);
    expect(s.y).toBeCloseTo(H * 0.47, 6);
  });

  it('the clamp wins along walls: screen-edge midpoints see at most the overhang beyond the map unless the hard rule binds', () => {
    for (const [x, y, label] of [[13, 1.5, 'north wall'], [24.5, 13, 'east wall'], [13, 24.5, 'south wall'], [1.5, 13, 'west wall'], [8, 3, 'north-west yard']] as const) {
      const cam = phone();
      cam.snapFraming(x, y);
      const r = cam.boundsRange();
      expect(r, label).not.toBeNull();
      if (!r) continue;
      const s = cam.worldToScreen({ x, y });
      const insideX = cam.x >= r.x0 - 1e-6 && cam.x <= r.x1 + 1e-6;
      const insideY = cam.y >= r.y0 - 1e-6 && cam.y <= r.y1 + 1e-6;
      const atHard = !cam.feetAllowed(s.x + 2, s.y) || !cam.feetAllowed(s.x - 2, s.y) || !cam.feetAllowed(s.x, s.y + 2) || !cam.feetAllowed(s.x, s.y - 2);
      expect(insideX && insideY || atHard, `${label}: camera outside the bounds range without the hard rule binding`).toBe(true);
    }
  });

  it('shows less off-map ground than the old comfort-first rule along walls, corners and gates', () => {
    let now = 0, before = 0;
    for (const [x, y, label] of WALK_SPOTS) {
      const cam = phone();
      cam.snapFraming(x, y);
      const a = offMap(cam), b = legacyOffMap(x, y);
      now += a; before += b;
      // The old rule could stand the Revenant over the dodge button at the east gate; keeping it clear
      // costs a few points there, never more.
      expect(a, label).toBeLessThanOrEqual(b + 0.04);
    }
    expect(now / WALK_SPOTS.length).toBeLessThan(before / WALK_SPOTS.length - 0.03);
    // The open middle stays near the inevitable minimum (the view diamond is wider than the courtyard);
    // the north gate (a wall midpoint) improves a lot.
    const mid = phone(); mid.snapFraming(13, 13);
    expect(offMap(mid)).toBeLessThan(0.07);
    const gate = phone(); gate.snapFraming(12.5, 0.55);
    expect(offMap(gate)).toBeLessThan(legacyOffMap(12.5, 0.55) - 0.1);
  });

  it('pulls toward the courtyard centre in open play: no more off-map ground than the old rule on average', () => {
    let now = 0, before = 0, n = 0;
    for (let x = 3; x <= 23; x += 2) {
      for (let y = 3; y <= 23; y += 2) {
        const cam = phone();
        cam.snapFraming(x, y);
        now += offMap(cam); before += legacyOffMap(x, y); n++;
      }
    }
    expect(now / n).toBeLessThanOrEqual(before / n + 0.005);
    // ...while the feet stay inside the comfort rectangle away from the walls.
    const cam = phone();
    cam.snapFraming(9, 15);
    const s = cam.worldToScreen({ x: 9, y: 15 });
    expect(s.x).toBeGreaterThanOrEqual(W * DEFAULT_SAFE_RECT.x0 - 1e-6);
    expect(s.x).toBeLessThanOrEqual(W * DEFAULT_SAFE_RECT.x1 + 1e-6);
    expect(s.y).toBeGreaterThanOrEqual(H * DEFAULT_SAFE_RECT.y0 - 1e-6);
    expect(s.y).toBeLessThanOrEqual(H * DEFAULT_SAFE_RECT.y1 + 1e-6);
  });

  it('never puts the body under a control or the HUD band: random walks with leans and leads, both hands', () => {
    for (const left of [false, true]) {
      for (const insets of [{ top: 0, right: 0, bottom: 0, left: 0 }, { top: 0, right: 62, bottom: 21, left: 62 }]) {
        const zones = framingZonesFromLayout(computeLayout({ width: W, height: H, safe: insets, controlScale: 1, leftHanded: left }));
        const cam = phone(zones);
        const rng = new Rng(`walk:${left}:${insets.left}`);
        let px = 13, py = 19.5, vx = 0, vy = 0;
        cam.snapFraming(px, py);
        for (let i = 0; i < 2400; i++) {
          if (i % 40 === 0) { const a = rng.next() * Math.PI * 2, sp = rng.chance(0.2) ? 11 : 5; vx = Math.cos(a) * sp; vy = Math.sin(a) * sp; }
          const dt = 1 / 60;
          const nx = Math.min(24.6, Math.max(1.4, px + vx * dt)), ny = Math.min(24.6, Math.max(1.4, py + vy * dt));
          const mvx = (nx - px) / dt, mvy = (ny - py) / dt;
          px = nx; py = ny;
          const focus = i % 300 < 200 ? { x: px + Math.cos(i * 0.01) * 8.5, y: py + Math.sin(i * 0.013) * 8.5 } : null;
          if (focus) cam.follow(px, py, mvx, mvy, dt, focus.x, focus.y); else cam.follow(px, py, mvx, mvy, dt);
          expectClear(cam, px, py, zones, `step ${i} left=${left} inset=${insets.left} at (${px.toFixed(2)}, ${py.toFixed(2)})`);
        }
      }
    }
  });

  it('settles every corner, gate and wall with the body clear of the controls', () => {
    const zones = defaultFramingZones(W, H);
    for (const [x, y, label] of WALK_SPOTS) {
      const cam = phone(zones);
      cam.snapFraming(13, 13);
      for (let i = 0; i < 240; i++) cam.follow(x, y, 0, 0, 1 / 60);
      expectClear(cam, x, y, zones, label);
      // Settled: the follow goal is a fixed point (no creep).
      const before = { x: cam.x, y: cam.y };
      for (let i = 0; i < 60; i++) cam.follow(x, y, 0, 0, 1 / 60);
      expect(Math.hypot(cam.x - before.x, cam.y - before.y), label).toBeLessThan(1e-4);
    }
  });

  it('moves continuously while walking into each corner and sliding along walls (no snaps, no jitter)', () => {
    const paths: [number, number, number, number][] = [
      [13, 13, 1.45, 1.45], [13, 13, 24.55, 1.45], [13, 13, 24.55, 24.55], [13, 13, 1.45, 24.55],
      [1.45, 3, 1.45, 23], [3, 1.45, 23, 1.45], [24.55, 3, 24.55, 23], [3, 24.55, 23, 24.55],
      [6, 13, 0.55, 12.5], [20, 13, 25.45, 12.5],
    ];
    for (const [ax, ay, bx, by] of paths) {
      const cam = phone();
      cam.snapFraming(ax, ay);
      for (let i = 0; i < 60; i++) cam.follow(ax, ay, 0, 0, 1 / 120);
      const len = Math.hypot(bx - ax, by - ay), speed = 5, steps = Math.ceil(len / speed * 120);
      const ux = (bx - ax) / len * speed, uy = (by - ay) / len * speed;
      let prevCam = { x: cam.x, y: cam.y }, prevStep: { x: number; y: number } | null = null, reversals = 0, maxStep = 0;
      for (let i = 1; i <= steps + 120; i++) {
        const t = Math.min(1, i / steps);
        const moving = i <= steps;
        cam.follow(ax + (bx - ax) * t, ay + (by - ay) * t, moving ? ux : 0, moving ? uy : 0, 1 / 120);
        const step = { x: cam.x - prevCam.x, y: cam.y - prevCam.y };
        maxStep = Math.max(maxStep, Math.hypot(step.x, step.y));
        // A reversal = the camera's motion flips direction between two frames by more than ~120° while both
        // steps are at least ~20 % of the player's own step (jitter; numerical settling is ignored).
        const l1 = prevStep ? Math.hypot(prevStep.x, prevStep.y) : 0, l2 = Math.hypot(step.x, step.y);
        if (prevStep && l1 > 0.008 && l2 > 0.008 && (prevStep.x * step.x + prevStep.y * step.y) / (l1 * l2) < -0.5) reversals++;
        prevStep = step;
        prevCam = { x: cam.x, y: cam.y };
      }
      const label = `(${ax}, ${ay}) → (${bx}, ${by})`;
      // Never faster than ~2× the walking speed per frame (a spring with a lead), never a snap.
      expect(maxStep, label).toBeLessThan((speed * 2) / 120);
      expect(reversals, label).toBeLessThanOrEqual(1);
    }
  });

  it('keeps a target 8.5 u away on screen near walls and corners too (target lean vs the clamp)', () => {
    let checked = 0;
    for (let px = 1.5; px <= 24.5; px += 2.3) {
      for (let py = 1.5; py <= 24.5; py += 2.3) {
        if (px > 5 && px < 21 && py > 5 && py < 21) continue;
        for (let k = 0; k < 12; k++) {
          const a = (k / 12) * Math.PI * 2, fx = px + Math.cos(a) * 8.5, fy = py + Math.sin(a) * 8.5;
          if (fx < 1 || fy < 1 || fx > 25 || fy > 25) continue;
          const cam = phone();
          cam.snapFraming(px, py);
          for (let i = 0; i < 180; i++) cam.follow(px, py, 0, 0, 1 / 60, fx, fy);
          const s = cam.worldToScreen({ x: fx, y: fy });
          const msg = `player (${px}, ${py}) target (${fx.toFixed(1)}, ${fy.toFixed(1)})`;
          expect(s.x, msg).toBeGreaterThan(0);
          expect(s.x, msg).toBeLessThan(W);
          expect(s.y, msg).toBeGreaterThan(0);
          expect(s.y, msg).toBeLessThan(H);
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(250);
  });

  it('blends where the clamp engages: the feet drift smoothly toward the wall side, never jump', () => {
    const cam = phone();
    cam.snapFraming(13, 13);
    let prev = cam.worldToScreen({ x: 13, y: 13 });
    let maxJump = 0;
    for (let i = 0; i < 300; i++) {
      const y = 13 - (11.5 * i) / 300;
      cam.follow(13, y, 0, -5, 1 / 120);
      const s = cam.worldToScreen({ x: 13, y });
      maxJump = Math.max(maxJump, Math.hypot(s.x - prev.x, s.y - prev.y));
      prev = s;
    }
    // 5 u/s at 120 Hz moves the feet ~1.6 pt per frame on screen relative to a still camera.
    expect(maxJump).toBeLessThan(3);
  });
});

describe('M2 bag keepout (SPEC §2.4, §7.3)', () => {
  const layout = (left: boolean, scale = 1) => computeLayout({ width: W, height: H, safe: { top: 0, right: 62, bottom: 21, left: 62 }, controlScale: scale, leftHanded: left });

  it('the lab framing is unchanged: without the bag shown the zones are exactly the M1 zones', () => {
    for (const left of [false, true]) {
      const l = layout(left);
      const z = framingZonesFromLayout(l);
      expect(z.circles).toHaveLength(8);
      expect(framingZonesFromLayout(l, HUD_BAND_BOTTOM, false)).toEqual(z);
      expect(defaultFramingZones(W, H, 1, left)).toEqual(defaultFramingZones(W, H, 1, left, false));
      expect(z.circles.some((c) => c.x === l.bag.x && c.y === l.bag.y)).toBe(false);
    }
  });

  it('adds the bag circle (+ pad) to the pause hull only while the bag is shown, mirrored when left-handed', () => {
    for (const left of [false, true]) {
      const l = layout(left);
      const z = framingZonesFromLayout(l, HUD_BAND_BOTTOM, true);
      expect(z.circles).toHaveLength(9);
      const bag = z.circles[8];
      expect(bag.x).toBe(l.bag.x);
      expect(bag.y).toBe(l.bag.y);
      expect(bag.r).toBeGreaterThan(l.bag.r);
      expect(bag.group).toBe('pause');
      expect(left ? bag.x < W / 2 : bag.x > W / 2).toBe(true);
    }
  });

  it('the camera keeps the Revenant clear of the bag: random walks with leans, both hands, scales 0.8–1.3', () => {
    for (const left of [false, true]) {
      for (const scale of [0.8, 1, 1.3]) {
        const zones = framingZonesFromLayout(layout(left, scale), HUD_BAND_BOTTOM, true);
        const bag = zones.circles[8];
        const cam = phone(zones);
        const rng = new Rng(`bag:${left}:${scale}`);
        let px = 13, py = 19.5, vx = 0, vy = 0;
        cam.snapFraming(px, py);
        for (let i = 0; i < 1500; i++) {
          if (i % 40 === 0) { const a = rng.next() * Math.PI * 2; vx = Math.cos(a) * 5; vy = Math.sin(a) * 5; }
          const dt = 1 / 60;
          const nx = Math.min(24.6, Math.max(1.4, px + vx * dt)), ny = Math.min(24.6, Math.max(1.4, py + vy * dt));
          const mvx = (nx - px) / dt, mvy = (ny - py) / dt;
          px = nx; py = ny;
          cam.follow(px, py, mvx, mvy, dt, px + Math.cos(i * 0.02) * 8, py - 6);
          const s = cam.worldToScreen({ x: px, y: py });
          expect(bodyClearance(cam, s.x, s.y, bag), `step ${i} left=${left} scale=${scale}`).toBeGreaterThanOrEqual(-1e-3);
        }
      }
    }
  });

  it('settles the north and east corners (under the top-right controls) clear of the bag', () => {
    const zones = defaultFramingZones(W, H, 1, false, true);
    for (const [x, y, label] of WALK_SPOTS) {
      const cam = phone(zones);
      cam.snapFraming(13, 13);
      for (let i = 0; i < 240; i++) cam.follow(x, y, 0, 0, 1 / 60);
      expectClear(cam, x, y, zones, `${label} (bag shown)`);
    }
  });
});
