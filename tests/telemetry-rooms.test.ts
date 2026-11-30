/**
 * Report v3 expedition rooms (SPEC §9 "#### Rooms | floor | room | role | template | clear s | kills | dmg taken | flasks |
 * drops C/M/R/L | swap ms | bake ms | RT MB |" and the Ossuary **Run** line; M2_PLAN §3.8 F "telemetry-rooms"). DOM-free:
 * M2Telemetry in expedition mode driven by hand-made worlds, then a RunTelemetry report formatted end to end.
 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../src/app/contracts';
import { formatReport, reportTitle } from '../src/app/telemetry/report';
import { M2Telemetry, type M2World } from '../src/app/telemetry/m2';
import { RunTelemetry } from '../src/app/telemetry/RunTelemetry';
import type { FxEvent } from '../src/sim/types';

interface FakeWorld extends M2World {
  time: number;
  director: { phase: string; wave: number; dungeon: { roomsCleared: number; roomsTotal: number } };
  stats: { kills: number; damageTaken: number; potionsUsed: number };
}

function world(cleared = 0): FakeWorld {
  const w: FakeWorld = {
    time: 0,
    director: { phase: 'intermission', wave: 0, dungeon: { roomsCleared: cleared, roomsTotal: 13 } },
    stats: { kills: 0, damageTaken: 0, potionsUsed: 0 },
    player: () => ({ player: { stats: w.stats } }),
  };
  return w;
}

const visit = (roomId: number, role: string, o: Partial<{ floor: number; swapMs: number; bakeMs: number; rtMB: number | null }> = {}) => ({
  floor: o.floor ?? 1, roomId, role, template: `oss.${role}.a`, swapMs: o.swapMs ?? 0, bakeMs: o.bakeMs ?? 0, rtMB: o.rtMB ?? null,
});

const drop = (rarity: 'common' | 'magic' | 'rare'): FxEvent => ({ type: 'loot', phase: 'drop', gid: 1, uid: 'u', rarity, veiled: false, pos: { x: 0, y: 0 } });

describe('M2Telemetry expedition rooms (one row per visit)', () => {
  it('a combat chamber: clear time from the fight start, kills / damage / flasks / drops of the visit, swap / bake / RT', () => {
    const m = new M2Telemetry('expedition', 2, 1, false);
    m.setExpedition({ descent: 1, floors: 3, presentation: 'chamber', resumed: null });
    const a = world();
    m.enterRoom(a, visit(4, 'entry', { swapMs: 12, bakeMs: 120, rtMB: 9.4 }));
    a.time = 5;
    m.observe(a);
    // Next chamber (a new world, hero counters from zero again).
    const b = world();
    m.enterRoom(b, visit(5, 'combat', { swapMs: 210, bakeMs: 198, rtMB: 18.2 }));
    b.time = 1.0;
    b.director.phase = 'fighting';
    m.observe(b);
    m.handleFx([drop('magic'), drop('common')], 1);
    b.time = 31.4;
    b.stats.kills = 6;
    b.stats.damageTaken = 140.4;
    b.stats.potionsUsed = 1;
    b.director.phase = 'intermission';
    b.director.dungeon.roomsCleared = 1;
    m.observe(b);
    b.stats.kills = 7;   // a straggler after the clear still counts for this visit
    m.enterRoom(world(1), visit(6, 'transit'));
    const r = m.report();
    expect(r.rooms.map((x) => [x.roomId, x.role, x.result, x.clearSec])).toEqual([[4, 'entry', 'left', null], [5, 'combat', 'cleared', 30.4], [6, 'transit', 'open', null]]);
    expect(r.rooms[1]).toMatchObject({ floor: 1, template: 'oss.combat.a', kills: 7, damageTaken: 140, flasks: 1, drops: { common: 1, magic: 1, rare: 0, legendary: 0 }, swapMs: 210, bakeMs: 198, rtMB: 18.2 });
    expect(r.expedition).toMatchObject({ descent: 1, floors: 3, presentation: 'chamber', resumed: null, resumeMs: null, floor: 1, roomsCleared: 1, roomsTotal: 13 });
  });

  it('a room without an encounter clears on entry (clear s from the entry); a death closes the row as died', () => {
    const m = new M2Telemetry('expedition', 2, 1, false);
    m.setExpedition({ descent: 2, floors: 3, presentation: 'chamber', resumed: { kind: 'exact', chamber: 6 } });
    m.noteResume(1432.6);
    const a = world(3);
    a.time = 0;
    m.enterRoom(a, visit(8, 'treasure'));
    a.time = 0.5;
    a.director.dungeon.roomsCleared = 4;
    m.observe(a);
    const b = world(4);
    m.enterRoom(b, visit(9, 'elite'));
    b.director.phase = 'fighting';
    b.time = 2;
    m.observe(b);
    b.director.phase = 'defeat';
    b.stats.kills = 2;
    m.observe(b);
    const r = m.report();
    expect(r.rooms.map((x) => [x.result, x.clearSec, x.kills])).toEqual([['cleared', 0.5, 0], ['died', null, 2]]);
    expect(r.expedition).toMatchObject({ resumed: { kind: 'exact', chamber: 6 }, resumeMs: 1432.6 });
  });

  it('the floor view opens rows on room changes inside one world (base counters move with the hero)', () => {
    const m = new M2Telemetry('expedition', 2, 1, false);
    m.setExpedition({ descent: 1, floors: 3, presentation: 'floor', resumed: null });
    const w = world();
    m.enterRoom(w, visit(1, 'entry'));
    w.stats.kills = 3;
    m.enterRoom(w, visit(2, 'combat'));
    w.stats.kills = 8;
    m.finish(w);
    const r = m.report();
    expect(r.rooms.map((x) => [x.roomId, x.kills, x.result])).toEqual([[1, 3, 'left'], [2, 5, 'left']]);
  });

  it('keeps at most 64 rows', () => {
    const m = new M2Telemetry('expedition', 2, 1, false);
    m.setExpedition({ descent: 1, floors: 3, presentation: 'chamber', resumed: null });
    for (let i = 0; i < 80; i++) m.enterRoom(world(), visit(i, 'transit'));
    expect(m.report().rooms).toHaveLength(64);
  });
});

describe('C7 per floor (SPEC §9 "floors with a decision")', () => {
  it('each decision belongs to the floor whose play time holds it', () => {
    let play = 0;
    const m = new M2Telemetry('expedition', 2, 1, false);
    m.setSources({ playSec: () => play });
    m.setExpedition({ descent: 1, floors: 3, presentation: 'chamber', resumed: null });
    m.enterRoom(world(), visit(0, 'entry', { floor: 1 }));
    const decision = (at: number) => m.uiMetric({ kind: 'decision', decision: { at, text: 'x', strikeDelta: 0.02, toughnessDelta: -0.02, kind: 'mixed' } as never });
    decision(30);
    decision(200);
    play = 300;
    m.enterRoom(world(), visit(5, 'combat', { floor: 1 }));   // same floor: no new boundary
    play = 320;
    m.enterRoom(world(), visit(0, 'entry', { floor: 2 }));
    play = 700;
    m.enterRoom(world(), visit(0, 'entry', { floor: 3 }));
    decision(710);
    const r = m.report();
    expect(r.expedition?.floorDecisions).toEqual([{ floor: 1, decisions: 2 }, { floor: 2, decisions: 0 }, { floor: 3, decisions: 1 }]);
    const t = new RunTelemetry({
      kind: 'expedition', id: 'e', tier: 'hollow', seed: 1, build: 'test', startedAt: 0, settings: { ...DEFAULT_SETTINGS },
      device: { userAgent: 't', platform: 't', touchPoints: 0, standalone: false, orientation: 'landscape', dpr: 1, screen: '1x1', viewport: '1x1', cores: 1 } as never,
    }, { now: () => 0 });
    t.m2 = m;
    expect(formatReport(t.report())).toContain('C7  floors with a decision 2/3 (floor 1: 2 · floor 2: 0 · floor 3: 1) · decisions 3');
  });

  it('a competing-upgrades decision (SPEC §9 (b), QA Q12) counts for its floor like any other kind', () => {
    let play = 0;
    const m = new M2Telemetry('expedition', 2, 1, false);
    m.setSources({ playSec: () => play });
    m.setExpedition({ descent: 1, floors: 3, presentation: 'chamber', resumed: null });
    m.enterRoom(world(), visit(0, 'entry', { floor: 1 }));
    play = 300;
    m.enterRoom(world(), visit(0, 'entry', { floor: 2 }));
    m.uiMetric({ kind: 'decision', decision: {
      at: 360, kind: 'competing', action: 'equip', uid: 'a', otherUid: 'b', slot: 'helm', strikeDelta: 0.06, toughnessDelta: 0.01,
      text: 'equipped Magic A (ilvl 4) over Magic B (ilvl 4): two upgrades from Descent I, floor 2',
    } });
    const r = m.report();
    expect(r.expedition?.floorDecisions).toEqual([{ floor: 1, decisions: 0 }, { floor: 2, decisions: 1 }]);
    expect(r.decisions.map((d) => [d.kind, d.action])).toEqual([['competing', 'equip']]);
  });
});

describe('Report v3 for an expedition (SPEC §9 format)', () => {
  it('the Run line, the Rooms table with swap / bake / RT columns, and the list title', () => {
    const t = new RunTelemetry({
      kind: 'expedition', id: 'expedition-test', tier: 'hollow', seed: 7, build: 'test', startedAt: Date.UTC(2026, 11, 9, 18), settings: { ...DEFAULT_SETTINGS },
      device: { userAgent: 'test', platform: 'test', touchPoints: 5, standalone: true, orientation: 'landscape', dpr: 3, screen: '874x402', viewport: '874x402', cores: 6 } as never,
    }, { now: () => 0 });
    const m = new M2Telemetry('expedition', 3, 4, false);
    m.setExpedition({ descent: 1, floors: 3, presentation: 'chamber', resumed: { kind: 'exact', chamber: 6 } });
    m.noteResume(1400);
    m.setSources({ hero: () => ({ level: 4, xp: 812, xpToNext: 1200 }) });
    const w = world(6);
    m.enterRoom(w, visit(9, 'combat', { floor: 2, swapMs: 212, bakeMs: 198, rtMB: 23 }));
    w.director.phase = 'fighting';
    w.time = 1;
    m.observe(w);
    w.time = 40;
    w.director.dungeon.roomsCleared = 7;
    m.observe(w);
    t.m2 = m;
    const r = t.report();
    const text = formatReport(r);
    expect(text).toContain('**Run** Ossuary · Descent I · floor 2/3 · area 3 · rooms 7/13 · presentation chamber · hero Lv 4 (812/1200 xp)');
    expect(text).toContain('resumed: yes (exact, chamber 6, 1.4 s to playable)');
    expect(text).toContain('#### Rooms (one row per room visit)');
    expect(text).toContain('| floor | room | role | template | result | clear s | kills | dmg taken | flasks | drops C/M/R/L | swap ms | bake ms | RT MB |');
    expect(text).toContain('| 2 | 9 | combat | oss.combat.a | cleared | 39.0 | 0 | 0 | 0 | 0/0/0/0 | 212 | 198 | 23.0 |');
    expect(text).not.toContain('(courtyard: no floors)');
    expect(reportTitle(r)).toMatch(/^Ossuary · I · floor 2\/3 · in progress · 1 rooms cleared · Lv 4$/);
  });

  it('regression: the Run line carries the floor times (C7 evidence), the secrets and the game time; Saves the run doc', () => {
    // M2_PLAN §3.7 C7 "owner floor times from report v3", §3.9 "secret found"; SPEC §9 "hero 14.2 K · run 3.1 K".
    const t = new RunTelemetry({
      kind: 'expedition', id: 'expedition-test', tier: 'hollow', seed: 7, build: 'test', startedAt: 0, settings: { ...DEFAULT_SETTINGS },
      device: { userAgent: 'test', platform: 'test', touchPoints: 5, standalone: true, orientation: 'landscape', dpr: 3, screen: '874x402', viewport: '874x402', cores: 6 } as never,
    }, { now: () => 0 });
    const m = new M2Telemetry('expedition', 3, 4, false);
    m.setExpedition({ descent: 1, floors: 3, presentation: 'chamber', resumed: null });
    const saves = { autosaves: 9, writes: 20, failures: 0, maxWriteMs: 2.1, maxSpreadFrames: 3, heroChars: 14200, accountChars: 1200, suppressedDuplicates: 0, overBudget: 0, saveHealth: 'ok' as const };
    let runChars: number | undefined = 3100;
    m.setSources({
      expedition: () => ({ floorSec: [292.04, 310.33, 63], secretsFound: 1 }),
      saves: () => (runChars === undefined ? saves : { ...saves, runChars }),
    });
    m.enterRoom(world(), visit(0, 'entry', { floor: 3 }));
    t.m2 = m;
    const r = t.report();
    expect(r.m2?.expedition).toMatchObject({ floorSec: [292, 310.3, 63], secretsFound: 1 });
    const text = formatReport(r);
    expect(text).toContain('· game time 0:00 · wall');
    expect(text).toContain('· floor times 4:52 · 5:10 · 1:03 · secrets found 1 ·');
    expect(text).toContain('hero 14.2 K · run 3.1 K · account 1.2 K');
    runChars = undefined;
    expect(formatReport(t.report())).toContain('hero 14.2 K · run n/a · account 1.2 K');
    // A floor not reached in this expedition's statistics (a debug start on floor 3) prints as a dash.
    m.setSources({ expedition: () => ({ floorSec: [], secretsFound: 0 }) });
    expect(formatReport(t.report())).toContain('· floor times — · — · — · secrets found 0 ·');
  });

  it('without the expedition source the fields print n/a', () => {
    const m = new M2Telemetry('expedition', 3, 4, false);
    m.setExpedition({ descent: 1, floors: 3, presentation: 'chamber', resumed: null });
    m.enterRoom(world(), visit(0, 'entry'));
    expect(m.report().expedition).toMatchObject({ floorSec: null, secretsFound: null });
  });
});
