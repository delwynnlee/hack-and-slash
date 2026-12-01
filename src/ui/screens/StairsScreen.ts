/**
 * The stairs (SPEC §1.4, §4.8, §7.2; Inc 2; `UiManager.showStairsSummary`). Step 1, only when Rare+ items are still on
 * the floor: **"Leave it?"** — Go back (primary; menus close and the shell resumes play after clearing the stairs exit)
 * or Leave it (→ step 2). Step 2: the floor summary (floor name, items by rarity, XP gained, best find, time, chambers,
 * encounters, foes, currency) with **Descend** (the next floor) and **Rest at the Chapel** (thumb column, bottom; Rest
 * lands on the Chapel with the Forge highlighted when a Forge action is available).
 *
 * Geometry from the pure `ui/expedition/layout.ts stairsLayout` (tests/ui-stairs.test.ts): the summary card is the far
 * side (read-only); the thumb column holds the step's heading above the two buttons. Words from `ui/expedition/stairs.ts`.
 *
 * Selectors (smoke "ossuary" pass): .hc-screen--stairs, .hc-leaveit__back, .hc-leaveit__leave, .hc-stairs__descend,
 * .hc-stairs__rest; the step is `data-step="leaveIt|summary"` on the screen.
 *
 * Inc 3 (R5): a floor-3 run end (`StairsSummary.runEnd`, 'gate' | 'victory') shows ONLY "Leave it?" (`data-run-end` on the
 * screen; the card names the ending, the note says leaving ends the expedition). Leave it → `host.leaveIt` (the shell then
 * shows the expedition results): the screen does not move on to a summary, it locks both buttons (`is-leaving`) until the
 * shell replaces it, so a second tap cannot ask twice. Go back is the stairs' (menus hidden, `onLeaveIt('goBack')`).
 */
import { button, h } from '../dom';
import { place, readSafe, tapMetrics } from '../expedition/dom';
import { stairsLayout, type StairsLayout } from '../expedition/layout';
import { floorLine, leaveItModel, runEndLine, stairsButtons, stairsRows, showStep, type StairsStep } from '../expedition/stairs';
import type { StairsSummary, UiMetric } from '../types';
import { courtyardRowEl } from './ResultsScreen';
import { Screen } from './Screen';
import '../styles/results.css';
import '../styles/expedition.css';

export interface StairsHost {
  leftHanded(): boolean;
  /** "Leave it?" → Go back. */
  goBack(s: StairsSummary): void;
  /** "Leave it?" → Leave it (the screen then shows the summary). */
  leaveIt(s: StairsSummary): void;
  descend(s: StairsSummary): void;
  rest(s: StairsSummary): void;
  metric(ev: UiMetric): void;
}

export class StairsScreen extends Screen {
  private readonly root: HTMLElement;
  private readonly safeProbe: HTMLElement;
  private readonly card: HTMLElement;
  private readonly cardHead: HTMLElement;
  private readonly cardList: HTMLElement;
  private readonly note: HTMLElement;
  private readonly backBtn: HTMLButtonElement;
  private readonly leaveBtn: HTMLButtonElement;
  private readonly descendBtn: HTMLButtonElement;
  private readonly descendSub: HTMLElement;
  private readonly restBtn: HTMLButtonElement;
  private readonly restSub: HTMLElement;
  private layout: StairsLayout | null = null;
  private layoutKey = '';
  private summary: StairsSummary | null = null;
  private step: StairsStep = 'summary';
  /** Inc 3: a run end's "Leave it" was answered; the buttons stay locked until the shell shows the results. */
  private leaving = false;

  constructor(private readonly host: StairsHost, private readonly win: Window | null) {
    super('stairs', 'The stairs');
    this.el.classList.add('hc-scrim', 'hc-xp-screen');
    this.safeProbe = h('div', { class: 'hc-xp__safe', 'aria-hidden': 'true' });
    this.cardHead = h('div', { class: 'hc-stairs__head' });
    this.cardList = h('dl', { class: 'hc-cy__list hc-stairs__list', 'aria-label': 'This floor' });
    this.card = h('div', { class: 'hc-stairs__card' }, [this.cardHead, this.cardList]);
    this.note = h('div', { class: 'hc-stairs__note', id: this.titleId });
    const s = (): StairsSummary => this.summary as StairsSummary;
    this.backBtn = button('hc-btn hc-btn--primary hc-leaveit__back', 'Go back', () => this.summary && !this.leaving && this.host.goBack(s()), { 'data-m': 'goBack' });
    this.leaveBtn = button('hc-btn hc-leaveit__leave', 'Leave it', () => this.leave(), { 'data-m': 'leaveIt' });
    this.descendSub = h('span', { class: 'hc-chapel__sub' });
    this.descendBtn = h('button', { type: 'button', class: 'hc-btn hc-btn--primary hc-stairs__descend', 'data-m': 'stairsDescend' }, [
      h('span', { class: 'hc-chapel__label hc-stairs__label', text: 'Descend' }), this.descendSub,
    ]);
    this.descendBtn.addEventListener('click', () => this.summary && this.host.descend(s()));
    this.restSub = h('span', { class: 'hc-chapel__sub' });
    this.restBtn = h('button', { type: 'button', class: 'hc-btn hc-stairs__rest', 'data-m': 'stairsRest' }, [
      h('span', { class: 'hc-chapel__label hc-stairs__label hc-stairs__label--rest', text: 'Rest at the Chapel' }), this.restSub,
    ]);
    this.restBtn.addEventListener('click', () => this.summary && this.host.rest(s()));
    this.root = h('div', { class: 'hc-xp' }, [this.safeProbe, this.card, this.note, this.backBtn, this.leaveBtn, this.descendBtn, this.restBtn]);
    this.el.appendChild(this.root);
    tapMetrics(this.root, 'stairs', () => this.layout?.thumb ?? null, (ev) => this.host.metric(ev));
    win?.addEventListener('resize', this.onResize);
  }

  /** Prepare before opening: "Leave it?" first when Rare+ is left on the floor. */
  show(s: StairsSummary): void {
    this.step = showStep(this.summary ? { summary: this.summary, step: this.step } : null, s);
    if (s !== this.summary) this.leaving = false;
    this.summary = s;
    this.applyLayout(true);
    this.render();
  }

  get currentStep(): StairsStep { return this.step; }
  /** Inc 3: a run end's "Leave it" was answered (buttons locked until the results replace the screen). */
  get isLeaving(): boolean { return this.leaving; }
  get currentLayout(): StairsLayout | null { return this.layout; }

  initialFocus(): HTMLElement | null { return this.step === 'leaveIt' ? this.backBtn : this.descendBtn; }

  /** Escape / B: "Leave it?" = Go back; the summary waits for a choice. */
  back(): void {
    if (this.step === 'leaveIt' && this.summary && !this.leaving) this.host.goBack(this.summary);
  }

  destroy(): void { this.win?.removeEventListener('resize', this.onResize); }

  protected override onOpen(): void { this.applyLayout(false); }

  private readonly onResize = (): void => { if (this.isOpen) this.applyLayout(false); };

  private applyLayout(force: boolean): void {
    const w = this.el.clientWidth || this.win?.innerWidth || 0;
    const hgt = this.el.clientHeight || this.win?.innerHeight || 0;
    const safe = readSafe(this.win, this.safeProbe);
    const left = this.host.leftHanded();
    const key = `${w}|${hgt}|${safe.top}|${safe.right}|${safe.bottom}|${safe.left}|${left}`;
    if (!force && key === this.layoutKey) return;
    this.layoutKey = key;
    const l = stairsLayout({ width: w, height: hgt, safe, leftHanded: left });
    this.layout = l;
    this.el.classList.toggle('is-lh', left);
    place(this.card, l.card);
    place(this.note, l.note);
    place(this.backBtn, l.primary);
    place(this.descendBtn, l.primary);
    place(this.leaveBtn, l.secondary);
    place(this.restBtn, l.secondary);
  }

  private leave(): void {
    if (!this.summary || this.leaving) return;
    if (this.summary.runEnd) {
      // Inc 3 (R5): no summary after a run end's "Leave it": the shell shows the expedition results.
      this.leaving = true;
      this.render();
      this.host.leaveIt(this.summary);
      return;
    }
    this.host.leaveIt(this.summary);
    this.step = 'summary';
    this.render();
    this.descendBtn.focus({ preventScroll: true });
  }

  private render(): void {
    const s = this.summary;
    if (!s) return;
    this.el.dataset.step = this.step;
    if (s.runEnd) this.el.dataset.runEnd = s.runEnd;
    else delete this.el.dataset.runEnd;
    this.el.classList.toggle('is-leaving', this.leaving);
    const leaveIt = this.step === 'leaveIt';
    this.backBtn.hidden = !leaveIt;
    this.leaveBtn.hidden = !leaveIt;
    this.backBtn.disabled = this.leaving;
    this.leaveBtn.disabled = this.leaving;
    this.descendBtn.hidden = leaveIt;
    this.restBtn.hidden = leaveIt;
    // Far side: the floor summary (both steps); a run end names its ending under the floor's name.
    const ending = runEndLine(s);
    const head: HTMLElement[] = [h('p', { class: 'hc-eyebrow', text: floorLine(s) }), h('p', { class: 'hc-stairs__floor', text: s.floorName })];
    if (ending) head.push(h('p', { class: 'hc-stairs__ending', text: ending }));
    this.cardHead.replaceChildren(...head);
    this.cardList.replaceChildren(...stairsRows(s).map(courtyardRowEl));
    if (leaveIt) {
      const m = leaveItModel(s);
      this.leaveBtn.textContent = m.leave;
      const lines: HTMLElement[] = [h('p', { class: 'hc-stairs__q', text: m.question }), h('p', { class: 'hc-stairs__text', text: m.text })];
      if (m.ends) lines.push(h('p', { class: 'hc-stairs__text hc-stairs__ends', text: m.ends }));
      this.note.replaceChildren(
        ...lines,
        h('ul', { class: 'hc-stairs__left' }, [
          ...m.items.map((it) => h('li', { class: 'hc-stairs__item', 'data-r': it.rarity }, [h('i', { class: 'hc-shape', 'aria-hidden': 'true' }), it.name])),
          m.more > 0 ? h('li', { class: 'hc-stairs__more', text: `and ${m.more} more` }) : null,
        ]),
      );
      return;
    }
    const b = stairsButtons(s);
    this.descendBtn.querySelector('.hc-stairs__label')!.textContent = b.descend;
    this.descendSub.textContent = b.descendSub;
    this.restSub.textContent = b.restSub;
    this.note.replaceChildren(
      h('p', { class: 'hc-stairs__q', text: 'The stairs' }),
      h('p', { class: 'hc-stairs__text', text: `Floor ${s.floor} is behind you. The way down is open.` }),
    );
  }
}
