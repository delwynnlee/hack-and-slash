/**
 * App shell helpers: fixed-step accumulation with hit-stop, frame-rate cap pacing, frame
 * statistics and the controls view built from a real Revenant.
 */
import { describe, expect, it } from 'vitest';
import { ControlsViewBuilder } from '../src/app/controlsView';
import { FixedStepper, FramePacer } from '../src/app/loop';
import { FrameStats } from '../src/app/perf';
import { createArenaMap } from '../src/sim/arena';
import { createPlayer } from '../src/sim/player';
import { World } from '../src/sim/world';

const DT = 1 / 60;

describe('FixedStepper', () => {
  it('runs whole steps and returns the leftover as alpha', () => {
    const s = new FixedStepper(DT, 0.25);
    const clock = { hitstop: 0 };
    let steps = 0;
    const a1 = s.advance(DT * 2.5, clock, true, () => { steps++; });
    expect(steps).toBe(2);
    expect(a1).toBeCloseTo(0.5, 6);
    const a2 = s.advance(DT * 0.5, clock, true, () => { steps++; });
    expect(steps).toBe(3);
    expect(a2).toBeCloseTo(0, 6);
  });

  it('clamps a long stall to maxFrame instead of replaying it', () => {
    const s = new FixedStepper(DT, 0.25);
    let steps = 0;
    s.advance(3, { hitstop: 0 }, true, () => { steps++; });
    expect(steps).toBe(15);
  });

  it('ignores non-finite and negative frame times', () => {
    const s = new FixedStepper(DT, 0.25);
    let steps = 0;
    expect(s.advance(Number.NaN, { hitstop: 0 }, true, () => { steps++; })).toBe(0);
    s.advance(-1, { hitstop: 0 }, true, () => { steps++; });
    expect(steps).toBe(0);
  });

  it('a 120 Hz frame with no whole step runs nothing (input stays buffered upstream)', () => {
    const s = new FixedStepper(DT, 0.25);
    let steps = 0;
    s.advance(1 / 120, { hitstop: 0 }, true, () => { steps++; });
    expect(steps).toBe(0);
    s.advance(1 / 120, { hitstop: 0 }, true, () => { steps++; });
    expect(steps).toBe(1);
  });

  it('hit-stop requested by a step freezes on the impact frame for its full real duration', () => {
    const s = new FixedStepper(DT, 0.25);
    const clock = { hitstop: 0 };
    let steps = 0;
    const hitOnFirst = (): void => { steps++; if (steps === 1) clock.hitstop = 0.07; };
    // Frame 1: the first step lands a hit; the rest of the frame drains hit-stop; alpha shows the impact state.
    const a = s.advance(DT * 1.5, clock, true, hitOnFirst);
    expect(steps).toBe(1);
    expect(a).toBe(1);
    expect(clock.hitstop).toBeCloseTo(0.07 - DT * 0.5, 9);
    // Frozen frames: no steps while hit-stop remains.
    s.advance(DT, clock, true, hitOnFirst);
    s.advance(DT, clock, true, hitOnFirst);
    expect(steps).toBe(1);
    // Real time keeps draining it; once it ends play resumes from the impact frame.
    let total = DT * 0.5 + DT * 2;
    while (clock.hitstop > 0) { s.advance(DT, clock, true, hitOnFirst); total += DT; }
    expect(total).toBeGreaterThanOrEqual(0.07 - 1e-9);
    expect(steps).toBeGreaterThan(1);
  });

  it('resumes without a backward jump: alpha after the freeze continues from the impact frame', () => {
    const s = new FixedStepper(DT, 0.25);
    const clock = { hitstop: 0 };
    let steps = 0;
    s.advance(DT, clock, true, () => { steps++; clock.hitstop = steps === 1 ? DT * 2 : 0; });
    expect(steps).toBe(1);
    // Exactly the remaining hit-stop plus a quarter step: one resume step, alpha 0.25 past it.
    const a = s.advance(DT * 2 + DT * 0.25, clock, true, () => { steps++; });
    expect(clock.hitstop).toBe(0);
    expect(steps).toBe(2);
    expect(a).toBeCloseTo(0.25, 6);
  });

  it('with hit-stop disabled, requests are cleared and stepping continues', () => {
    const s = new FixedStepper(DT, 0.25);
    const clock = { hitstop: 0 };
    let steps = 0;
    s.advance(DT * 3, clock, false, () => { steps++; clock.hitstop = 0.1; });
    expect(steps).toBe(3);
    expect(clock.hitstop).toBe(0);
  });
});

describe('FramePacer', () => {
  it('60 fps cap on a 120 Hz display renders every other frame (after a short rate warm-up)', () => {
    const p = new FramePacer();
    const rendered: boolean[] = [];
    for (let i = 0; i < 24; i++) rendered.push(p.shouldRender(i * (1000 / 120), 60));
    const steady = rendered.slice(8);
    expect(steady.filter(Boolean).length).toBe(8);
    for (let i = 1; i < steady.length; i++) expect(steady[i]).not.toBe(steady[i - 1]);
  });

  it('60 fps cap on a jittery 120 Hz display keeps ~60 fps with no gap over 25 ms', () => {
    const p = new FramePacer();
    let t = 0, last = -1, rendered = 0, worst = 0;
    for (let i = 0; i < 1200; i++) {
      t += 1000 / 120 + ((i * 7919) % 5) - 2; // ±2 ms jitter, deterministic
      if (p.shouldRender(t, 60)) {
        if (last >= 0 && i > 20) worst = Math.max(worst, t - last);
        last = t;
        rendered++;
      }
    }
    expect(rendered / (t / 1000)).toBeGreaterThan(57);
    expect(rendered / (t / 1000)).toBeLessThan(63);
    expect(worst).toBeLessThan(25);
  });

  it('iPhone 2026-11-28: a 60 Hz display with late-then-on-time callbacks never skips (old rule skipped ~5 %)', () => {
    const p = new FramePacer();
    // Safari-like: whole-ms timestamps; every 18th callback arrives 4-5 ms late and the next on time,
    // so its interval is 21-22 ms and the following one 12 ms (under the old 13.3 ms threshold).
    let vsync = 0, skipped = 0, n = 0;
    for (let i = 0; i < 3600; i++) {
      vsync += 1000 / 60;
      const late = i % 18 === 0 ? 4 + (i % 2) : 0;
      if (!p.shouldRender(Math.round(vsync + late), 60)) skipped++;
      n++;
    }
    expect(n).toBe(3600);
    expect(skipped).toBe(0);
    expect(p.skipped).toBe(0);
    expect(p.callbackInterval()).toBeCloseTo(16.7, 0);
  });

  it('a 120 fps cap renders every callback; a pause gap does not disturb the rate estimate', () => {
    const p = new FramePacer();
    for (let i = 0; i < 30; i++) expect(p.shouldRender(i * (1000 / 120), 120)).toBe(true);
    const q = new FramePacer();
    let t = 0;
    for (let i = 0; i < 30; i++) { t += 1000 / 60; q.shouldRender(t, 60); }
    t += 5000; // backgrounded
    expect(q.shouldRender(t, 60)).toBe(true);
    expect(q.callbackInterval()).toBeCloseTo(16.67, 1);
  });

  it('60 fps cap on a jittery 60 Hz display skips nothing', () => {
    const p = new FramePacer();
    let t = 0, skipped = 0;
    for (let i = 0; i < 120; i++) {
      t += 1000 / 60 + (i % 2 ? -1.8 : 1.8);
      if (!p.shouldRender(t, 60)) skipped++;
    }
    expect(skipped).toBe(0);
  });

  it('120 fps cap renders every frame', () => {
    const p = new FramePacer();
    for (let i = 0; i < 10; i++) expect(p.shouldRender(i * (1000 / 120), 120)).toBe(true);
  });
});

describe('FrameStats', () => {
  it('summarises intervals, work and hitches from a fixed ring', () => {
    const f = new FrameStats(4);
    for (const ms of [16, 17, 16, 50, 16, 17]) f.record(ms, 2, 1);
    const s = f.summary();
    expect(s.frames).toBe(4);
    expect(s.intervalMax).toBe(50);
    expect(s.hitches).toBe(1);
    expect(s.workP50).toBe(2);
    expect(s.stepsMean).toBe(1);
  });
});

describe('ControlsViewBuilder', () => {
  it('reflects slots, cooldowns, costs, dodge and potion state of a real Revenant', () => {
    const w = new World(createArenaMap(), 1);
    const p = createPlayer(w, { ...w.map.playerSpawn }, 'hollow');
    const b = new ControlsViewBuilder();
    let v = b.build(p);
    expect(v.slots.map((s) => s.abilityId)).toEqual(['ruinous_leap', 'reaping_gale', 'earthsplitter']);
    expect(v.slots.map((s) => s.aim)).toEqual(['location', 'none', 'direction']);
    expect(v.slots[0]).toMatchObject({ usable: true, cooldownFrac: 0, range: 7 });
    // No Rage: the Rage spenders are unusable.
    expect(v.slots[1].usable).toBe(false);
    expect(v.slots[2].usable).toBe(false);
    expect(v.dodge).toEqual({ charges: 2, max: 2, rechargeFrac: 0 });
    // Full life: a flask press would be refused, so the flask reads as unusable.
    expect(v.potion).toEqual({ charges: 3, max: 3, fill: 0, usable: false });

    const st = p.player!;
    st.slots[0]!.cooldown = st.slots[0]!.cooldownMax / 2;
    p.resource!.current = 50;
    st.dodgeCharges = 1;
    st.dodgeRecharge = 0.8;
    v = b.build(p);
    expect(v.slots[0].cooldownFrac).toBeCloseTo(0.5, 6);
    expect(v.slots[0].usable).toBe(false);
    expect(v.slots[1].usable).toBe(true);
    expect(v.slots[2].usable).toBe(true);
    expect(v.resourceFrac).toBeCloseTo(0.5, 6);
    expect(v.dodge.rechargeFrac).toBeCloseTo(0.5, 6);
    // The same object is reused every frame.
    expect(b.build(p)).toBe(v);
  });
});
