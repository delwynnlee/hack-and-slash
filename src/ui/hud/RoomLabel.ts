/**
 * Top-centre room label (SPEC §7.3), shown instead of the wave counter in dungeon mode: "Ashen Courtyard · 3/6";
 * while sealed a seal icon and "5 remain"; hidden while a boss fight is live (`DungeonHudState.boss`: the BossBar
 * replaces it, Inc 3). Text is rebuilt only when a field it depends on changes
 * (`roomKeyChanged`: compared field by field, no key string per frame).
 * Also carries the small "Not saved" seal of the HUD top band (SPEC §7.13).
 */
import type { DirectorState } from '../../sim/types';
import { newRoomKeyState, roomKeyChanged, roomView, type RoomView } from './roomText';

const SEAL_SVG = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 1l6 3v4c0 3.3-2.6 6-6 7-3.4-1-6-3.7-6-7V4z" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M5.5 8.5l1.8 1.8 3.4-3.6" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';

export class RoomLabel {
  readonly el: HTMLElement;
  private readonly label: HTMLElement;
  private readonly sub: HTMLElement;
  private readonly notSaved: HTMLElement;
  private readonly view: RoomView = { label: '', sub: '', sealed: false, tone: 'open' };
  private readonly key = newRoomKeyState();
  private shown = false;

  constructor(doc: Document) {
    const el = doc.createElement('div');
    el.className = 'hc-room';
    el.hidden = true;
    el.innerHTML = `<div class="hc-room__label"></div><div class="hc-wave__rule" aria-hidden="true"></div><div class="hc-room__sub"><span class="hc-room__seal">${SEAL_SVG}</span><span class="hc-room__text"></span></div><div class="hc-room__ns" hidden>Not saved</div>`;
    this.el = el;
    this.label = el.querySelector('.hc-room__label') as HTMLElement;
    this.sub = el.querySelector('.hc-room__text') as HTMLElement;
    this.notSaved = el.querySelector('.hc-room__ns') as HTMLElement;
  }

  update(d: DirectorState): void {
    // Inc 3 (SPEC §6.12, §7.3, R14): the boss bar replaces the label while `boss` is set (BossBar.ts).
    const hud = d.mode === 'dungeon' && !d.dungeon?.boss ? d.dungeon : undefined;
    const on = !!hud;
    if (on !== this.shown) {
      this.shown = on;
      this.el.hidden = !on;
    }
    if (!hud) return;
    if (!roomKeyChanged(hud, this.key)) return;
    const v = roomView(hud, this.view);
    this.label.textContent = v.label;
    this.sub.textContent = v.sub;
    this.el.dataset.tone = v.tone;
  }

  /** "Not saved" seal (SaveHealth 'failing'). */
  setNotSaved(on: boolean): void {
    if (this.notSaved.hidden === !on) return;
    this.notSaved.hidden = !on;
  }

  get text(): string { return `${this.label.textContent ?? ''} | ${this.sub.textContent ?? ''}`; }

  reset(): void {
    this.key.set = false;
  }
}
