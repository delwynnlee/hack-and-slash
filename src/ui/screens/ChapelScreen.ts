/**
 * The Chapel (SPEC §7.2; Inc 2, flag `ossuary`): the hub between expeditions. Thumb column (mirrored when left-handed,
 * geometry from the pure `ui/expedition/layout.ts chapelLayout`): Title (back) · Continue (a saved expedition, 56 pt
 * primary) · the Descent picker I–V with area ranges (default = the last chosen) · Descend (56 pt primary) · Inventory ·
 * Forge (flag `forge`). Far side, read-only: the hero card (level, XP, Strike / Toughness / Life / Armour with their
 * definitions, wallet, progress), the footer (an arrival notice, clamped to 2 lines, and the last expedition) and the
 * save-health row pinned under it (`.hc-chapel__save`, its own layout row: the "Not saved" seal of SPEC §7.13 can
 * never be clipped by the footer). When the footer's content is taller than its box, whole optional lines are dropped
 * (the rarity counts first, then the best find, then the rooms / time line), never cut mid-line
 * (`__hcUi.chapelCheck()` in ui-preview.html measures it).
 *
 * Words come from the pure `ui/expedition/chapel.ts` (tests/ui-chapel.test.ts). Descend while an expedition is saved is
 * an armed two-press ("Start anew?": the shell ends the saved one, R18 / R21). Rest at the stairs or on the results
 * lands here with Forge highlighted when a Forge action is available (`ChapelOpenOpts.highlightForge`).
 *
 * Selectors (smoke "ossuary" pass): .hc-screen--chapel, .hc-chapel__descend, .hc-chapel__continue,
 * .hc-descent[data-descent="1..5"], .hc-chapel__forge (and .hc-chapel__inventory, .hc-chapel__back).
 */
import type { ProfileView } from '../../meta/types';
import { BAG_SIZE } from '../../meta/types';
import { button, h } from '../dom';
import {
  continueWhere, defaultDescent, descendText, descentChoices, forgeHighlighted, heroCardLines, lastExpeditionLines, saveHealthText,
  savedExpedition, STRIKE_TOUGHNESS_NOTE,
} from '../expedition/chapel';
import { ArmedPress, place, readSafe, tapMetrics } from '../expedition/dom';
import { chapelLayout, type ChapelLayout } from '../expedition/layout';
import { bagCount } from '../items/grid';
import type { ChapelOpenOpts, UiMetric } from '../types';
import { Screen } from './Screen';
import '../styles/expedition.css';

export interface ChapelHost {
  view(): ProfileView | null;
  /** Settings.lastDescent (hidden key; floored into the unlocked range here): the picker's default on opening. */
  lastDescent(): number;
  leftHanded(): boolean;
  /** The `forge` feature is enabled on this device (the Forge button is hidden otherwise). */
  forgeEnabled(): boolean;
  /**
   * Descend into the picked Descent (the host writes Settings.lastDescent then, src/app/contracts.ts; a pick alone
   * stays local to the screen, so results → Again can never inherit a Descent that was only looked at).
   */
  descend(descent: number): void;
  cont(): void;
  inventory(): void;
  forge(): void;
  /** Title (back). */
  leave(): void;
  metric(ev: UiMetric): void;
}

interface DescentBtn { el: HTMLButtonElement; numeral: HTMLElement; areas: HTMLElement }

/** Footer lines dropped first when the footer overflows: the rarity counts, then the best find, then the rooms line. */
const FIT_RARITIES = 3;
const FIT_BEST = 2;
const FIT_ROOMS = 1;

export class ChapelScreen extends Screen {
  private readonly root: HTMLElement;
  private readonly safeProbe: HTMLElement;
  private readonly eyebrow: HTMLElement;
  private readonly backBtn: HTMLButtonElement;
  private readonly contBtn: HTMLButtonElement;
  private readonly contSub: HTMLElement;
  private readonly pickLabel: HTMLElement;
  private readonly descentBtns: DescentBtn[] = [];
  private readonly descendBtn: HTMLButtonElement;
  private readonly descendLabel: HTMLElement;
  private readonly descendSub: HTMLElement;
  private readonly descendPress: ArmedPress;
  private readonly invBtn: HTMLButtonElement;
  private readonly forgeBtn: HTMLButtonElement;
  private readonly hero: HTMLElement;
  private readonly footer: HTMLElement;
  private readonly saveRow: HTMLElement;
  private layout: ChapelLayout | null = null;
  private layoutKey = '';
  private view: ProfileView | null = null;
  private selected = 1;
  private highlight = false;
  private notice: string | null = null;

  constructor(private readonly host: ChapelHost, private readonly win: Window | null) {
    super('chapel', 'Chapel');
    this.el.classList.add('hc-scrim', 'hc-xp-screen');
    this.safeProbe = h('div', { class: 'hc-xp__safe', 'aria-hidden': 'true' });

    this.eyebrow = h('div', { class: 'hc-chapel__eyebrow' }, [
      h('span', { class: 'hc-eyebrow', id: this.titleId, text: 'The Chapel' }),
      h('span', { class: 'hc-chapel__where', text: 'Above the Ossuary of the Vigil' }),
    ]);
    this.backBtn = button('hc-btn hc-chapel__back', 'Title', () => this.host.leave(), { 'data-m': 'back' });

    this.contSub = h('span', { class: 'hc-chapel__sub' });
    this.contBtn = button('hc-btn hc-btn--primary hc-chapel__continue', '', () => this.host.cont(), { 'data-m': 'continue', hidden: true });
    this.contBtn.append(h('span', { class: 'hc-chapel__label', text: 'Continue' }), this.contSub);

    this.pickLabel = h('div', { class: 'hc-chapel__picklabel', text: 'Descent' });
    for (let d = 1; d <= 5; d++) {
      const numeral = h('span', { class: 'hc-descent__n' });
      const areas = h('span', { class: 'hc-descent__a' });
      const el = button('hc-btn hc-descent', '', () => this.pick(d), { 'data-descent': d, 'data-m': `descent:${d}`, 'aria-pressed': 'false' });
      el.append(numeral, areas);
      this.descentBtns.push({ el, numeral, areas });
    }

    this.descendLabel = h('span', { class: 'hc-chapel__label', text: 'Descend' });
    this.descendSub = h('span', { class: 'hc-chapel__sub' });
    this.descendBtn = h('button', { type: 'button', class: 'hc-btn hc-btn--primary hc-chapel__descend', 'data-m': 'descend' }, [this.descendLabel, this.descendSub]);
    this.descendPress = new ArmedPress(this.descendBtn, () => savedExpedition(this.view) !== null, (on) => this.renderDescend(on), () => this.host.descend(this.selected));

    this.invBtn = button('hc-btn hc-chapel__inventory', 'Inventory', () => this.host.inventory(), { 'data-m': 'inventory' });
    this.forgeBtn = button('hc-btn hc-chapel__forge', 'Forge', () => { this.highlight = false; this.forgeBtn.classList.remove('is-hl'); this.host.forge(); }, { 'data-m': 'forge' });

    this.hero = h('div', { class: 'hc-chapel__hero' });
    this.footer = h('div', { class: 'hc-chapel__footer' });
    this.saveRow = h('div', { class: 'hc-chapel__save' });

    this.root = h('div', { class: 'hc-xp' }, [
      this.safeProbe, this.hero, this.footer, this.saveRow, this.eyebrow, this.backBtn, this.contBtn, this.pickLabel, ...this.descentBtns.map((b) => b.el),
      this.descendBtn, this.invBtn, this.forgeBtn,
    ]);
    this.el.appendChild(this.root);
    tapMetrics(this.root, 'chapel', () => this.layout?.thumb ?? null, (ev) => this.host.metric(ev));
    win?.addEventListener('resize', this.onResize);
  }

  // ───────── public ─────────

  /** Prepare before opening (or refresh while open): read the view, the default Descent, the options. */
  show(opts: ChapelOpenOpts = {}): void {
    this.highlight = !!opts.highlightForge;
    this.notice = opts.notice ?? null;
    this.view = this.host.view();
    this.selected = defaultDescent(this.view, this.host.lastDescent());
    this.descendPress.disarm();
    this.applyLayout(true);
    this.render();
  }

  /** Re-read the view (back from the inventory or the Forge, save health changed). */
  refresh(): void {
    this.view = this.host.view();
    this.selected = defaultDescent(this.view, this.selected);
    this.render();
  }

  get selectedDescent(): number { return this.selected; }
  get forgeIsHighlighted(): boolean { return this.forgeBtn.classList.contains('is-hl'); }
  get currentLayout(): ChapelLayout | null { return this.layout; }

  initialFocus(): HTMLElement | null {
    if (!this.contBtn.hidden) return this.contBtn;
    return this.descendBtn;
  }

  back(): void { this.host.leave(); }

  destroy(): void { this.win?.removeEventListener('resize', this.onResize); }

  protected override onOpen(): void { this.applyLayout(false); this.refresh(); }

  protected override onClose(): void { this.descendPress.disarm(); }

  // ───────── layout ─────────

  private readonly onResize = (): void => { if (this.isOpen) this.applyLayout(false); };

  private applyLayout(force: boolean): void {
    const w = this.el.clientWidth || this.win?.innerWidth || 0;
    const hgt = this.el.clientHeight || this.win?.innerHeight || 0;
    const safe = readSafe(this.win, this.safeProbe);
    const left = this.host.leftHanded();
    const key = `${w}|${hgt}|${safe.top}|${safe.right}|${safe.bottom}|${safe.left}|${left}`;
    if (!force && key === this.layoutKey) return;
    this.layoutKey = key;
    const l = chapelLayout({ width: w, height: hgt, safe, leftHanded: left });
    this.layout = l;
    this.el.classList.toggle('is-lh', left);
    place(this.eyebrow, l.eyebrow);
    place(this.backBtn, l.back);
    place(this.contBtn, l.cont);
    place(this.pickLabel, l.pickerLabel);
    this.descentBtns.forEach((b, i) => place(b.el, l.descents[i]));
    place(this.descendBtn, l.descend);
    place(this.invBtn, l.pair[0]);
    place(this.forgeBtn, l.pair[1]);
    place(this.hero, l.hero);
    place(this.footer, l.footer);
    place(this.saveRow, l.save);
    this.fitFooter();
  }

  // ───────── rendering ─────────

  private pick(d: number): void {
    const c = descentChoices(this.view, this.selected)[d - 1];
    if (!c || c.locked) return;
    this.selected = d;
    this.descendPress.disarm();
    this.render();
  }

  private render(): void {
    const v = this.view;
    const exp = savedExpedition(v);
    this.contBtn.hidden = !exp;
    if (exp) {
      this.contSub.textContent = continueWhere(exp);
      this.contBtn.setAttribute('aria-label', `Continue, ${continueWhere(exp)}`);
    }
    for (const c of descentChoices(v, this.selected)) {
      const b = this.descentBtns[c.descent - 1];
      b.numeral.textContent = c.roman;
      b.areas.textContent = c.locked ? 'Sealed' : c.areas;
      b.el.disabled = c.locked;
      b.el.classList.toggle('is-on', c.selected);
      b.el.classList.toggle('is-locked', c.locked);
      b.el.setAttribute('aria-pressed', c.selected ? 'true' : 'false');
      b.el.setAttribute('aria-label', c.label);
    }
    this.renderDescend(this.descendPress.isArmed);
    const forgeOn = this.host.forgeEnabled();
    this.forgeBtn.hidden = !forgeOn;
    this.forgeBtn.classList.toggle('is-hl', forgeOn && forgeHighlighted(v, this.highlight));
    this.invBtn.disabled = !v;
    this.renderHero(v);
    this.renderFooter(v);
  }

  private renderDescend(armed: boolean): void {
    if (armed) {
      this.descendLabel.textContent = 'Start anew?';
      this.descendSub.textContent = 'Tap again: your saved expedition ends';
      return;
    }
    const t = descendText(this.selected);
    this.descendLabel.textContent = t.label;
    this.descendSub.textContent = t.sub;
  }

  private renderHero(v: ProfileView | null): void {
    if (!v) {
      this.hero.replaceChildren(
        h('p', { class: 'hc-chapel__title', text: 'No hero yet' }),
        h('p', { class: 'hc-chapel__line', text: 'A Revenant rises when you first descend.' }),
      );
      return;
    }
    const t = heroCardLines(v);
    const f = v.hero.xpToNext > 0 ? Math.max(0, Math.min(1, v.hero.xp / v.hero.xpToNext)) : 1;
    const fill = h('i', { class: 'hc-chapel__xpfill' });
    fill.style.transform = `scaleX(${f.toFixed(3)})`;
    this.hero.replaceChildren(
      h('p', { class: 'hc-chapel__title', text: t.title }),
      h('span', { class: 'hc-chapel__xp', 'aria-hidden': 'true' }, [fill]),
      h('p', { class: 'hc-chapel__stats', text: t.stats }),
      h('p', { class: 'hc-chapel__line', text: `${t.wallet} · Bag ${bagCount(v)}/${BAG_SIZE}` }),
      h('p', { class: 'hc-chapel__line', text: t.progress }),
      h('p', { class: 'hc-chapel__note', text: STRIKE_TOUGHNESS_NOTE }),
    );
  }

  private renderFooter(v: ProfileView | null): void {
    const out: HTMLElement[] = [];
    if (this.notice) out.push(h('p', { class: 'hc-chapel__notice', role: 'status', text: this.notice }));
    const last = lastExpeditionLines(v?.lastExpedition);
    if (last) {
      out.push(h('p', { class: 'hc-chapel__head', text: last.head }));
      // data-fit: the order optional lines are dropped in when the footer overflows (highest first; see fitFooter).
      last.lines.forEach((l, i) => out.push(h('p', { class: 'hc-chapel__line', 'data-fit': i === 0 ? null : FIT_ROOMS, text: l })));
      const parts: (HTMLElement | string)[] = [];
      last.items.forEach((it, i) => {
        if (i > 0) parts.push(' ');
        parts.push(h('span', { class: 'hc-chapel__rc', 'data-r': it.rarity }, [h('i', { class: 'hc-shape', 'aria-hidden': 'true' }), it.text]));
      });
      if (parts.length > 0) out.push(h('p', { class: 'hc-chapel__line', 'data-fit': FIT_RARITIES }, parts));
      if (last.best) {
        out.push(h('p', { class: 'hc-chapel__line hc-chapel__best', 'data-r': last.best.rarity, 'data-fit': FIT_BEST },
          ['Best find ', h('i', { class: 'hc-shape', 'aria-hidden': 'true' }), last.best.name]));
      }
    }
    this.footer.replaceChildren(...out);
    const sh = saveHealthText(v);
    this.saveRow.replaceChildren(...(sh.text ? [sh.seal ? h('span', { class: 'hc-seal-ns', text: sh.text }) : sh.text] : []));
    this.fitFooter();
  }

  /**
   * Drop whole optional footer lines (highest `data-fit` first) until the content fits the box: a long notice or a wide
   * serif never leaves a line cut in half at the clipped bottom. Needs layout, so only while open (onOpen re-renders).
   */
  private fitFooter(): void {
    if (!this.isOpen) return;
    const f = this.footer;
    const optional = [...f.querySelectorAll<HTMLElement>('[data-fit]')];
    for (const el of optional) el.hidden = false;
    optional.sort((a, b) => Number(b.dataset.fit) - Number(a.dataset.fit));
    // Sub-pixel: the last shown line must end inside the content box (scrollHeight rounds to whole pixels).
    const cs = this.win?.getComputedStyle?.(f);
    const fits = (): boolean => {
      const shown = [...f.children].filter((c) => !(c as HTMLElement).hidden);
      const last = shown[shown.length - 1];
      if (!last || !cs) return f.scrollHeight <= f.clientHeight;
      const inner = f.getBoundingClientRect().bottom - (parseFloat(cs.borderBottomWidth) || 0) - (parseFloat(cs.paddingBottom) || 0);
      return last.getBoundingClientRect().bottom <= inner + 0.5;
    };
    for (const el of optional) {
      if (fits()) break;
      el.hidden = true;
    }
  }
}
