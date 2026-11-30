/**
 * Menu flows (SPEC §1.1, §1.4, §7.2, §7.11; R18, R21; review fix after E5): the pure routing the UiManager delegates to
 * (`ui/expedition/flows.ts MenuFlows`), driven with a recording host — which shell callback runs, in which order
 * against the screen switches, and with which Descent:
 *  - results → Again after an expedition re-enters the Descent JUST FINISHED, clamped into the hero's unlocked range
 *    (regression: it read Settings.lastDescent, which the Chapel's picker used to write on every pick, so finishing
 *    Descent I after looking at Descent II sent Again into Descent II);
 *  - results → Rest: onQuit, then the Chapel with the Forge highlighted (expedition; courtyard while `ossuary` is on),
 *    else the title; pause → Abandon: the Chapel for an expedition (R21), the title otherwise;
 *  - the stairs: Go back / Leave it / Descend / Rest each log their NavigationLog first, and menus are hidden BEFORE
 *    onLeaveIt('goBack') / onStairsDescend; Rest opens the Chapel AFTER onRest;
 *  - title → Descend into the Ossuary: onEnterChapel before the Chapel reads the view;
 *  - Settings.lastDescent is written on Descend only (the ChapelHost has no per-pick write);
 *  - R18: the title's courtyard card needs a second press only while `ossuary` is on and an expedition is saved; the
 *    hero chip (SPEC §7.2) sits on the Descend card while `ossuary` is on.
 */
import { describe, expect, it } from 'vitest';
import type { Settings } from '../src/app/contracts';
import { againDescent, clampDescent, courtyardNeedsConfirm, MenuFlows, restTarget, type FlowCallbacks, type FlowUi } from '../src/ui/expedition/flows';
import type { ChapelHost } from '../src/ui/screens/ChapelScreen';
import { COURTYARD_ARMED, heroChipHome } from '../src/ui/screens/TitleScreen';
import type { RunSummary, UiMetric } from '../src/ui/types';
import { expeditionRunSummary, sampleStairsSummary } from './fixtures/expeditionUi';
import { fs, path, REPO_ROOT } from './helpers/node';

interface Rig {
  flows: MenuFlows;
  log: string[];
  metrics: UiMetric[];
  settings: { lastDescent: number; lastMode: Settings['lastMode'] };
}

function rig(o: { lastDescent?: number; unlocked?: number; ossuary?: boolean; lastMode?: Settings['lastMode'] } = {}): Rig {
  const log: string[] = [];
  const metrics: UiMetric[] = [];
  const settings = { lastDescent: o.lastDescent ?? 1, lastMode: o.lastMode ?? ('ossuary' as Settings['lastMode']) };
  const ui: FlowUi = {
    hideMenus: () => log.push('ui.hideMenus'),
    resetHud: () => log.push('ui.resetHud'),
    showTitle: () => log.push('ui.showTitle'),
    showChapel: (opts) => log.push(`ui.showChapel ${JSON.stringify(opts)}`),
    writeSettings: (patch) => { Object.assign(settings, patch); log.push(`ui.writeSettings ${JSON.stringify(patch)}`); },
    lastMode: () => settings.lastMode,
    lastDescent: () => settings.lastDescent,
    requestPersist: () => { /* not part of the order under test */ },
    ossuaryEnabled: () => o.ossuary ?? true,
    unlockedDescents: () => o.unlocked ?? 5,
    playSec: () => 123,
  };
  const cb: FlowCallbacks = {
    onEnterCourtyard: () => log.push('onEnterCourtyard'),
    onEnterChapel: () => log.push('onEnterChapel'),
    onDescend: (d) => log.push(`onDescend ${d}`),
    onContinueExpedition: () => log.push('onContinueExpedition'),
    onRest: () => log.push('onRest'),
    onAbandonExpedition: () => log.push('onAbandonExpedition'),
    onQuit: () => log.push('onQuit'),
    onStairsDescend: () => log.push('onStairsDescend'),
    onLeaveIt: (c) => log.push(`onLeaveIt ${c}`),
    onLeaveChapel: () => log.push('onLeaveChapel'),
    onUiMetric: (ev) => {
      metrics.push(ev);
      log.push(ev.kind === 'navigation' ? `metric navigation ${ev.choice.choice}` : `metric ${ev.kind}`);
    },
  };
  return { flows: new MenuFlows(ui, cb), log, metrics, settings };
}

const withDescent = (s: RunSummary, descent: number): RunSummary => ({ ...s, expedition: { ...s.expedition!, descent } });
const courtyardSummary = (): RunSummary => ({ ...expeditionRunSummary('abandoned'), kind: 'courtyard', expedition: undefined });

describe('results → Again (R21: a new expedition into the SAME Descent)', () => {
  it('regression: Descent I finished while Settings.lastDescent reads II (a later pick, another hero) → Descent I', () => {
    const r = rig({ lastDescent: 2, unlocked: 2 });
    r.flows.resultsShown(expeditionRunSummary('gate'));
    r.flows.resultsAgain();
    expect(r.log).toEqual([
      'ui.writeSettings {"lastDescent":1,"lastMode":"ossuary"}', 'ui.resetHud', 'ui.hideMenus', 'onDescend 1',
    ]);
    expect(r.settings.lastDescent).toBe(1);
    expect(r.flows.runKind).toBe('expedition');
  });

  it('the finished Descent is clamped into the hero\'s unlocked range (the key is device-wide, progress per hero)', () => {
    const r = rig({ lastDescent: 5, unlocked: 2 });
    r.flows.resultsShown(withDescent(expeditionRunSummary('abandoned'), 3));
    r.flows.resultsAgain();
    expect(r.log.at(-1)).toBe('onDescend 2');
    expect(againDescent(4, 1, 5)).toBe(4);
    expect(againDescent(4, 1, 3)).toBe(3);
    // A summary without the expedition block falls back to the last Descent descended into, clamped too.
    expect(againDescent(null, 5, 2)).toBe(2);
    expect(againDescent(undefined, Number.NaN, 2)).toBe(1);
    expect([clampDescent(0, 3), clampDescent(2.7, 3), clampDescent(9, 9), clampDescent(1, Number.NaN)]).toEqual([1, 2, 5, 1]);
  });

  it('a later results screen replaces the remembered Descent; after a courtyard run Again is a courtyard run', () => {
    const r = rig({ lastDescent: 1 });
    r.flows.resultsShown(withDescent(expeditionRunSummary('gate'), 3));
    r.flows.resultsShown(courtyardSummary());
    r.flows.resultsAgain();
    expect(r.log).toEqual(['ui.writeSettings {"lastMode":"courtyard"}', 'ui.resetHud', 'ui.hideMenus', 'onEnterCourtyard']);
    expect(r.flows.runKind).toBe('courtyard');
  });
});

describe('results → Rest and pause → Abandon (R21)', () => {
  it('expedition Rest: onQuit, then the Chapel with the Forge highlighted', () => {
    const r = rig();
    r.flows.resultsShown(expeditionRunSummary('gate'));
    r.flows.resultsRest();
    expect(r.log).toEqual(['onQuit', 'ui.resetHud', 'ui.showChapel {"highlightForge":true}']);
  });

  it('courtyard Rest: the Chapel while `ossuary` is enabled, the title otherwise', () => {
    const on = rig({ ossuary: true });
    on.flows.resultsShown(courtyardSummary());
    on.flows.resultsRest();
    expect(on.log).toEqual(['onQuit', 'ui.resetHud', 'ui.showChapel {"highlightForge":true}']);
    const off = rig({ ossuary: false });
    off.flows.resultsShown(courtyardSummary());
    off.flows.resultsRest();
    expect(off.log).toEqual(['onQuit', 'ui.resetHud', 'ui.showTitle']);
    expect([restTarget('expedition', false), restTarget('courtyard', true), restTarget('courtyard', false), restTarget('lab', true)])
      .toEqual(['chapel', 'chapel', 'title', 'title']);
  });

  it('Abandon during the floor-3 gate\'s results banner: the shell shows the results; the UiManager keeps the Chapel off them', () => {
    // F's onAbandonExpedition answers an expedition that already ended at the gate with its results (shown inside the
    // callback, ExpeditionSession.abandon() → 'results'); MenuFlows then asks for the Chapel as for any expedition Abandon.
    const r = rig();
    r.flows.runKind = 'expedition';
    const cb = (r.flows as unknown as { cb: FlowCallbacks }).cb;
    cb.onAbandonExpedition = () => { r.log.push('onAbandonExpedition'); r.flows.resultsShown(expeditionRunSummary('gate')); r.log.push('ui.showResults'); };
    r.flows.abandon();
    expect(r.log).toEqual(['onAbandonExpedition', 'ui.showResults', 'ui.resetHud', 'ui.showChapel {}']);
    // So the UiManager (DOM-bound: source check) drops that Chapel when results opened during the Abandon: pause →
    // Abandon goes through abandonRun, which marks the results count; FlowUi.showChapel compares; showResults counts.
    const src = fs.readFileSync(path.join(REPO_ROOT, 'src/ui/UiManager.ts'), 'utf8');
    expect(src).toContain('abandon: () => this.abandonRun(),');
    expect(src).toContain('showChapel: (opts) => { if (this.abandonMark === null || this.abandonMark === this.resultsOpened) this.showChapel(opts); },');
    expect(src).toMatch(/showResults\(summary: RunSummary\): void \{\s*this\.resultsOpened\+\+;/);
    expect(src).toMatch(/private abandonRun\(\): void \{\s*this\.abandonMark = this\.resultsOpened;\s*try \{\s*this\.flows\.abandon\(\);\s*\} finally \{\s*this\.abandonMark = null;/);
  });

  it('Abandon in an expedition lands on the Chapel; in the courtyard on the title', () => {
    const r = rig();
    r.flows.runKind = 'expedition';
    r.flows.abandon();
    expect(r.log).toEqual(['onAbandonExpedition', 'ui.resetHud', 'ui.showChapel {}']);
    const c = rig();
    c.flows.runKind = 'courtyard';
    c.flows.abandon();
    expect(c.log).toEqual(['onAbandonExpedition', 'ui.resetHud', 'ui.showTitle']);
  });
});

describe('the stairs (SPEC §1.4, §7.2): NavigationLog first, then the screens, then the shell', () => {
  const s = sampleStairsSummary({ leftBehind: 2 });

  it('Go back hides the menus BEFORE onLeaveIt("goBack"); Leave it only logs and tells the shell', () => {
    const r = rig();
    r.flows.stairsGoBack(s);
    expect(r.log).toEqual(['metric navigation goBack', 'ui.hideMenus', 'onLeaveIt goBack']);
    const l = rig();
    l.flows.stairsLeaveIt(s);
    expect(l.log).toEqual(['metric navigation leaveIt', 'onLeaveIt leave']);
    expect(l.metrics[0]).toEqual({ kind: 'navigation', choice: { at: 123, choice: 'leaveIt', detail: `d${s.descent} f${s.floor} ${Math.round(s.timeSec)}s left 2` } });
  });

  it('Descend hides the menus before onStairsDescend; Rest opens the Chapel (Forge highlighted) after onRest', () => {
    const d = rig();
    d.flows.stairsDescend(s);
    expect(d.log).toEqual(['metric navigation stairsDescend', 'ui.hideMenus', 'onStairsDescend']);
    const r = rig();
    r.flows.stairsRest(s);
    expect(r.log).toEqual(['metric navigation stairsRest', 'onRest', 'ui.showChapel {"highlightForge":true}']);
    // Navigation is never a C7 decision.
    expect([...d.metrics, ...r.metrics].every((m) => m.kind === 'navigation')).toBe(true);
  });
});

describe('title and Chapel', () => {
  it('title → Descend into the Ossuary: the shell loads the hero first, then the Chapel opens', () => {
    const r = rig();
    r.flows.openChapelFromTitle();
    expect(r.log).toEqual(['onEnterChapel', 'ui.showChapel {}']);
  });

  it('Descend writes Settings.lastDescent (and lastMode) before onDescend; Continue writes no Descent', () => {
    const r = rig({ lastDescent: 1, lastMode: 'courtyard' });
    r.flows.descend(3);
    expect(r.log).toEqual(['ui.writeSettings {"lastDescent":3,"lastMode":"ossuary"}', 'ui.resetHud', 'ui.hideMenus', 'onDescend 3']);
    const c = rig({ lastDescent: 2, lastMode: 'courtyard' });
    c.flows.continueExpedition();
    expect(c.log).toEqual(['ui.writeSettings {"lastMode":"ossuary"}', 'ui.resetHud', 'ui.hideMenus', 'onContinueExpedition']);
    expect(c.settings.lastDescent).toBe(2);
    expect(c.flows.runKind).toBe('expedition');
  });

  it('Chapel → Title: onLeaveChapel, then the title; quitting a run: onQuit, then the title', () => {
    const r = rig();
    r.flows.leaveChapel();
    r.flows.leaveRun();
    expect(r.log).toEqual(['onLeaveChapel', 'ui.showTitle', 'onQuit', 'ui.resetHud', 'ui.showTitle']);
  });

  it('the picker never persists a pick: the ChapelHost has no per-pick settings write (lastDescent is written on Descend)', () => {
    type HasPick = 'pick' extends keyof ChapelHost ? true : false;
    const hasPick: HasPick = false;
    expect(hasPick).toBe(false);
  });
});

describe('R18: the title\'s courtyard card while an expedition is saved', () => {
  it('arms only while `ossuary` is enabled AND an expedition is saved; the armed copy names the cost', () => {
    expect(courtyardNeedsConfirm(true, true)).toBe(true);
    expect(courtyardNeedsConfirm(true, false)).toBe(false);
    expect(courtyardNeedsConfirm(false, true)).toBe(false);
    expect(courtyardNeedsConfirm(false, false)).toBe(false);
    expect(COURTYARD_ARMED).toEqual({ label: 'Abandon expedition?', sub: 'Tap again: your saved expedition ends' });
  });

  it('SPEC §7.2: the hero chip sits on the primary card (the Descend card while `ossuary` is on, else the courtyard card)', () => {
    expect(heroChipHome(true)).toBe('descend');
    expect(heroChipHome(false)).toBe('spoils');
  });

  it('the confirm starts the courtyard through onEnterCourtyard (the shell abandons the expedition first, R18)', () => {
    const r = rig({ lastMode: 'ossuary' });
    r.flows.enterCourtyard();
    expect(r.log).toEqual(['ui.writeSettings {"lastMode":"courtyard"}', 'ui.resetHud', 'ui.hideMenus', 'onEnterCourtyard']);
  });
});
