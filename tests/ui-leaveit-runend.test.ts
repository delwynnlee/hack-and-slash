/**
 * Inc 3 "Leave it?" at floor 3's end (hand-off R5; lead decision, owner ruling 2026-12-01 item 5: the same rule as the
 * stairs). With `StairsSummary.runEnd` ('gate' | 'victory') the stairs screen shows ONLY "Leave it?": the words say that
 * leaving ends the expedition and the card names the ending; Leave → `onLeaveIt('leave')` once (the shell shows the
 * expedition results; the screen never moves on to a summary and locks its buttons until replaced); Go back →
 * `onLeaveIt('goBack')` with the menus hidden first. Checked on the pure model, the flows and the screen on a fake
 * document; the layout is the stairs' (`stairsLayout`): both buttons in the thumb column at 874 × 402 and 852 × 393, both
 * hands, ≥ 44 pt (re-asserted here for the run-end step).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Settings } from '../src/app/contracts';
import { VIGIL_BROKEN_TEXT } from '../src/content/dungeons/ossuary/boss';
import { SEALED_GATE_TEXT } from '../src/content/dungeons/ossuary/descents';
import { MenuFlows, type FlowCallbacks, type FlowUi } from '../src/ui/expedition/flows';
import { stairsControls, stairsLayout } from '../src/ui/expedition/layout';
import { leaveItModel, navDetail, RUN_END_LEAVE_TEXT, runEndLine, showStep, stairsSteps } from '../src/ui/expedition/stairs';
import { StairsScreen, type StairsHost } from '../src/ui/screens/StairsScreen';
import type { StairsSummary, UiMetric } from '../src/ui/types';
import { sampleStairsSummary } from './fixtures/expeditionUi';
import { fakeWindow, installFakeDocument, type FakeEl } from './helpers/fakeDom';

/** Floor 3's end with `n` Rare+ items left (names as F builds them: titles, "Veiled relic" for a veiled one). */
function runEnd(end: 'gate' | 'victory', left: { rarity: 'rare' | 'legendary' | 'mythic'; name: string }[]): StairsSummary {
  const s = sampleStairsSummary();
  return {
    ...s, floor: 3, floorName: 'The Ember Nave', runEnd: end,
    leftBehind: left.map((l, k) => ({ uid: `left${k}`, rarity: l.rarity, name: l.name, roomId: 4 + k })),
  };
}

describe('run-end "Leave it?" model', () => {
  it('only "Leave it?": no summary step after it (the shell shows the results)', () => {
    const s = runEnd('victory', [{ rarity: 'rare', name: 'Heater' }]);
    expect(stairsSteps(s)).toEqual(['leaveIt']);
    expect(showStep(null, s)).toBe('leaveIt');
    expect(showStep({ summary: s, step: 'leaveIt' }, s)).toBe('leaveIt');
    expect(stairsSteps(sampleStairsSummary({ leftBehind: 1 }))).toEqual(['leaveIt', 'summary']); // the stairs are unchanged
  });

  it('words: the item, and that leaving ends the expedition; the card names the ending', () => {
    const v = leaveItModel(runEnd('victory', [{ rarity: 'rare', name: 'Heater' }]));
    expect(v).toMatchObject({ question: 'Leave it?', text: 'A Rare Heater still lies on this floor.', ends: RUN_END_LEAVE_TEXT, back: 'Go back', leave: 'Leave it' });
    expect(leaveItModel(sampleStairsSummary({ leftBehind: 1 })).ends).toBeNull();
    expect(runEndLine({ runEnd: 'victory' })).toBe(VIGIL_BROKEN_TEXT);
    expect(runEndLine({ runEnd: 'gate' })).toBe(SEALED_GATE_TEXT);
    expect(runEndLine({})).toBeNull();
  });

  it('named and veiled items read naturally ("The Last Bastion (Legendary)", "A veiled Mythic relic")', () => {
    expect(leaveItModel(runEnd('victory', [{ rarity: 'legendary', name: 'The Last Bastion' }])).text).toBe('The Last Bastion (Legendary) still lies on this floor.');
    expect(leaveItModel(runEnd('gate', [{ rarity: 'mythic', name: 'Veiled relic' }])).text).toBe('A veiled Mythic relic still lies on this floor.');
    const many = leaveItModel(runEnd('gate', [{ rarity: 'rare', name: 'Heater' }, { rarity: 'legendary', name: 'Faultline' }]));
    expect(many).toMatchObject({ text: '2 Rare or better items still lie on this floor.', leave: 'Leave them' });
    expect(many.items[0]).toEqual({ name: 'Faultline', rarity: 'legendary' });
    // Defensive: the shell calls only with something left; with nothing, the words still make sense.
    expect(leaveItModel(runEnd('gate', [])).text).toBe('Nothing of note is left on this floor.');
  });

  it('the NavigationLog detail names the run end', () => {
    expect(navDetail(runEnd('victory', [{ rarity: 'rare', name: 'Heater' }]))).toBe('d1 f3 282s left 1 end victory');
    expect(navDetail(sampleStairsSummary({ leftBehind: 2 }))).toBe('d1 f1 282s left 2');
  });
});

describe('run-end flows: Leave → onLeaveIt("leave") (menus stay; the shell shows the results); Go back → hidden, then goBack', () => {
  function rig(): { flows: MenuFlows; log: string[] } {
    const log: string[] = [];
    const settings = { lastDescent: 1, lastMode: 'ossuary' as Settings['lastMode'] };
    const ui: FlowUi = {
      hideMenus: () => log.push('ui.hideMenus'), resetHud: () => log.push('ui.resetHud'), showTitle: () => log.push('ui.showTitle'),
      showChapel: () => log.push('ui.showChapel'), writeSettings: () => {}, lastMode: () => settings.lastMode, lastDescent: () => 1,
      requestPersist: () => {}, ossuaryEnabled: () => true, unlockedDescents: () => 5, playSec: () => 9,
    };
    const cb = new Proxy({}, {
      get: (_t, name: string) => (a?: unknown) => {
        if (name === 'onUiMetric') { const m = a as UiMetric; log.push(m.kind === 'navigation' ? `nav ${m.choice.choice} ${m.choice.detail}` : 'metric'); return; }
        log.push(a === undefined ? name : `${name} ${String(a)}`);
      },
    }) as FlowCallbacks;
    return { flows: new MenuFlows(ui, cb), log };
  }

  it('Leave it', () => {
    const r = rig();
    r.flows.stairsLeaveIt(runEnd('victory', [{ rarity: 'rare', name: 'Heater' }]));
    expect(r.log).toEqual(['nav leaveIt d1 f3 282s left 1 end victory', 'onLeaveIt leave']);
  });

  it('Go back', () => {
    const r = rig();
    r.flows.stairsGoBack(runEnd('gate', [{ rarity: 'rare', name: 'Heater' }]));
    expect(r.log).toEqual(['nav goBack d1 f3 282s left 1 end gate', 'ui.hideMenus', 'onLeaveIt goBack']);
  });
});

describe('StairsScreen at a run end (fake document)', () => {
  let restore: () => void = () => {};
  beforeAll(() => { restore = installFakeDocument(); });
  afterAll(() => restore());

  function screen(): { s: StairsScreen; calls: string[] } {
    const calls: string[] = [];
    const host: StairsHost = {
      leftHanded: () => false, goBack: () => calls.push('goBack'), leaveIt: () => calls.push('leaveIt'),
      descend: () => calls.push('descend'), rest: () => calls.push('rest'), metric: () => {},
    };
    return { s: new StairsScreen(host, fakeWindow()), calls };
  }

  it('shows only Go back / Leave it, the ending on the card and the "ends the expedition" line', () => {
    const { s } = screen();
    s.show(runEnd('victory', [{ rarity: 'legendary', name: 'The Last Bastion' }]));
    const el = s.el as unknown as FakeEl;
    expect(s.currentStep).toBe('leaveIt');
    expect(el.dataset.runEnd).toBe('victory');
    expect(el.byClass('hc-leaveit__back')!.hidden).toBe(false);
    expect(el.byClass('hc-leaveit__leave')!.hidden).toBe(false);
    expect(el.byClass('hc-stairs__descend')!.hidden).toBe(true);
    expect(el.byClass('hc-stairs__rest')!.hidden).toBe(true);
    expect(el.byClass('hc-stairs__ending')!.textContent).toBe(VIGIL_BROKEN_TEXT);
    expect(el.byClass('hc-stairs__ends')!.textContent).toBe(RUN_END_LEAVE_TEXT);
  });

  it('Leave it: once, no summary after it, both buttons locked; Escape no longer goes back', () => {
    const { s, calls } = screen();
    s.show(runEnd('gate', [{ rarity: 'rare', name: 'Heater' }]));
    const el = s.el as unknown as FakeEl;
    const leave = el.byClass('hc-leaveit__leave')!;
    leave.click();
    leave.click();
    expect(calls).toEqual(['leaveIt']);
    expect(s.currentStep).toBe('leaveIt');
    expect(s.isLeaving).toBe(true);
    expect(el.byClass('hc-stairs__descend')!.hidden).toBe(true);
    expect([leave.disabled, el.byClass('hc-leaveit__back')!.disabled]).toEqual([true, true]);
    s.back();
    el.byClass('hc-leaveit__back')!.click();
    expect(calls).toEqual(['leaveIt']);
    // A new summary (the shell cancelled and the hero came back later) starts unlocked.
    s.show(runEnd('gate', [{ rarity: 'rare', name: 'Heater' }]));
    expect(s.isLeaving).toBe(false);
  });

  it('Go back at a run end: the host is told (the flows hide the menus, then onLeaveIt("goBack"))', () => {
    const { s, calls } = screen();
    s.show(runEnd('victory', [{ rarity: 'rare', name: 'Heater' }]));
    (s.el as unknown as FakeEl).byClass('hc-leaveit__back')!.click();
    s.back();
    expect(calls).toEqual(['goBack', 'goBack']);
  });

  it('the stairs (no runEnd) keep their Inc 2 behaviour: Leave it → the summary with Descend / Rest', () => {
    const { s, calls } = screen();
    s.show(sampleStairsSummary({ leftBehind: 1 }));
    (s.el as unknown as FakeEl).byClass('hc-leaveit__leave')!.click();
    expect(calls).toEqual(['leaveIt']);
    expect(s.currentStep).toBe('summary');
    expect((s.el as unknown as FakeEl).byClass('hc-stairs__descend')!.hidden).toBe(false);
  });
});

describe('run-end layout: the stairs layout, both buttons in the thumb column', () => {
  const SIZES = [
    { width: 874, height: 402, safe: { top: 0, left: 62, right: 62, bottom: 21 } },
    { width: 852, height: 393, safe: { top: 0, left: 59, right: 59, bottom: 21 } },
  ];
  for (const sz of SIZES) for (const leftHanded of [false, true]) {
    it(`${sz.width} x ${sz.height}, ${leftHanded ? 'left' : 'right'}-handed`, () => {
      const l = stairsLayout({ ...sz, leftHanded });
      for (const { id, r } of stairsControls(l)) {
        expect(r.w, id).toBeGreaterThanOrEqual(44);
        expect(r.h, id).toBeGreaterThanOrEqual(44);
        expect(r.x >= l.thumb.x && r.x + r.w <= l.thumb.x + l.thumb.w, id).toBe(true);
        expect(r.y + r.h, id).toBeLessThanOrEqual(sz.height - sz.safe.bottom);
      }
    });
  }
});
