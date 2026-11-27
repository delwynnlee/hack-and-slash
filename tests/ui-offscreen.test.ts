import { describe, expect, it } from 'vitest';
import { computeLayout } from '../src/input/math/layout';
import {
  ARROW_BODY_CLEAR, ARROW_EDGE_PAD, ARROW_SPACING, ARROW_TOP_BAND, ARROW_TOP_HUD, arcOf, arrowsWanted, edgeFrame, exitPoint, isOffscreen,
  OFFSCREEN_MAX_REMAINING, placeArrows, pointAt,
  type EdgeFrame,
} from '../src/ui/hud/offscreen';

const W = 852, H = 393;
const SAFE = { top: 0, right: 59, bottom: 21, left: 59 };
const layoutFor = (leftHanded = false) => computeLayout({ width: W, height: H, safe: SAFE, controlScale: 1, leftHanded });

/** Distance from p to the nearest control hit circle (negative = inside). */
function controlGap(frameLayout: ReturnType<typeof layoutFor>, p: { x: number; y: number }): number {
  const l = frameLayout;
  let gap = Infinity;
  for (const c of [l.attack, ...l.abilities, l.dodge, l.potion, l.pause]) gap = Math.min(gap, Math.hypot(p.x - c.x, p.y - c.y) - c.hit);
  const j = l.joystick;
  gap = Math.min(gap, Math.hypot(p.x - j.ghostX, p.y - j.ghostY) - (j.radius + j.knobRadius));
  return gap;
}

describe('off-screen enemy arrows: when (polish round 2, D6)', () => {
  it('show only while fighting with at most three enemies left', () => {
    const d = (phase: string, left: number, alive = left) => ({ phase, enemiesRemainingInWave: left, enemiesAlive: alive });
    expect(OFFSCREEN_MAX_REMAINING).toBe(3);
    expect(arrowsWanted(d('fighting', 3))).toBe(true);
    expect(arrowsWanted(d('fighting', 1))).toBe(true);
    expect(arrowsWanted(d('fighting', 4))).toBe(false);
    expect(arrowsWanted(d('fighting', 0, 0))).toBe(false);
    expect(arrowsWanted(d('fighting', 0, 2))).toBe(true); // summoned adds when the director has no count
    expect(arrowsWanted(d('intermission', 2))).toBe(false);
    expect(arrowsWanted(d('victory', 1))).toBe(false);
  });

  it('counts a point as off-screen only outside the viewport', () => {
    expect(isOffscreen({ x: 400, y: 200 }, W, H)).toBe(false);
    expect(isOffscreen({ x: -30, y: 200 }, W, H)).toBe(true);
    expect(isOffscreen({ x: 400, y: H + 40 }, W, H)).toBe(true);
    expect(isOffscreen({ x: W + 1, y: 10 }, W, H)).toBe(true);
  });
});

describe('off-screen enemy arrows: where (polish round 2, D6)', () => {
  const layout = layoutFor();
  const frame = edgeFrame(W, H, SAFE, layout);
  const player = { x: 0.5 * W, y: 0.47 * H };

  it('the track hugs the screen edges: inside the safe area, just below the 60 pt top HUD band (critic round 2)', () => {
    expect(frame.track.x0).toBeGreaterThanOrEqual(SAFE.left);
    expect(frame.track.x1).toBeLessThanOrEqual(W - SAFE.right);
    expect(frame.track.y1).toBeLessThanOrEqual(H - SAFE.bottom);
    expect(frame.track.y0).toBeGreaterThanOrEqual(ARROW_TOP_HUD);
    // An edge marker, not a mid-field chevron (was 128 pt = 0.33 H).
    expect(frame.track.y0).toBeLessThanOrEqual(ARROW_TOP_HUD + ARROW_EDGE_PAD + 1);
    expect(frame.track.y0).toBeLessThan(H * 0.22);
    expect(H - SAFE.bottom - frame.track.y1).toBeLessThanOrEqual(ARROW_EDGE_PAD + 1);
  });

  it('while a banner shows, the track moves below the banner band', () => {
    const f = edgeFrame(W, H, SAFE, layout, true);
    expect(f.track.y0).toBeGreaterThanOrEqual(H * ARROW_TOP_BAND);
  });

  it('never sits on the Revenant (head under the top track near a north wall)', () => {
    // Feet framed at 0.30 H (the camera's relaxed rect): the mid-body point is close to the top track.
    const high = { x: 0.5 * W, y: frame.track.y0 + 10 };
    const [a] = placeArrows(frame, high, [{ id: 1, x: high.x, y: -400 }]);
    expect(Math.hypot(a.x - high.x, a.y - high.y)).toBeGreaterThanOrEqual(ARROW_BODY_CLEAR - 1e-6);
    expect(a.y).toBeCloseTo(frame.track.y0, 6);
  });

  it('reuses the arrow records it already returned (no per-frame allocation)', () => {
    const out = placeArrows(frame, player, [{ id: 1, x: -300, y: player.y }, { id: 2, x: W + 300, y: player.y }]);
    const first = out[0], second = out[1];
    placeArrows(frame, player, [{ id: 3, x: player.x, y: H + 400 }, { id: 4, x: -300, y: player.y }], out);
    expect(out[0]).toBe(first);
    expect(out[1]).toBe(second);
    expect(out.map((a) => a.id)).toEqual([3, 4]);
  });

  it('pointAt / arcOf round-trip along the border', () => {
    const b = frame.track;
    for (let s = 0; s < 2 * (b.x1 - b.x0 + b.y1 - b.y0); s += 37) {
      const p = pointAt(b, s);
      expect(Math.abs(arcOf(b, p) - s)).toBeLessThan(1e-6);
    }
  });

  it('an arrow sits where the line from the player leaves the track and points at the enemy', () => {
    // Left of the screen, level with the player (nothing in the way there).
    const enemy = { id: 7, x: -200, y: player.y };
    const hit = exitPoint(frame.track, player, enemy);
    expect(hit.x).toBeCloseTo(frame.track.x0, 6);
    const [a] = placeArrows(frame, player, [enemy]);
    expect(a.id).toBe(7);
    expect(a.x).toBeCloseTo(frame.track.x0, 6);
    expect(Math.abs(a.y - player.y)).toBeLessThan(4);
    expect(Math.cos(a.angle)).toBeLessThan(-0.99);
  });

  it('never lands under the joystick, the button cluster, the pause button or in the top band (both hands)', () => {
    for (const lh of [false, true]) {
      const l = layoutFor(lh);
      const f: EdgeFrame = edgeFrame(W, H, SAFE, l);
      // Enemies all around the screen, including straight behind the button cluster and the joystick.
      for (let k = 0; k < 72; k++) {
        const ang = (k / 72) * Math.PI * 2;
        const enemy = { id: k, x: player.x + Math.cos(ang) * 2000, y: player.y + Math.sin(ang) * 2000 };
        const [a] = placeArrows(f, player, [enemy]);
        expect(a).toBeDefined();
        expect(controlGap(l, a)).toBeGreaterThanOrEqual(10);
        expect(a.y).toBeGreaterThanOrEqual(ARROW_TOP_HUD);
        expect(a.x).toBeGreaterThan(0);
        expect(a.x).toBeLessThan(W);
        expect(a.y).toBeLessThan(H);
        // Still points roughly at the enemy.
        const toEnemy = Math.atan2(enemy.y - a.y, enemy.x - a.x);
        expect(Math.cos(a.angle - toEnemy)).toBeGreaterThan(0.999);
      }
    }
  });

  it('enemies behind the button cluster get an arrow slid clear of it (bottom-right)', () => {
    const enemy = { id: 1, x: W + 300, y: H + 300 };
    const [a] = placeArrows(frame, player, [enemy]);
    expect(controlGap(layout, a)).toBeGreaterThanOrEqual(10);
  });

  it('arrows keep their spacing when two enemies lie in the same direction', () => {
    const arrows = placeArrows(frame, player, [{ id: 1, x: -300, y: player.y }, { id: 2, x: -310, y: player.y + 4 }, { id: 3, x: -320, y: player.y - 4 }]);
    expect(arrows.length).toBe(3);
    for (let i = 0; i < arrows.length; i++) for (let j = 0; j < i; j++) {
      expect(Math.hypot(arrows[i].x - arrows[j].x, arrows[i].y - arrows[j].y)).toBeGreaterThanOrEqual(ARROW_SPACING - 1e-6);
    }
  });

  it('without a touch layout only the top band applies', () => {
    const f = edgeFrame(W, H, SAFE, null);
    expect(f.avoid.length).toBe(0);
    // Exactly where the line leaves the track (bottom edge here), no sliding.
    const enemy = { id: 1, x: W + 300, y: H + 300 };
    const hit = exitPoint(f.track, player, enemy);
    const [a] = placeArrows(f, player, [enemy]);
    expect(a.y).toBeCloseTo(f.track.y1, 6);
    expect(Math.abs(a.x - hit.x)).toBeLessThanOrEqual(3);
  });
});
