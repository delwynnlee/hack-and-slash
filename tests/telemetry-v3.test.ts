/**
 * Report v3 (SPEC §9; stream F): the courtyard collector (telemetry/m2.ts), the transition bucket of
 * RunTelemetry, and the Markdown sections. Lab and soak reports keep every M1 section (only the version line
 * reads v3) and never carry M2 sections.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/app/contracts';
import { M2Telemetry, MAX_DECISIONS, MAX_NAVIGATION, median, type M2World } from '../src/app/telemetry/m2';
import { formatReport, probeLine, probeReportText, REPORT_TEXT_MAX, REPORT_VERSION, reportTitle } from '../src/app/telemetry/report';
import { RunTelemetry, type RunMeta } from '../src/app/telemetry/RunTelemetry';
import type { FxEvent } from '../src/sim/types';
import type { DecisionLog } from '../src/ui/types';

const device = { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X)', platform: 'iPhone', touchPoints: 5, standalone: true, orientation: 'landscape', dpr: 3, screen: '874x402', viewport: '874x402', cores: 6 } as never;

function meta(kind: RunMeta['kind']): RunMeta {
  return { kind, id: `${kind}-1`, tier: 'hollow', seed: 7, build: 'abc1234', startedAt: 1_700_000_000_000, settings: { ...DEFAULT_SETTINGS }, device };
}

/** A minimal world for observe(): director phase / wave / HUD and the hero's run stats. */
function world(): M2World & { stats: { kills: number; damageTaken: number; potionsUsed: number }; set(phase: string, cleared: number, t: number): void } {
  const stats = { kills: 0, damageTaken: 0, potionsUsed: 0 };
  const w = {
    time: 0, stats,
    director: { phase: 'intermission', wave: 0, dungeon: { roomsCleared: 0, roomsTotal: 6 } },
    player: () => ({ player: { stats } }),
    set(phase: string, cleared: number, t: number) { w.director.phase = phase; w.director.dungeon.roomsCleared = cleared; w.time = t; },
  };
  return w;
}

const drop = (rarity: 'common' | 'magic' | 'rare', gid = 1): FxEvent => ({ type: 'loot', phase: 'drop', gid, uid: `u${gid}`, rarity, veiled: false, pos: { x: 0, y: 0 } });
const pick = (gid: number, method: 'walk' | 'gather' | 'tap', rarity: 'common' | 'magic' | 'rare' = 'magic'): FxEvent =>
  ({ type: 'loot', phase: 'pickup', gid, uid: `u${gid}`, rarity, veiled: false, pos: { x: 0, y: 0 }, method });

describe('M2Telemetry: rooms, drops, pickups, firsts', () => {
  it('one row per encounter with clear time, kills, damage, flasks and drops', () => {
    const m = new M2Telemetry('courtyard', 2, 1, false, (i) => `motif ${i}`);
    const w = world();
    m.observe(w);
    w.set('fighting', 0, 3);
    m.observe(w);
    w.stats.kills = 5; w.stats.damageTaken = 40.4; w.stats.potionsUsed = 1;
    m.handleFx([drop('common', 1), drop('magic', 2)], 1);
    w.set('intermission', 1, 23.5);
    m.observe(w);
    w.set('fighting', 1, 27.5);
    m.observe(w);
    w.stats.kills = 8;
    w.set('defeat', 1, 40);
    m.observe(w);
    const r = m.report();
    expect(r.rooms).toEqual([
      { index: 1, label: 'motif 1', result: 'cleared', clearSec: 20.5, kills: 5, damageTaken: 40, flasks: 1, drops: { common: 1, magic: 1, rare: 0, legendary: 0 } },
      { index: 2, label: 'motif 2', result: 'died', clearSec: null, kills: 3, damageTaken: 0, flasks: 0, drops: { common: 0, magic: 0, rare: 0, legendary: 0 } },
    ]);
    expect(r.drops).toEqual({ common: 1, magic: 1, rare: 0, legendary: 0 });
  });

  it('tap-throughs are matched to their pickups by gid; firsts use playSec; level-ups count', () => {
    const m = new M2Telemetry('courtyard', 2, 1, false);
    let play = 100;
    m.setSources({ playSec: () => play });
    m.lootTap('through', 9);
    m.lootTap('label', 10);
    m.handleFx([pick(9, 'tap'), pick(10, 'tap', 'rare'), pick(11, 'walk', 'common'), pick(12, 'gather')], 1);
    play = 200;
    m.handleFx([pick(13, 'walk', 'magic'), { type: 'level', entityId: 1, level: 2 }, { type: 'level', entityId: 5, level: 3 },
      { type: 'currency', phase: 'pickup', gid: 3, id: 'ash', amount: 4, pos: { x: 0, y: 0 } }], 1);
    const r = m.report();
    expect(r.pickups).toMatchObject({ walk: 2, gather: 1, tap: 1, tapThrough: 1, currency: { ash: 4, embers: 0, tears: 0 } });
    expect(r.firsts).toEqual({ magic: 100, rare: 100 });
    expect(r.levelsGained).toBe(1);
  });

  it('separates Vigil phases across a death and a phase-2 retry, and prints their sim-time durations', () => {
    const m = new M2Telemetry('expedition', 4, 4, false);
    const boss = (event: 'enter' | 'phase' | 'defeated', phase: number): FxEvent =>
      ({ type: 'boss', event, entityId: 9, phase });
    m.handleFx([boss('enter', 1)], 1, 4);
    m.handleFx([boss('phase', 2)], 1, 34);
    m.handleFx([{ type: 'death', entityId: 1, pos: { x: 0, y: 0 }, rig: 'revenant', overkill: false, dir: { x: 1, y: 0 } }], 1, 47);
    m.worldEnded(48);
    m.handleFx([boss('enter', 2)], 1, 2);
    m.handleFx([boss('defeated', 2)], 1, 20.2);
    expect(m.report().vigilPhases).toEqual([
      { phase: 1, seconds: 30, outcome: 'rekindled' }, { phase: 2, seconds: 13, outcome: 'hero died' },
      { phase: 2, seconds: 18.2, outcome: 'defeated' },
    ]);
    const run = new RunTelemetry(meta('expedition'));
    run.m2 = m;
    expect(formatReport(run.report())).toContain('| 2 | 18.2 | defeated |');
  });

  it('matches veiled drop and reveal by item uid across a world swap, ignoring restores without a drop', () => {
    const m = new M2Telemetry('expedition', 4, 4, false);
    let play = 45;
    m.setSources({ playSec: () => play });
    const gem = (uid: string, phase: 'reveal' | 'drop'): FxEvent =>
      ({ type: 'loot', phase, gid: 1, uid, rarity: 'mythic', veiled: true, pos: { x: 0, y: 0 } });
    m.handleFx([gem('A', 'drop')], 1);
    play += 3;
    m.handleFx([gem('B', 'drop')], 1);
    m.worldEnded(25);
    play += 5;
    m.handleFx([gem('A', 'reveal'), gem('B', 'reveal'), gem('previous-session', 'reveal')], 1);
    expect(m.report().pickups.reveals).toBe(3);
    expect(m.report().revealTiming).toEqual({ samples: 2, meanSec: 6.5, maxSec: 8 });
    const run = new RunTelemetry(meta('expedition'));
    run.m2 = m;
    expect(formatReport(run.report())).toContain('Veiled drop to reveal: mean 6.5 s · max 8.0 s · 2 timed');
  });

  it('the loot runtime counters are authoritative when present', () => {
    const m = new M2Telemetry('courtyard', 2, 1, false);
    m.lootTap('through', 4);
    m.handleFx([pick(4, 'tap')], 1);
    m.setSources({
      loot: () => ({
        roll: { rolls: 6, byRarity: { common: 3, magic: 2, rare: 1, legendary: 0, set: 0, mythic: 0 }, anchorRare: 0, anchorLegendary: 0, anchorFallbacks: 0, pityForced: 0, debugForced: 1 },
        bySource: { kill: { sources: 20, items: { common: 2, magic: 1, rare: 0, legendary: 0, set: 0, mythic: 0 }, ash: 12, embers: 0, tears: 0 } },
        currencyDropped: { ash: 12, embers: 0, tears: 0 }, suppressedDuplicates: 0, skippedKeys: 0, converted: 0, filtered: 2, bagFull: 0,
        pickups: { walk: 5, gather: 3, tap: 2, nearest: 1, runEnd: 1 }, reveals: 0, dropToPickupSec: [2, 4, 9], xp: 123.456,
      }),
      rarePlusLeft: () => 0,
    });
    const r = m.report();
    expect(r.pickups).toMatchObject({ walk: 5, gather: 3, tap: 1, tapThrough: 1, nearest: 1, runEnd: 1, dropToPickupP50: 4, rarePlusLeft: 0 });
    expect(r.loot).toMatchObject({ filtered: 2, debugForced: 1, xp: 123.5 });
    expect(r.loot?.bySource).toEqual([{ source: 'kill', rolls: 20, items: { common: 2, magic: 1, rare: 0, legendary: 0, mythic: 0 }, ash: 12, embers: 0 }]);
  });
});

describe('M2Telemetry: inventory metrics (SPEC §9)', () => {
  const tap = (target: string | null, at = 0) => ({ kind: 'tap' as const, screen: 'inventory' as const, target, at });

  it('taps bag→equip: bag + Equip (the preselected upgrade) is 2, the bag press included; select + Equip 2; dead taps count', () => {
    const m = new M2Telemetry('courtyard', 2, 1, false);
    m.uiMetric({ kind: 'inventoryOpen', via: 'bag', at: 1000 });
    m.inventoryOpened(64.2);
    m.uiMetric(tap('equip'));
    m.equipped();
    m.uiMetric(tap('cell'));
    m.uiMetric(tap(null));
    m.uiMetric(tap('equip'));
    m.equipped();
    m.inventoryClosed(4000);
    // From the pause menu: counting starts at the first selection.
    m.uiMetric({ kind: 'inventoryOpen', via: 'pause', at: 5000 });
    m.inventoryOpened(20);
    m.uiMetric(tap('chip:weapons'));
    m.uiMetric(tap('cell'));
    m.uiMetric(tap('ring2'));
    m.equipped();
    // A disabled Equip is a tap but never an equip.
    m.uiMetric(tap('cell'));
    m.uiMetric(tap('equip:disabled'));
    m.inventoryClosed(6000);
    const r = m.report().inventory;
    expect(r.tapsToEquip).toEqual([2, 3, 2]);
    expect(r.tapsP50).toBe(2);
    expect(r.tapsMax).toBe(3);
    expect(r.deadTaps).toBe(1);
    expect(r.opens).toBe(2);
    expect(r.viaBag).toBe(1);
    expect(r.viaPause).toBe(1);
    expect(r.firstOpenMs).toBe(64.2);
    expect(r.openSec).toBe(4);
    expect(r.viewed).toBe(3);
    expect(r.equips).toBe(3);
  });

  it('decision and navigation logs keep ≤ 20 lines; salvage and the prompt are recorded', () => {
    const m = new M2Telemetry('courtyard', 2, 1, false);
    const d: DecisionLog = { at: 60, kind: 'mixed', action: 'equip', uid: 'a', otherUid: 'b', slot: 'helm', strikeDelta: -0.012, toughnessDelta: 0.061, text: 'equipped Magic Kettle Hat (ilvl 5) over Rare Hollow Hood (ilvl 4)' };
    for (let i = 0; i < MAX_DECISIONS + 3; i++) m.uiMetric({ kind: 'decision', decision: d });
    for (let i = 0; i < MAX_NAVIGATION + 2; i++) m.uiMetric({ kind: 'navigation', choice: { at: 1, choice: 'branch', detail: 'x' } });
    m.salvagedItems(6, 19);
    m.setPrompt({ runId: 'r', again: true, bestFindUid: 'u1', excitement: 4 });
    const r = m.report();
    expect(r.decisions).toHaveLength(MAX_DECISIONS);
    expect(r.droppedDecisions).toBe(3);
    expect(r.navigation).toHaveLength(MAX_NAVIGATION);
    expect(r.droppedNavigation).toBe(2);
    expect(r.inventory.salvaged).toBe(6);
    expect(r.inventory.salvageAsh).toBe(19);
    expect(r.prompt).toEqual({ runId: 'r', again: true, bestFindUid: 'u1', excitement: 4 });
    expect(median([3, 1, 2])).toBe(2);
    expect(median([])).toBeNull();
  });
});

describe('RunTelemetry: the transition bucket (SPEC §2.5)', () => {
  it('transition frames stay out of every frame statistic; the first frame after the fade is recorded apart', () => {
    const t = new RunTelemetry(meta('courtyard'), { now: () => 0 });
    t.frame(16.7, 1, 10, 3);
    t.transitionFrame(236);
    t.frame(18, 1, 10, 3);
    t.frame(16.7, 1, 10, 3);
    const r = t.report();
    expect(r.frames.frames).toBe(3);
    expect(r.frames.max).toBeLessThan(25);
    expect(r.frames.long25).toBe(0);
    expect(r.timeline.some((e) => e.kind === 'hitch')).toBe(false);
    expect(r.transitions).toEqual({ count: 1, maxMs: 236, afterFadeMaxMs: 18 });
    // A lab report has no transition bucket and no M2 sections.
    const lab = new RunTelemetry(meta('run'), { now: () => 0 });
    lab.frame(16.7, 1, 10, 3);
    expect(lab.report().transitions).toBeUndefined();
    expect(lab.report().m2).toBeUndefined();
  });
});

describe('report v3 Markdown', () => {
  function courtyardReport() {
    const t = new RunTelemetry(meta('courtyard'), { now: () => 1_700_000_100_000 });
    const m = new M2Telemetry('courtyard', 2, 1, true, (i) => `Husk Choir ${i}`);
    m.setSources({
      hero: () => ({ level: 2, xp: 40, xpToNext: 230 }),
      saves: () => ({ autosaves: 7, writes: 9, failures: 0, maxWriteMs: 2.1, maxSpreadFrames: 2, heroChars: 14_200, accountChars: 1200, suppressedDuplicates: 0, overBudget: 0, saveHealth: 'ok' }),
      storage: () => ({ keys: [], totalChars: 412_000, estimateBytes: 1.1 * 1024 * 1024, quotaBytes: 1.6 * 1024 ** 3 }),
      render: () => ({ bakes: 1, lastMs: 120, maxMs: 198, recentMs: [120, 198], residentRtMB: 23, lruDrops: 0 }),
      audio: () => ({ bakeMs: 410, pendingBakes: 0, prepareMs: 6 }),
    });
    m.setProbe({ rows: [{ label: 'chamber bake', res: 1.5, medianMs: 120, maxMs: 198 }], peakRtMB: 23, capped: false });
    m.uiMetric({ kind: 'inventoryOpen', via: 'bag', at: 0 });
    m.uiMetric({ kind: 'tap', screen: 'inventory', target: 'equip', at: 1 });
    m.equipped();
    m.setPrompt({ runId: 'courtyard-1', again: true, bestFindUid: 'u1', excitement: 4 });
    t.m2 = m;
    t.frame(16.7, 1, 12, 3);
    t.finish('victory');
    return t.report();
  }

  it('a courtyard report has the v3 sections and stays ≤ 60 000 chars', () => {
    const r = courtyardReport();
    const text = formatReport(r);
    expect(REPORT_VERSION).toBe(3);
    expect(text).toContain('(report v3)');
    for (const h of ['**Run** Courtyard Spoils', '#### Rooms', '#### Loot', '#### Inventory', 'C7  decisions', '#### Saves', '#### Render', '#### Audio', '#### Prompt']) {
      expect(text, h).toContain(h);
    }
    expect(text).toContain('Simulated Ossuary drop times met the C2 targets for the first interesting Rare and the first Legendary.');
    expect(text).toContain('taps bag→equip p50 2 / max 2');
    expect(text).toContain('debug drops: yes');
    expect(text).toContain('boot bake 410 ms · prepareForRun 6 ms');
    expect(text).toContain('again yes · excitement 4');
    expect(text).toContain('chamber bake p50/max 159/198 ms');
    expect(text).toContain('Bake probe (median/max): chamber bake 120.0/198.0 ms');
    expect(text.length).toBeLessThanOrEqual(REPORT_TEXT_MAX);
    expect(reportTitle(r)).toBe('Courtyard · victory · 0/10 · 0:00 · Lv 2');
  });

  it('the Loot section prints the hero\'s lifetime firsts (HeroDoc.firsts) when the profile supplies them', () => {
    const t = new RunTelemetry(meta('courtyard'), { now: () => 1_700_000_100_000 });
    const m = new M2Telemetry('courtyard', 2, 1, false);
    m.setSources({ heroFirsts: () => ({ magic: { sec: 41, mode: 'courtyard' }, rare: { sec: 672, mode: 'courtyard' } }) });
    t.m2 = m;
    t.frame(16.7, 1, 12, 3);
    t.finish('victory');
    const text = formatReport(t.report());
    expect(text).toContain('firsts (play time, mode): Magic 0:41 courtyard · Rare 11:12 courtyard · interesting Rare — · Legendary —');
    expect(text).toContain('firsts this run (play time, mode)');
    // Without the source the lifetime line is absent (older sessions, tests).
    expect(formatReport(courtyardReport())).not.toContain('firsts (play time, mode):');
  });

  it('lab reports keep their M1 sections and gain none', () => {
    const t = new RunTelemetry(meta('run'), { now: () => 1_700_000_100_000 });
    t.frame(16.7, 1, 12, 3);
    t.finish('defeat');
    const text = formatReport(t.report());
    expect(text).toContain('#### Waves');
    expect(text).toContain('#### Hits taken by attack');
    for (const h of ['#### Rooms', '#### Loot', '#### Inventory', '#### Saves', '#### Prompt']) expect(text).not.toContain(h);
  });

  it('the bake probe report (Device tests → Recent reports)', () => {
    const p = { rows: [{ label: 'chamber 1.5', res: 1.5, medianMs: 120.4, maxMs: 130 }, { label: 'chunk 1.0', res: 1, medianMs: 3.2, maxMs: 4 }], peakRtMB: 31.5, capped: true };
    const text = probeReportText(p, 'abc1234', 1_700_000_000_000);
    expect(text).toContain('dungeon bake probe — build abc1234');
    expect(text).toContain('| chamber 1.5 | 1.5 | 120.4 | 130.0 |');
    expect(text).toContain('the cap stopped the probe early');
    expect(probeLine(p)).toContain('CAPPED at 32 MB');
  });
});
