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
 */
import { describe, expect, it } from 'vitest';
import { createProfileService } from '../src/app/profile/ProfileService';
import { FEATURES, Features } from '../src/app/features';
import { expeditionOps } from '../src/app/session/expeditionOps';
import {
  courtyardAbandonsExpedition, expeditionCallbacks, type ExpeditionControls, type ExpeditionRouteHost,
} from '../src/app/session/expeditionRoutes';
import { dungeonVersions } from '../src/sim/dungeon/generate';
import type { ExpeditionResumeView } from '../src/meta/types';
import { MemoryStorage } from '../src/persist/storage';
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

  it('Game.ts uses the routes and the R18 decision (source check: Game needs a GPU)', () => {
    const src = fs.readFileSync(path.join(REPO_ROOT, 'src/app/Game.ts'), 'utf8');
    expect(src).toContain('...expeditionCallbacks({');
    expect(src).toContain("if (courtyardAbandonsExpedition(this.features.enabled('ossuary'), this.profileViewForUi()))");
    expect(src).not.toMatch(/onDescend: \(/);
  });
});
