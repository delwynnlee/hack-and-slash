/**
 * The shell's expedition routes (src/app/session/expeditionRoutes.ts; stream F; M2_PLAN §1.1 #7, SPEC §7.2, R18, R21).
 * Game.ts spreads `expeditionCallbacks(...)` into its UiCallbacks and asks `courtyardAbandonsExpedition` before a
 * courtyard start, so these tests drive the shell's own decisions (Game itself needs a GPU; the last case pins the
 * wiring as a source check).
 *  - With `ossuary` not enabled on the device every expedition entry point is inert (Chapel, Descend, Continue, Rest,
 *    the stairs, Leave it?, the floor map); pause → Abandon of any other run returns to the title.
 *  - With it enabled: Descend honours `?descent`, Rest goes through the expedition (or opens the Chapel from the
 *    results), Abandon ends the expedition then opens the Chapel — except when the gate's results show instead.
 *  - R18: a courtyard start abandons only a VALIDATED saved expedition (ProfileView.expedition), never a stale one.
 *  - E's armed Descend (R21): a new expedition ends the saved one ('abandoned', its ground lost) BEFORE C's
 *    beginExpedition, whose fallback would otherwise rescue that ground into `recovered`.
 */
import { describe, expect, it } from 'vitest';
import { createProfileService } from '../src/app/profile/ProfileService';
import { FEATURES, Features } from '../src/app/features';
import { expeditionOps } from '../src/app/session/expeditionOps';
import {
  abandonSavedExpedition, courtyardAbandonsExpedition, expeditionCallbacks, type ExpeditionControls, type ExpeditionRouteHost,
} from '../src/app/session/expeditionRoutes';
import { dungeonVersions } from '../src/sim/dungeon/generate';
import type { ExpeditionResumeView } from '../src/meta/types';
import { MemoryStorage } from '../src/persist/storage';
import { sampleItems } from './fixtures/items/sample';
import { fs, path, REPO_ROOT } from './helpers/node';

function fakeExpedition(abandonResult: 'abandoned' | 'results' = 'abandoned') {
  const calls: string[] = [];
  const e: ExpeditionControls = {
    abandon: () => { calls.push('abandon'); return abandonResult; },
    rest: () => { calls.push('rest'); },
    stairsDescend: () => { calls.push('stairsDescend'); },
    leaveIt: (c) => { calls.push(`leaveIt:${c}`); },
    floorMap: () => { calls.push('floorMap'); return { floorName: 'x' } as never; },
  };
  return { e, calls };
}

function host(o: { ossuary: boolean; expedition?: ExpeditionControls | null; descent?: number }) {
  const calls: string[] = [];
  const h: ExpeditionRouteHost = {
    ossuaryEnabled: () => o.ossuary,
    expedition: () => o.expedition ?? null,
    enterChapel: (opts) => { calls.push(`enterChapel:${JSON.stringify(opts ?? {})}`); },
    startExpedition: (start) => { calls.push(`start:${JSON.stringify(start)}`); },
    debugDescent: () => o.descent,
    quitToTitle: () => { calls.push('quitToTitle'); },
  };
  return { h, calls };
}

describe('expedition routes while `ossuary` is not enabled (M2_PLAN §1.1 #7: nothing new is reachable)', () => {
  it('Chapel, Descend, Continue, Rest, the stairs, Leave it? and the floor map are inert (no expedition can exist)', () => {
    const { h, calls } = host({ ossuary: false });
    const cb = expeditionCallbacks(h);
    cb.onEnterChapel();
    cb.onDescend(2);
    cb.onContinueExpedition();
    cb.onRest();
    cb.onStairsDescend();
    cb.onLeaveIt('goBack');
    expect(cb.getFloorMap()).toBeNull();
    expect(calls).toEqual([]);
  });

  it('an expedition started before the preview was switched off keeps its controls (the stairs never strand it)', () => {
    const x = fakeExpedition();
    const { h, calls } = host({ ossuary: false, expedition: x.e });
    const cb = expeditionCallbacks(h);
    cb.onStairsDescend();
    cb.onLeaveIt('goBack');
    cb.onRest();
    expect(cb.getFloorMap()).toEqual({ floorName: 'x' });
    cb.onAbandonExpedition();
    expect(x.calls).toEqual(['stairsDescend', 'leaveIt:goBack', 'rest', 'floorMap', 'abandon']);
    // New entries stay closed.
    cb.onDescend(1);
    cb.onContinueExpedition();
    cb.onEnterChapel();
    expect(calls).toEqual(['enterChapel:{}']);   // only Abandon's Chapel (the expedition it ended)
  });

  it('pause → Abandon returns to the title (the M1 / courtyard behaviour)', () => {
    const { h, calls } = host({ ossuary: false });
    expeditionCallbacks(h).onAbandonExpedition();
    expect(calls).toEqual(['quitToTitle']);
  });

  it('a `preview` flag without this device\'s opt-in keeps them inert; the opt-in takes effect at the next tap', () => {
    const f = new Features({ ...FEATURES, ossuary: 'preview' }, new MemoryStorage(), false);
    const { h, calls } = host({ ossuary: true });
    const cb = expeditionCallbacks({ ...h, ossuaryEnabled: () => f.enabled('ossuary') });
    cb.onEnterChapel();
    cb.onDescend(1);
    cb.onContinueExpedition();
    cb.onRest();
    expect(calls).toEqual([]);
    f.setPreview('ossuary', true);
    cb.onDescend(1);
    expect(calls).toEqual(['start:{"kind":"new","descent":1}']);
  });
});

describe('expedition routes while `ossuary` is enabled', () => {
  it('title → Chapel; Descend (with ?descent); Continue', () => {
    const { h, calls } = host({ ossuary: true, descent: 4 });
    const cb = expeditionCallbacks(h);
    cb.onEnterChapel();
    cb.onDescend(2);
    cb.onContinueExpedition();
    expect(calls).toEqual(['enterChapel:{}', 'start:{"kind":"new","descent":4}', 'start:{"kind":"continue"}']);
    const plain = host({ ossuary: true });
    expeditionCallbacks(plain.h).onDescend(2);
    expect(plain.calls).toEqual(['start:{"kind":"new","descent":2}']);
  });

  it('Rest: through the running expedition (the stairs), else the Chapel with the Forge highlighted (results → Rest)', () => {
    const x = fakeExpedition();
    const a = host({ ossuary: true, expedition: x.e });
    expeditionCallbacks(a.h).onRest();
    expect(x.calls).toEqual(['rest']);
    expect(a.calls).toEqual([]);
    const b = host({ ossuary: true });
    expeditionCallbacks(b.h).onRest();
    expect(b.calls).toEqual(['enterChapel:{"highlightForge":true}']);
  });

  it('the stairs, Leave it? and the floor map act on the running expedition', () => {
    const x = fakeExpedition();
    const cb = expeditionCallbacks(host({ ossuary: true, expedition: x.e }).h);
    cb.onStairsDescend();
    cb.onLeaveIt('leave');
    expect(cb.getFloorMap()).toEqual({ floorName: 'x' });
    expect(x.calls).toEqual(['stairsDescend', 'leaveIt:leave', 'floorMap']);
  });

  it('pause → Abandon (R21): the expedition ends, then the Chapel opens; no expedition: the title', () => {
    const x = fakeExpedition();
    const a = host({ ossuary: true, expedition: x.e });
    expeditionCallbacks(a.h).onAbandonExpedition();
    expect(x.calls).toEqual(['abandon']);
    expect(a.calls).toEqual(['enterChapel:{}']);
    const b = host({ ossuary: true });
    expeditionCallbacks(b.h).onAbandonExpedition();
    expect(b.calls).toEqual(['quitToTitle']);
  });

  it('regression: Abandon during the gate banner shows the gate results; the Chapel does not cover them', () => {
    const x = fakeExpedition('results');
    const { h, calls } = host({ ossuary: true, expedition: x.e });
    expeditionCallbacks(h).onAbandonExpedition();
    expect(x.calls).toEqual(['abandon']);
    expect(calls).toEqual([]);
  });
});

describe('R18: a courtyard start abandons only a validated saved expedition', () => {
  const view: ExpeditionResumeView = {
    descent: 1, floor: 2, floors: 3, chamber: 6, roomsCleared: 4, roomsTotal: 13, areaLevel: 3, atFloorEntry: false, shifted: false, presentation: 'chamber',
  };

  it('the decision', () => {
    expect(courtyardAbandonsExpedition(true, { expedition: view })).toBe(true);
    expect(courtyardAbandonsExpedition(false, { expedition: view })).toBe(false);   // ossuary hidden: it only goes stale
    expect(courtyardAbandonsExpedition(true, { expedition: null })).toBe(false);    // none, or a stale one (C's view)
    expect(courtyardAbandonsExpedition(true, {})).toBe(false);                      // a view without the member
    expect(courtyardAbandonsExpedition(true, null)).toBe(false);
  });

  it('regression: a stored RunDoc made stale by a courtyard run is left for the rescue, not abandoned', () => {
    // Before the fix the shell abandoned `ops.saved()` (the stored doc as loaded, unvalidated): a stale RunDoc's ground
    // was lost instead of moving to `recovered`, and a bogus abandoned expedition was recorded.
    const profile = createProfileService({ mode: 'normal', storage: new MemoryStorage(), now: () => 0, clock: () => 0, seed: () => 5 });
    profile.load();
    const ops = expeditionOps(profile);
    ops.begin(1, dungeonVersions(), { runSeed: 7 });
    profile.beginRun('courtyard');   // ossuary hidden meanwhile: the run advance makes the saved doc stale
    expect(ops.saved()).not.toBeNull();
    const v = profile.view();
    // C's view validates (a stale doc is no expedition); the Inc 1 service has no such member (absent = none).
    expect(v.expedition ?? null).toBeNull();
    expect(courtyardAbandonsExpedition(true, v)).toBe(false);
  });

  it('Game.ts uses the routes and ends a saved expedition before either new run (source check: Game needs a GPU)', () => {
    const src = fs.readFileSync(path.join(REPO_ROOT, 'src/app/Game.ts'), 'utf8');
    expect(src).toContain('...expeditionCallbacks({');
    expect(src).not.toMatch(/onDescend: \(/);
    const call = "abandonSavedExpedition(this.features.enabled('ossuary'), this.profileViewForUi(), this.ops());";
    const body = (name: string): string => src.slice(src.indexOf(`private ${name}(`), src.indexOf('\n  }\n', src.indexOf(`private ${name}(`)));
    const courtyard = body('startCourtyardRun');
    expect(courtyard.indexOf(call)).toBeGreaterThan(0);
    expect(courtyard.indexOf(call)).toBeLessThan(courtyard.indexOf('new CourtyardSession('));
    const descend = body('startExpedition');
    expect(descend).toContain(`if (start.kind === 'new') ${call}`);
    expect(descend.indexOf(call)).toBeLessThan(descend.indexOf('new ExpeditionSession('));
  });
});

describe('title → Descend into the Ossuary: onEnterChapel loads (or creates) the hero synchronously, before E reads the view', () => {
  it('Game.enterChapel loads the profile before showChapel; getProfileView loads it whenever `ossuary` is on (source check)', () => {
    const src = fs.readFileSync(path.join(REPO_ROOT, 'src/app/Game.ts'), 'utf8');
    const body = (name: string): string => src.slice(src.indexOf(`private ${name}(`), src.indexOf('\n  }\n', src.indexOf(`private ${name}(`)));
    const chapel = body('enterChapel');
    expect(chapel.indexOf('this.ensureProfile();')).toBeGreaterThan(0);
    expect(chapel.indexOf('this.ensureProfile();')).toBeLessThan(chapel.indexOf('this.ui.showChapel(opts);'));
    const view = body('profileViewForUi');
    expect(view).toMatch(/if \(this\.features\.enabled\('ossuary'\)\) \{\s*this\.ensureProfile\(\);\s*return this\.profile\.view\(\);/);
    expect(src).toContain('getProfileView: () => this.profileViewForUi(),');
  });

  it('C\'s load is synchronous and creates the hero on first entry: the view has it at once (no run started)', () => {
    const profile = createProfileService({ mode: 'normal', storage: new MemoryStorage(), now: () => 0, clock: () => 0, seed: () => 5 });
    const report = profile.load();
    expect(report.source).toBe('new');
    expect(profile.view().heroId).toBe(report.heroId);
    expect(profile.view().expedition ?? null).toBeNull();
  });
});

describe('E\'s armed Descend while an expedition is saved (R21): the saved one ends before the new one begins', () => {
  function saved() {
    const profile = createProfileService({ mode: 'normal', storage: new MemoryStorage(), now: () => 0, clock: () => 0, seed: () => 5 });
    profile.load();
    const ops = expeditionOps(profile);
    const first = ops.begin(1, dungeonVersions(), { runSeed: 7 });
    const item = { ...sampleItems().find((i) => i.rarity === 'rare')!, uid: 'left-on-floor-1' };
    ops.checkpoint({ ...first.doc, ground: [{ item, x: 5.5, y: 5.5, roomId: first.doc.current.roomId }] }, 'menu');
    return { profile, ops, item };
  }

  it('abandonSavedExpedition: endExpedition(\'abandoned\') first — the old ground is lost, nothing is rescued', () => {
    const { profile, ops, item } = saved();
    expect(profile.view().expedition).not.toBeNull();
    expect(abandonSavedExpedition(true, profile.view(), ops)).toBe(true);
    expect(ops.saved()).toBeNull();
    expect(profile.view().lastExpedition).toMatchObject({ end: 'abandoned', descent: 1 });
    // Nothing saved any more: a second call ends nothing.
    expect(abandonSavedExpedition(true, profile.view(), ops)).toBe(false);
    const next = ops.begin(2, dungeonVersions(), { runSeed: 9 });
    expect(next.rescue).toBeUndefined();
    expect(next.run).toBe(2);
    expect(profile.view().recovered.some((i) => i.uid === item.uid)).toBe(false);
    // `ossuary` hidden: nothing is ended (the checkpoint only goes stale, R18 / R19).
    const b = saved();
    expect(abandonSavedExpedition(false, b.profile.view(), b.ops)).toBe(false);
    expect(b.ops.saved()).not.toBeNull();
  });

  it('without it C\'s beginExpedition would take its fallback and rescue the confirmed-abandoned ground (why the shell calls it)', () => {
    const { profile, ops, item } = saved();
    const next = ops.begin(2, dungeonVersions(), { runSeed: 9 });
    expect(next.rescue).toEqual({ rescued: 1, lost: 0 });
    expect(profile.view().recovered.some((i) => i.uid === item.uid)).toBe(true);
  });
});
