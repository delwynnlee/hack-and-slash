/**
 * Top-centre boss bar (SPEC §6.12 "Boss bar", §7.3; Inc 3, R14): replaces the room label while
 * `world.director.dungeon.boss` is set. Name (13 pt) with the boss's statuses on its left and "BROKEN" on its right,
 * a 360 × 10 pt life bar with a lagging chunk (LaggingBar) and the phase markers (the Vigil: 50 %), and a 3 pt poise
 * sub-bar. The kneel (invulnerable) and phase 2 restyle the bar (hud.css `.hc-boss.is-kneel`, `[data-phase]`).
 * Model and geometry: `bossView.ts` (pure). Built with createElement (no innerHTML) so tests can drive it on a fake
 * document; per frame it writes the DOM only where a value changed (slots.ts).
 */
import type { WorldLike } from '../../sim/types';
import { h } from '../dom';
import { BOSS_BAR, BROKEN_TEXT, bossBarLabel, bossBarView, newBossBarView, type BossBarView } from './bossView';
import { LaggingBar } from './laggingBar';
import { ClassSlot, ScaleSlot, TextSlot } from './slots';
import { StatusRow } from './StatusRow';

export class BossBar {
  readonly el: HTMLElement;
  private readonly name: TextSlot;
  private readonly fill: ScaleSlot;
  private readonly trail: ScaleSlot;
  private readonly poiseFill: ScaleSlot;
  private readonly barEl: HTMLElement;
  private readonly marks: HTMLElement[] = [];
  private readonly broken: ClassSlot;
  private readonly kneel: ClassSlot;
  private readonly dead: ClassSlot;
  private readonly notSaved: HTMLElement;
  private readonly statuses: StatusRow;
  private readonly bar = new LaggingBar();
  private readonly view: BossBarView = newBossBarView();
  private shown = false;
  private entityId = -1;
  private phaseShown = -1;
  private markersShown: readonly number[] | null = null;
  private labelKey = '';

  constructor(doc: Document) {
    this.statuses = new StatusRow(doc, BOSS_BAR.STATUSES, 'hc-statuses--boss');
    const nameEl = h('div', { class: 'hc-boss__name' });
    const brokenEl = h('span', { class: 'hc-boss__broken', text: BROKEN_TEXT });
    const trail = h('i', { class: 'hc-bar__trail' });
    const fill = h('i', { class: 'hc-bar__fill' });
    this.barEl = h('div', { class: 'hc-bar hc-bar--boss' }, [trail, fill, h('i', { class: 'hc-bar__gloss' })]);
    const poise = h('i', { class: 'hc-boss__poise-fill' });
    this.notSaved = h('div', { class: 'hc-boss__ns', hidden: true, text: 'Not saved' });
    this.el = h('div', { class: 'hc-boss', role: 'img', 'aria-label': '' }, [
      h('div', { class: 'hc-boss__head' }, [this.statuses.el, nameEl, h('div', { class: 'hc-boss__tags' }, [brokenEl])]),
      this.barEl,
      h('div', { class: 'hc-boss__poise' }, [poise]),
      this.notSaved,
    ]);
    this.el.hidden = true;
    this.name = new TextSlot(nameEl);
    this.fill = new ScaleSlot(fill);
    this.trail = new ScaleSlot(trail);
    this.poiseFill = new ScaleSlot(poise);
    this.broken = new ClassSlot(this.el, 'is-broken');
    this.kneel = new ClassSlot(this.el, 'is-kneel');
    this.dead = new ClassSlot(this.el, 'is-dead');
  }

  /** Read the world: shown while `director.dungeon.boss` is set. */
  update(w: WorldLike, dt: number): void {
    const d = w.director;
    const state = d.mode === 'dungeon' ? d.dungeon?.boss : undefined;
    const on = !!state;
    if (on !== this.shown) {
      this.shown = on;
      this.el.hidden = !on;
      if (!on) this.entityId = -1;
    }
    if (!state) return;
    const v = bossBarView(state, w.get(state.entityId), w.time, this.view);
    if (v.entityId !== this.entityId) {
      this.entityId = v.entityId;
      this.bar.reset(v.life);
    } else {
      this.bar.update(v.life, dt);
    }
    this.name.set(v.name);
    this.fill.set(this.bar.value);
    this.trail.set(this.bar.trail);
    this.poiseFill.set(v.poise);
    this.broken.set(v.broken);
    this.kneel.set(v.kneeling);
    this.dead.set(!v.alive);
    if (v.phase !== this.phaseShown) {
      this.phaseShown = v.phase;
      this.el.dataset.phase = String(v.phase);
    }
    if (v.markers !== this.markersShown) this.placeMarkers(v.markers);
    this.statuses.update(v.alive ? w.get(v.entityId)?.statuses : null);
    // The label changes only with whole percents, the phase or a state flag (no string per frame otherwise).
    const key = `${Math.round(v.life * 100)}|${v.phase}|${v.broken}|${v.kneeling}|${v.name}`;
    if (key !== this.labelKey) {
      this.labelKey = key;
      this.el.setAttribute('aria-label', bossBarLabel(v));
    }
  }

  /** True while the bar is shown. */
  get on(): boolean { return this.shown; }

  /** The boss's entity id while shown, else −1 (the HUD hides the target frame when it would show the boss). */
  get bossId(): number { return this.shown ? this.entityId : -1; }

  /** The last model (tests, preview). */
  get state(): Readonly<BossBarView> { return this.view; }

  /** The "Not saved" seal (SaveHealth 'failing'): the room label carries it otherwise. */
  setNotSaved(on: boolean): void {
    if (this.notSaved.hidden === !on) return;
    this.notSaved.hidden = !on;
  }

  /** "name | life % | phase | BROKEN | kneel" (tests, preview). */
  get text(): string {
    const v = this.view;
    return this.shown ? `${v.name} | ${Math.round(v.life * 100)}% | phase ${v.phase}/${v.phases}${v.broken ? ' | BROKEN' : ''}${v.kneeling ? ' | kneel' : ''}` : '';
  }

  reset(): void {
    this.entityId = -1;
    this.phaseShown = -1;
    this.labelKey = '';
    this.shown = false;
    this.el.hidden = true;
  }

  private placeMarkers(markers: readonly number[]): void {
    this.markersShown = markers;
    for (const m of this.marks) m.remove();
    this.marks.length = 0;
    for (const at of markers) {
      const m = h('span', { class: 'hc-boss__mark', 'aria-hidden': 'true' });
      m.style.left = `${(at * 100).toFixed(2)}%`;
      this.barEl.appendChild(m);
      this.marks.push(m);
    }
  }
}
