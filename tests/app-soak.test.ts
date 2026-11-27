/**
 * Performance soak (src/app/soak.ts, src/app/autoplay.ts): URL parsing, the played-time clock, the
 * screen wake lock wrapper, and the autoplay bot actually fighting a real Ascendant wave 10 (kills,
 * clears it or at least keeps fighting, rolls out of heavy telegraphs, never stands still).
 */
import { describe, expect, it } from 'vitest';
import { AutoplayBot, DODGE_ETA, insideTelegraph } from '../src/app/autoplay';
import { createLabWorld } from '../src/app/run';
import { ScreenWakeLock, shortenIntro, SOAK_DURATIONS_MIN, SOAK_INTRO_SEC, SoakClock, soakFromQuery } from '../src/app/soak';
import { SIM_DT, stepWorld } from '../src/sim/step';
import type { Telegraph } from '../src/sim/types';

describe('soak query', () => {
  it('parses ?soak and ?soakMinutes', () => {
    expect(soakFromQuery('')).toEqual({ autoStart: false, minutes: null });
    expect(soakFromQuery('?soak=1&soakMinutes=0.5&noGovernor')).toEqual({ autoStart: true, minutes: 0.5 });
    expect(soakFromQuery('?noGovernor&soak')).toEqual({ autoStart: true, minutes: null });
    expect(soakFromQuery('?soak=0&soakMinutes=15')).toEqual({ autoStart: false, minutes: 15 });
    expect(soakFromQuery('?soakMinutes=0')).toEqual({ autoStart: false, minutes: null });
    expect(soakFromQuery('?soakMinutes=500')).toEqual({ autoStart: false, minutes: null });
    expect(soakFromQuery('?soakMinutes=abc')).toEqual({ autoStart: false, minutes: null });
    expect(SOAK_DURATIONS_MIN).toEqual([5, 15, 30]);
  });
});

describe('soak loop world', () => {
  it('shortens only the intro countdown', () => {
    const w = createLabWorld('ascendant', 1, 10);
    shortenIntro(w.director);
    expect(w.director.countdown).toBe(SOAK_INTRO_SEC);
    const d = { phase: 'intermission', countdown: 4 };
    shortenIntro(d);
    expect(d.countdown).toBe(4);
  });
});

describe('SoakClock', () => {
  it('counts played time only and reports completion', () => {
    const c = new SoakClock(1000);
    expect(c.advance(400)).toBe(false);
    expect(c.advance(Number.NaN)).toBe(false);
    expect(c.advance(-50)).toBe(false);
    expect(c.remainingMs).toBe(600);
    expect(c.fraction).toBeCloseTo(0.4);
    expect(c.advance(600)).toBe(true);
    expect(c.done).toBe(true);
    expect(c.remainingMs).toBe(0);
  });
});

describe('ScreenWakeLock', () => {
  it('reports unsupported browsers', () => {
    const states: string[] = [];
    const w = new ScreenWakeLock({} as Navigator);
    w.onChange = (s) => states.push(s);
    w.request();
    expect(w.state).toBe('unsupported');
    expect(states).toEqual(['unsupported']);
  });

  it('requests, tracks the OS release, re-requests and releases', async () => {
    let requests = 0;
    const sentinels: { released: boolean; release(): Promise<void>; fire?: () => void }[] = [];
    const nav = {
      wakeLock: {
        request: async () => {
          requests++;
          const s = {
            released: false,
            fire: undefined as (() => void) | undefined,
            release: async () => { s.released = true; s.fire?.(); },
            addEventListener: (_t: string, fn: () => void) => { s.fire = fn; },
          };
          sentinels.push(s);
          return s;
        },
      },
    } as unknown as Navigator;
    const w = new ScreenWakeLock(nav);
    expect(w.supported).toBe(true);
    w.request();
    await Promise.resolve();
    await Promise.resolve();
    expect(w.state).toBe('active');
    w.request(); // already held: no second request
    expect(requests).toBe(1);
    // The OS drops it (page hidden).
    sentinels[0].released = true;
    sentinels[0].fire?.();
    expect(w.state).toBe('released');
    w.request();
    await Promise.resolve();
    await Promise.resolve();
    expect(requests).toBe(2);
    expect(w.state).toBe('active');
    w.release();
    expect(sentinels[1].released).toBe(true);
    expect(w.state).toBe('released');
  });

  it('never holds two locks: a request() while one is in flight waits for it, release() frees the only sentinel (QA round 2)', async () => {
    const sentinels: { released: boolean; release(): Promise<void> }[] = [];
    const nav = {
      wakeLock: {
        request: () => new Promise((res) => setTimeout(() => {
          const s = { released: false, release() { this.released = true; return Promise.resolve(); } };
          sentinels.push(s);
          res(s);
        }, 5)),
      },
    } as unknown as Navigator;
    const w = new ScreenWakeLock(nav);
    w.request(); // startSoak
    w.request(); // resume() right after a quick pause, while the first request is pending
    await new Promise((r) => setTimeout(r, 20));
    expect(sentinels.length).toBe(1);
    expect(w.state).toBe('active');
    w.release(); // soak finished
    await new Promise((r) => setTimeout(r, 5));
    expect(sentinels.filter((s) => !s.released).length).toBe(0);
    // Released while the request is still pending: the late sentinel is released at once.
    w.request();
    w.release();
    await new Promise((r) => setTimeout(r, 20));
    expect(sentinels.length).toBe(2);
    expect(sentinels.filter((s) => !s.released).length).toBe(0);
  });

  it('reports a refused request', async () => {
    const nav = { wakeLock: { request: () => Promise.reject(Object.assign(new Error('x'), { name: 'NotAllowedError' })) } } as unknown as Navigator;
    const w = new ScreenWakeLock(nav);
    w.request();
    await new Promise((r) => setTimeout(r, 0));
    expect(w.state).toBe('failed: NotAllowedError');
  });
});

describe('autoplay bot', () => {
  const tg = (over: Partial<Telegraph>): Telegraph => ({
    id: 1, ownerId: 2, shape: 'circle', pos: { x: 0, y: 0 }, dir: 0, radius: 2, start: 0, duration: 1, team: 'enemy', danger: 'heavy', ...over,
  });

  it('knows the telegraph shapes', () => {
    expect(insideTelegraph(tg({}), 1.5, 0, 0.4)).toBe(true);
    expect(insideTelegraph(tg({}), 2.5, 0, 0.4)).toBe(false);
    expect(insideTelegraph(tg({ shape: 'ring', innerRadius: 1.5 }), 0.5, 0, 0.2)).toBe(false);
    expect(insideTelegraph(tg({ shape: 'cone', halfAngle: 0.5 }), 1.5, 0.2, 0.3)).toBe(true);
    expect(insideTelegraph(tg({ shape: 'cone', halfAngle: 0.5 }), -1.5, 0, 0.3)).toBe(false);
    expect(insideTelegraph(tg({ shape: 'line', length: 6, width: 1 }), 4, 0.3, 0.3)).toBe(true);
    expect(insideTelegraph(tg({ shape: 'line', length: 6, width: 1 }), 4, 1.5, 0.3)).toBe(false);
  });

  it('rolls sideways out of a heavy lane about to land, and not out of light ones', () => {
    const w = createLabWorld('ascendant', 3, 10);
    const p = w.player()!;
    const bot = new AutoplayBot();
    w.telegraphs.length = 0;
    w.telegraphs.push(tg({ shape: 'line', pos: { x: p.pos.x - 3, y: p.pos.y }, dir: 0, length: 8, width: 1.4, start: w.time - 1 + DODGE_ETA / 2, duration: 1, danger: 'normal' }));
    expect(bot.decide(w).dodgePressed).toBe(false);
    w.telegraphs[0].danger = 'heavy';
    const it2 = bot.decide(w);
    expect(it2.dodgePressed).toBe(true);
    expect(Math.abs(it2.move.x)).toBeLessThan(1e-6);
    expect(Math.abs(it2.move.y)).toBeCloseTo(1, 5);
    // One roll per lock window.
    expect(bot.decide(w).dodgePressed).toBe(false);
  });

  it('fights a real Ascendant wave 10: moves, swings, uses abilities and kills', () => {
    const w = createLabWorld('ascendant', 99, 10);
    const bot = new AutoplayBot();
    let moved = 0, swung = 0, abilities = 0;
    const steps = Math.round(40 / SIM_DT);
    for (let i = 0; i < steps && w.director.phase !== 'victory' && w.director.phase !== 'defeat'; i++) {
      const intent = bot.decide(w);
      if (intent.move.x !== 0 || intent.move.y !== 0) moved++;
      if (intent.attackHeld) swung++;
      if (intent.abilityPressed.some(Boolean)) abilities++;
      stepWorld(w, intent, SIM_DT);
      w.drainFx();
      w.hitstop = 0;
    }
    const kills = w.player()!.player!.stats.kills;
    expect(kills).toBeGreaterThan(5);
    expect(moved).toBeGreaterThan(30);
    expect(swung).toBeGreaterThan(30);
    expect(abilities).toBeGreaterThan(0);
    expect(['fighting', 'victory', 'defeat']).toContain(w.director.phase);
  });

  it('reuses one intent object (no allocation per decision)', () => {
    const w = createLabWorld('ascendant', 5, 10);
    const bot = new AutoplayBot();
    const a = bot.decide(w);
    stepWorld(w, a, SIM_DT);
    expect(bot.decide(w)).toBe(a);
    expect(bot.decide(w).move).toBe(a.move);
  });
});
