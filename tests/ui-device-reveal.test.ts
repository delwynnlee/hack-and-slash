/**
 * Inc 3 Settings → Device tests → "Try a reveal (not saved)" (SPEC §7.7, §3.7; hand-off §2 E / F): Legendary and Mythic
 * buttons, each ≥ 44 pt, call the panel's `tryReveal(rarity)` once per press; never from a running game (opened from the
 * pause menu: disabled, with a note); absent when the host gives no action. The UiManager hides the menus and resets the
 * HUD BEFORE `UiCallbacks.onTryReveal(rarity)` (the manager switches its own screens before a callback), with the run kind
 * 'courtyard' (dungeon pause menu: Abandon → the title). The callback itself stays F's (`m2CallbackStubs` no-op).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { m2CallbackStubs } from '../src/ui/callbackStubs';
import { DeviceTestsPanel, REVEAL_RARITIES, TRY_REVEAL_IN_RUN, TRY_REVEAL_TITLE, type DeviceTestsActions } from '../src/ui/settings/DeviceTestsPanel';
import { fakeWindow, installFakeDocument, type FakeEl } from './helpers/fakeDom';
import { fs, path, REPO_ROOT } from './helpers/node';

const INFO = { build: 'test', storageDurable: true, effects: 'High', minutesOverride: null };

let restore: () => void = () => {};
beforeAll(() => { restore = installFakeDocument(); });
afterAll(() => restore());

function panel(o: Partial<DeviceTestsActions> = {}): { p: DeviceTestsPanel; el: FakeEl; calls: string[] } {
  const calls: string[] = [];
  const p = new DeviceTestsPanel({ startSoak: () => {}, viewReport: () => {}, tryReveal: (r) => calls.push(r), ...o }, fakeWindow());
  return { p, el: p.el as unknown as FakeEl, calls };
}

const revealButtons = (el: FakeEl): FakeEl[] => el.all().filter((e) => e.classList.contains('hc-dev__reveal'));

describe('Device tests: "Try a reveal (not saved)"', () => {
  it('two buttons, Legendary and Mythic, under the section title; each press calls tryReveal once with its rarity', () => {
    const { p, el, calls } = panel();
    p.refresh(INFO, [], false);
    expect(el.all().some((e) => e.tagName === 'H3' && e.textContent === TRY_REVEAL_TITLE)).toBe(true);
    const btns = revealButtons(el);
    expect(btns.map((b) => [b.tagName, b.textContent, b.dataset.rarity, b.disabled])).toEqual([
      ['BUTTON', 'Legendary', 'legendary', false], ['BUTTON', 'Mythic', 'mythic', false],
    ]);
    btns[0].click();
    btns[1].click();
    expect(calls).toEqual(['legendary', 'mythic']);
    expect(REVEAL_RARITIES.map((r) => r.rarity)).toEqual(['legendary', 'mythic']);
  });

  it('opened from the pause menu (a run is going): disabled, with the note; nothing is called', () => {
    const { p, el, calls } = panel();
    p.refresh(INFO, [], true);
    const btns = revealButtons(el);
    expect(btns.every((b) => b.disabled)).toBe(true);
    btns.forEach((b) => b.click());
    expect(calls).toEqual([]);
    const note = el.byClass('hc-dev__reveal-note')!;
    expect([note.hidden, note.textContent]).toEqual([false, TRY_REVEAL_IN_RUN]);
    p.refresh(INFO, [], false);
    expect(revealButtons(el).every((b) => !b.disabled)).toBe(true);
    expect(note.hidden).toBe(true);
  });

  it('without the action the section is not shown', () => {
    const p = new DeviceTestsPanel({ startSoak: () => {}, viewReport: () => {} }, fakeWindow());
    expect((p.el as unknown as FakeEl).all().some((e) => e.textContent === TRY_REVEAL_TITLE)).toBe(false);
  });

  it('≥ 44 pt (settings.css and the base button)', () => {
    const settings = fs.readFileSync(path.join(REPO_ROOT, 'src/ui/styles/settings.css'), 'utf8');
    const menus = fs.readFileSync(path.join(REPO_ROOT, 'src/ui/styles/menus.css'), 'utf8');
    const rule = /\.hc-btn\.hc-dev__reveal \{([^}]*)\}/.exec(settings)?.[1] ?? '';
    expect(Number(/min-height:\s*(\d+)px/.exec(rule)?.[1])).toBeGreaterThanOrEqual(44);
    expect(Number(/min-width:\s*(\d+)px/.exec(rule)?.[1])).toBeGreaterThanOrEqual(44);
    expect(Number(/\n\.hc-btn \{[^}]*min-height:\s*(\d+)px/.exec(menus)?.[1])).toBeGreaterThanOrEqual(44);
  });
});

describe('UiManager: menus hidden, HUD reset, THEN onTryReveal (source check: the manager is DOM-bound)', () => {
  const src = fs.readFileSync(path.join(REPO_ROOT, 'src/ui/UiManager.ts'), 'utf8');
  it('wired from the panel', () => {
    expect(src).toMatch(/tryReveal: \(rarity\) => this\.tryReveal\(rarity\),/);
  });
  it('order: run kind, HUD reset, menus hidden, callback', () => {
    const body = src.slice(src.indexOf('  private tryReveal('), src.indexOf('  private resume('));
    const at = (s: string): number => body.indexOf(s);
    expect(at("this.flows.runKind = 'courtyard';")).toBeGreaterThan(0);
    expect(at('this.hud.reset();')).toBeGreaterThan(at("this.flows.runKind = 'courtyard';"));
    expect(at('this.hideMenus();')).toBeGreaterThan(at('this.hud.reset();'));
    expect(at('this.callbacks.onTryReveal(rarity);')).toBeGreaterThan(at('this.hideMenus();'));
  });
  it('the W0 stub stays a no-op until F wires the in-memory reveal world', () => {
    expect(m2CallbackStubs().onTryReveal('mythic')).toBeUndefined();
  });
});
