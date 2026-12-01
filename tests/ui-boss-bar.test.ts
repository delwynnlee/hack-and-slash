/**
 * Inc 3 BossBar (SPEC §6.12 "Boss bar", §7.3; hand-off R14): the pure model over the W0 Vigil HUD fixtures
 * (tests/fixtures/dungeonHud.ts) and a stand-in boss entity — name, life, the 50 % marker, poise, "BROKEN" while
 * `poise.staggeredUntil > w.time`, the kneel while `invulnerableUntil > w.time` — the DOM on a fake document (shown only
 * while `boss` is set, the lagging chunk, the marker, the room label hidden), and the geometry: hud.css carries the
 * numbers of `BOSS_BAR` (360 × 10 pt, name 13 pt, poise 3 pt), and at 874 × 402 / 62 pt and 852 × 393 / 59 pt, both
 * hands, bag shown or not, control scales 0.8–1.3: the bar keeps ≥ 8 pt from the vitals' life bar, never touches a
 * pause / bag hit circle, stays inside the safe area and the 60 pt top band; the boss-mode target frame sits under the
 * pause / bag row, clear of them and of the widest banner.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { VIGIL_NAME, VIGIL_PHASE2_AT } from '../src/content/dungeons/ossuary/boss';
import { computeLayout, type CircleControl } from '../src/input/math/layout';
import type { DirectorState, Entity, StatusInstance, WorldLike } from '../src/sim/types';
import { BossBar } from '../src/ui/hud/BossBar';
import {
  BOSS_BAR, BOSS_BLOCK_H, bossBarLabel, bossBarView, bossHudGeometry, BROKEN_TEXT, hudClear, phaseMarkers,
} from '../src/ui/hud/bossView';
import { ARROW_TOP_HUD } from '../src/ui/hud/offscreen';
import { RoomLabel } from '../src/ui/hud/RoomLabel';
import { antechamberHud, VIGIL_FIXTURE_ENTITY_ID, vigilHud, vigilHudPhase1, vigilHudPhase2, vigilHudVictory } from './fixtures/dungeonHud';
import { FakeDoc, type FakeEl } from './helpers/fakeDom';
import { fs, path, REPO_ROOT } from './helpers/node';

const hudCss = fs.readFileSync(path.join(REPO_ROOT, 'src/ui/hud/hud.css'), 'utf8');

/** A stand-in boss: only what the bar reads. */
function boss(o: { hp?: number; max?: number; poise?: number; poiseMax?: number; staggeredUntil?: number; invulnerableUntil?: number; alive?: boolean; statuses?: StatusInstance[] } = {}): Entity {
  return {
    id: VIGIL_FIXTURE_ENTITY_ID, kind: 'enemy', name: VIGIL_NAME, alive: o.alive ?? true, remove: false,
    health: { hp: o.hp ?? 9000, max: o.max ?? 12000, barrier: 0, lastDamagedAt: 0 },
    poise: { current: o.poise ?? 270, max: o.poiseMax ?? 270, staggeredUntil: o.staggeredUntil ?? 0, lastHitAt: 0 },
    invulnerableUntil: o.invulnerableUntil ?? 0, statuses: o.statuses ?? [],
  } as unknown as Entity;
}

/** A world stand-in for the DOM class: director + get + time. */
function world(dungeon: DirectorState['dungeon'], e: Entity | undefined, time = 10): WorldLike {
  return {
    time, director: { mode: 'dungeon', dungeon } as DirectorState,
    get: (id: number | null | undefined) => (e && id === e.id ? e : undefined),
  } as unknown as WorldLike;
}

describe('boss bar model (fixtures vigilHud*, stand-in entity)', () => {
  it('phase 1: name, life fraction, full poise, the 50 % marker', () => {
    const v = bossBarView(vigilHudPhase1().boss!, boss(), 10);
    expect(v).toMatchObject({ entityId: VIGIL_FIXTURE_ENTITY_ID, name: VIGIL_NAME, life: 0.75, poise: 1, broken: false, kneeling: false, alive: true, phase: 1, phases: 2 });
    expect(v.markers).toEqual([VIGIL_PHASE2_AT]);
    expect(bossBarLabel(v)).toBe('The Ashen Vigil, 75 % life, phase 1 of 2');
  });

  it('"BROKEN" exactly while poise.staggeredUntil > w.time (poise reads empty then)', () => {
    const b = boss({ poise: 0, staggeredUntil: 12 });
    expect(bossBarView(vigilHudPhase2().boss!, b, 11.9)).toMatchObject({ broken: true, poise: 0 });
    expect(bossBarView(vigilHudPhase2().boss!, b, 12).broken).toBe(false);
    expect(bossBarView(vigilHudPhase2().boss!, boss({ poise: 135 }), 5)).toMatchObject({ broken: false, poise: 0.5 });
    expect(BROKEN_TEXT).toBe('BROKEN');
  });

  it('the kneel: invulnerable while invulnerableUntil > w.time (the 1.5 s transition)', () => {
    const b = boss({ hp: 6000, invulnerableUntil: 21.5 });
    expect(bossBarView(vigilHud({ phase: 2 }).boss!, b, 20)).toMatchObject({ kneeling: true, life: 0.5, phase: 2 });
    expect(bossBarView(vigilHud({ phase: 2 }).boss!, b, 21.5).kneeling).toBe(false);
    expect(bossBarLabel(bossBarView(vigilHud({ phase: 2 }).boss!, b, 20))).toContain('invulnerable');
  });

  it('a dead or missing boss reads empty (the defeat presentation, before B clears `boss`)', () => {
    expect(bossBarView(vigilHudPhase1().boss!, boss({ hp: 0, alive: false }), 10)).toMatchObject({ life: 0, alive: false, broken: false, kneeling: false });
    expect(bossBarView(vigilHudPhase1().boss!, undefined, 10)).toMatchObject({ life: 0, alive: false });
  });

  it('phase markers: the Vigil from content; other counts evenly spaced', () => {
    expect(phaseMarkers(2)).toEqual([0.5]);
    expect(phaseMarkers(3)).toEqual([2 / 3, 1 / 3]);
    expect(phaseMarkers(1)).toEqual([]);
    expect(phaseMarkers(3)).toBe(phaseMarkers(3));
  });

  it('allocation-free per frame: the same view object is reused', () => {
    const out = bossBarView(vigilHudPhase1().boss!, boss(), 1);
    expect(bossBarView(vigilHudPhase1().boss!, boss({ hp: 100 }), 2, out)).toBe(out);
  });
});

// ───────── DOM (fake document; the suite has no DOM library) ─────────

class SvgFakeDoc extends FakeDoc {
  createElementNS(_ns: string, tag: string): FakeEl { return this.createElement(tag); }
}

describe('BossBar DOM: replaces the room label while `boss` is set', () => {
  const g = globalThis as { document?: unknown };
  const saved = g.document;
  const doc = new SvgFakeDoc();
  beforeAll(() => { g.document = doc; });
  afterAll(() => { g.document = saved; });

  it('hidden outside a boss fight; shown with the name, the marker at 50 %, the lagging chunk after a hit', () => {
    const bar = new BossBar(doc as unknown as Document);
    const el = bar.el as unknown as FakeEl;
    bar.update(world(antechamberHud(), undefined), 1 / 60);
    expect([el.hidden, bar.on, bar.bossId, bar.text]).toEqual([true, false, -1, '']);
    const b = boss();
    bar.update(world(vigilHudPhase1(), b), 1 / 60);
    expect(el.hidden).toBe(false);
    expect(bar.bossId).toBe(VIGIL_FIXTURE_ENTITY_ID);
    expect(el.byClass('hc-boss__name')!.textContent).toBe(VIGIL_NAME);
    expect(bar.text).toBe('The Ashen Vigil | 75% | phase 1/2');
    const marks = el.all().filter((e) => e.classList.contains('hc-boss__mark'));
    expect(marks.map((m) => m.style.left)).toEqual(['50.00%']);
    const fill = el.byClass('hc-bar--boss')!.byClass('hc-bar__fill')!;
    const trail = el.byClass('hc-bar--boss')!.byClass('hc-bar__trail')!;
    expect(fill.style.transform).toBe('scaleX(0.7500)');
    b.health!.hp = 6000;
    bar.update(world(vigilHudPhase1(), b), 0.1);
    expect(fill.style.transform).toBe('scaleX(0.5000)');
    expect(trail.style.transform).toBe('scaleX(0.7500)'); // the chunk holds, then drains (laggingBar.ts)
    for (let i = 0; i < 120; i++) bar.update(world(vigilHudPhase1(), b), 1 / 60);
    // Drained to the fill (ScaleSlot skips sub-0.0015 writes).
    expect(Number(/scaleX\(([\d.]+)\)/.exec(trail.style.transform)![1])).toBeCloseTo(0.5, 2);
  });

  it('BROKEN, the kneel, phase 2 and the boss\'s statuses; the victory state hides it', () => {
    const bar = new BossBar(doc as unknown as Document);
    const el = bar.el as unknown as FakeEl;
    const bleed: StatusInstance = { id: 'bleed', sourceId: null, stacks: 5, remaining: 2, duration: 3, magnitude: 1, tickTimer: 0 };
    bar.update(world(vigilHudPhase2(), boss({ hp: 5000, poise: 0, staggeredUntil: 12, statuses: [bleed] }), 11), 1 / 60);
    expect(el.classList.contains('is-broken')).toBe(true);
    expect(el.byClass('hc-boss__broken')!.textContent).toBe('BROKEN');
    expect(el.dataset.phase).toBe('2');
    expect(el.all().filter((e) => e.classList.contains('hc-st') && !e.hidden).map((e) => e.className)).toEqual(['hc-st hc-st--bleed']);
    expect(el.getAttribute('aria-label')).toBe('The Ashen Vigil, 42 % life, phase 2 of 2, broken');
    bar.update(world(vigilHudPhase2(), boss({ hp: 6000, invulnerableUntil: 13 }), 12), 1 / 60);
    expect(el.classList.contains('is-broken')).toBe(false);
    expect(el.classList.contains('is-kneel')).toBe(true);
    bar.update(world(vigilHudVictory(), undefined), 1 / 60);
    expect(el.hidden).toBe(true);
    expect(bar.bossId).toBe(-1);
  });

  it('the "Not saved" seal moves onto the bar while it replaces the room label', () => {
    const bar = new BossBar(doc as unknown as Document);
    const ns = (bar.el as unknown as FakeEl).byClass('hc-boss__ns')!;
    expect(ns.hidden).toBe(true);
    bar.setNotSaved(true);
    expect(ns.hidden).toBe(false);
  });

  it('the room label hides while `boss` is set (R14)', () => {
    const room = new RoomLabel(doc as unknown as Document);
    room.update({ mode: 'dungeon', dungeon: vigilHudPhase1() } as DirectorState);
    expect((room.el as unknown as FakeEl).hidden).toBe(true);
  });

  it('the HUD hides the target frame while it would show the boss, and sets .hc-hud--boss (source check: Hud.ts is DOM-bound)', () => {
    const src = fs.readFileSync(path.join(REPO_ROOT, 'src/ui/Hud.ts'), 'utf8');
    expect(src).toMatch(/this\.target\.update\(t && t\.id === this\.boss\.bossId \? undefined : t, step\)/);
    expect(src).toMatch(/new ClassSlot\(el, 'hc-hud--boss'\)/);
    expect(src).toMatch(/this\.boss\.setNotSaved\(h === 'failing'\)/);
  });
});

// ───────── geometry: hud.css ↔ BOSS_BAR, then the reference sizes ─────────

function rule(css: string, selector: string): string {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const m = new RegExp(`(?:^|\\n)${esc}\\s*\\{([^}]*)\\}`).exec(css);
  expect(m, `rule ${selector}`).not.toBeNull();
  return m![1];
}

describe('hud.css carries the BOSS_BAR numbers', () => {
  it('360 × 10 pt bar, name 13 pt, poise 3 pt, the 22 pt name row', () => {
    expect(rule(hudCss, '.hc-boss')).toMatch(/width:\s*360px/);
    expect(rule(hudCss, '.hc-bar--boss')).toMatch(/width:\s*360px;\s*height:\s*10px/);
    expect(rule(hudCss, '.hc-boss__name')).toMatch(new RegExp(`font:\\s*600 ${BOSS_BAR.NAME_PX}px`));
    expect(rule(hudCss, '.hc-boss__poise')).toMatch(new RegExp(`height:\\s*${BOSS_BAR.POISE_H}px;[\\s\\S]*margin-top:\\s*${BOSS_BAR.POISE_GAP}px`));
    expect(rule(hudCss, '.hc-boss__head')).toMatch(new RegExp(`height:\\s*${BOSS_BAR.HEAD_H}px;\\s*margin-bottom:\\s*${BOSS_BAR.HEAD_GAP}px`));
    expect([BOSS_BAR.W, BOSS_BAR.H]).toEqual([360, 10]);
  });

  it('the vitals, the bar\'s slide and the target frame use the same numbers', () => {
    const vw = rule(hudCss, '.hc-hud.hc-hud--boss');
    const reserve = BOSS_BAR.W / 2 + BOSS_BAR.GAP + BOSS_BAR.SEAL_COL;
    expect(vw).toContain(`--hud-boss-vw: clamp(${BOSS_BAR.VITALS_MIN}px, calc(50vw - ${reserve}px - var(--hc-edge-left) - var(--hud-clear-l)), ${BOSS_BAR.VITALS_MAX}px)`);
    expect(rule(hudCss, '.hc-hud.hc-hud--boss .hc-vitals')).toContain('--hud-bar-w: var(--hud-boss-vw)');
    expect(rule(hudCss, '.hc-boss')).toContain(`left: max(50%, calc(var(--hc-edge-left) + var(--hud-clear-l) + ${BOSS_BAR.SEAL_COL}px + var(--hud-boss-vw) + ${BOSS_BAR.GAP}px + ${BOSS_BAR.W / 2}px))`);
    const t = rule(hudCss, '.hc-hud.hc-hud--boss .hc-target');
    expect(t).toContain(`top: calc(var(--hc-edge-top) + ${BOSS_BAR.TARGET_TOP}px)`);
    expect(t).toContain('right: var(--hc-edge-right)');
    expect(t).toContain(`width: clamp(${BOSS_BAR.TARGET_MIN}px, calc(50vw - ${BOSS_BAR.TARGET_RESERVE}px - var(--hc-edge-right)), ${BOSS_BAR.TARGET_MAX}px)`);
    // The pause clearances the geometry assumes are hud.css's.
    expect(rule(hudCss, '.hc-hud')).toMatch(/--hud-clear-r:\s*60px/);
    expect(rule(hudCss, '.hc-hud.hc-hud--bag')).toMatch(/--hud-clear-r:\s*112px/);
    expect(hudClear(true, true)).toEqual({ l: 112, r: 0 });
  });
});

const SIZES = [
  { name: '874 x 402', width: 874, height: 402, safe: { top: 0, left: 62, right: 62, bottom: 21 } },
  { name: '852 x 393', width: 852, height: 393, safe: { top: 0, left: 59, right: 59, bottom: 21 } },
] as const;

const hitsCircle = (r: { x0: number; x1: number; y0: number; y1: number }, c: CircleControl): boolean => {
  const nx = Math.max(r.x0, Math.min(c.x, r.x1)), ny = Math.max(r.y0, Math.min(c.y, r.y1));
  return Math.hypot(c.x - nx, c.y - ny) < c.hit;
};

describe('boss mode geometry at the reference sizes, both hands', () => {
  for (const s of SIZES) for (const leftHanded of [false, true]) for (const bagShown of [true, false]) {
    it(`${s.name}, ${leftHanded ? 'left' : 'right'}-handed, bag ${bagShown ? 'shown' : 'hidden'}`, () => {
      const g = bossHudGeometry({ width: s.width, height: s.height, safe: s.safe, leftHanded, bagShown });
      const bar = g.bar;
      expect(bar.x1 - bar.x0).toBe(BOSS_BAR.W);
      expect(bar.y1 - bar.y0).toBe(BOSS_BLOCK_H);
      // Vitals: ≥ 96 pt bars, ≥ 8 pt before the bar.
      expect(g.vitalsW).toBeGreaterThanOrEqual(BOSS_BAR.VITALS_MIN);
      expect(bar.x0 - g.vitalsRight).toBeGreaterThanOrEqual(BOSS_BAR.GAP - 1e-9);
      // Centred unless the vitals reach it (left-handed with the bag): then only as far right as needed.
      if (bar.x0 > s.width / 2 - BOSS_BAR.W / 2 + 1e-9) {
        expect(leftHanded).toBe(true);
        expect(bar.x0 - g.vitalsRight).toBeCloseTo(BOSS_BAR.GAP, 9);
      } else expect((bar.x0 + bar.x1) / 2).toBeCloseTo(s.width / 2, 9);
      // Inside the safe area and the 60 pt top band (the camera and the off-screen arrows keep it clear).
      expect(bar.x0).toBeGreaterThanOrEqual(s.safe.left);
      expect(bar.x1).toBeLessThanOrEqual(s.width - s.safe.right);
      expect(bar.y1).toBeLessThanOrEqual(ARROW_TOP_HUD);
      for (const scale of [0.8, 1, 1.3]) {
        const l = computeLayout({ width: s.width, height: s.height, safe: s.safe, controlScale: scale, leftHanded });
        const pads = bagShown ? [l.pause, l.bag] : [l.pause];
        for (const c of pads) {
          expect(hitsCircle(bar, c), `bar vs control at scale ${scale}`).toBe(false);
          expect(hitsCircle(g.target, c), `target frame vs control at scale ${scale}`).toBe(false);
        }
        // The target frame sits below the pause / bag row.
        expect(g.target.y0).toBeGreaterThanOrEqual(Math.max(...pads.map((c) => c.y + c.hit)));
      }
      // The target frame: ≥ 120 pt, inside the safe area, right of the widest banner, below the bar.
      expect(g.target.x1 - g.target.x0).toBeGreaterThanOrEqual(BOSS_BAR.TARGET_MIN);
      expect(g.target.x1).toBeLessThanOrEqual(s.width - s.safe.right);
      expect(g.target.x0).toBeGreaterThanOrEqual(g.bannerMax.x1);
      expect(g.target.y0).toBeGreaterThanOrEqual(bar.y1);
    });
  }

  it('the owner\'s phone, right-handed with the bag: a centred bar at 257–617 pt, vitals bars 131 pt', () => {
    const g = bossHudGeometry({ width: 874, height: 402, safe: { top: 0, left: 62, right: 62, bottom: 21 }, leftHanded: false, bagShown: true });
    expect([g.bar.x0, g.bar.x1, g.vitalsW]).toEqual([257, 617, 131]);
  });
});
