/**
 * Title screen: the typographic HOLLOW COVENANT logotype under the Covenant sigil, the primary
 * "Enter the Laboratory" action, Settings / How to Play, the power-tier selector (with personal
 * records per tier) and the build id (git hash + build time, also in Settings and every playtest
 * report). The install hint is mounted here by the UiManager.
 *
 * M2 (SPEC §1.1, §7.2): the **Courtyard Spoils** card (`.hc-title__spoils`) above the laboratory button, shown only
 * while the `courtyard` feature is enabled on this device (SPEC §2.6), with a hero chip (Lv, XP bar, bag n/40) once
 * a hero exists. The laboratory card (`.hc-title__enter`, `.hc-tier[data-tier]`) is unchanged.
 *
 * Inc 2 (SPEC §1.1, §7.2; flag `ossuary`): the **Descend into the Ossuary** card (`.hc-title__descend`, opens the Chapel)
 * becomes the primary and, with a saved expedition, a one-tap **Continue** line under it (`.hc-title__continue`,
 * "Continue · Descent I · Floor 2 · Chamber 6"). Courtyard Spoils and the laboratory then share one row as secondary
 * cards (same selectors, same actions). The hero chip (SPEC §7.2: Lv, XP bar, bag n/40 once a hero exists) then moves
 * onto the Descend card in place of its sub-line (`heroChipHome`). R18: while an expedition is saved, the courtyard
 * card's first press arms it ("Abandon expedition?"); the second press within 3 s starts the courtyard (the shell
 * abandons the expedition first; the rule is `expedition/flows.ts courtyardNeedsConfirm`, tested in ui-flows).
 * Without `ossuary` nothing of this exists in the DOM flow (the buttons are `hidden`).
 */
import type { LabRecords } from '../../persist/records';
import type { PowerTierId } from '../../sim/types';
import { button, h } from '../dom';
import { buildLabel } from '../../app/buildInfo';
import { formatDuration } from '../format';
import { TIERS } from '../tiers';
import { sigilSvg } from '../widgets/sigil';
import { ArmedPress } from '../expedition/dom';
import { courtyardNeedsConfirm } from '../expedition/flows';
import { Screen } from './Screen';
import '../styles/title.css';

export interface TitleActions {
  enter(tier: PowerTierId): void;
  /** M2: Courtyard Spoils. */
  courtyard?(): void;
  /** Inc 2: Descend into the Ossuary (opens the Chapel). */
  descend?(): void;
  /** Inc 2: Continue the saved expedition (one tap). */
  cont?(): void;
  settings(): void;
  howTo(): void;
  tierChanged(tier: PowerTierId): void;
}

interface TierCard { id: PowerTierId; el: HTMLButtonElement; record: HTMLElement }

/** What the Courtyard Spoils card shows (UiManager builds it from the features and the ProfileView). */
export interface CourtyardCardState {
  enabled: boolean;
  /** null = no hero yet ("A hero rises on your first run"). */
  hero: { level: number; xp: number; xpToNext: number; bag: number; bagSize: number } | null;
  /** Settings.lastMode === 'courtyard': the card is the focused primary. */
  highlight: boolean;
}

/** Inc 2: the "Descend into the Ossuary" card (`ossuary` enabled) and its Continue line. */
export interface OssuaryCardState {
  enabled: boolean;
  /** "Continue · Descent I · Floor 2 · Chamber 6", or null (no saved expedition). */
  cont: string | null;
  /** Settings.lastMode === 'ossuary': the card (or Continue) is the focused primary. */
  highlight: boolean;
}

/** R18: the courtyard card's first press while an expedition is saved arms it (a second press abandons it). */
export const COURTYARD_ARMED = { label: 'Abandon expedition?', sub: 'Tap again: your saved expedition ends' } as const;

/**
 * Where the title's hero chip sits (SPEC §7.2): on the primary card — the Descend card while `ossuary` is enabled
 * (the courtyard card is then a compact secondary), else the Courtyard Spoils card. With no hero yet the Descend card
 * keeps its sub-line instead of a chip.
 */
export function heroChipHome(ossuaryEnabled: boolean): 'descend' | 'spoils' {
  return ossuaryEnabled ? 'descend' : 'spoils';
}

export class TitleScreen extends Screen {
  readonly footer: HTMLElement;
  private readonly enterBtn: HTMLButtonElement;
  private readonly spoilsBtn: HTMLButtonElement;
  private readonly spoilsName: HTMLElement;
  private readonly spoilsSub: HTMLElement;
  private readonly spoilsPress: ArmedPress;
  private readonly descendBtn: HTMLButtonElement;
  private readonly descendSub: HTMLElement;
  private readonly contBtn: HTMLButtonElement;
  private readonly contSub: HTMLElement;
  private readonly chip: HTMLElement;
  private readonly chipLv: HTMLElement;
  private readonly chipXp: HTMLElement;
  private readonly chipBag: HTMLElement;
  private readonly cards: TierCard[] = [];
  private tier: PowerTierId;
  private courtyard: CourtyardCardState = { enabled: false, hero: null, highlight: false };
  private ossuary: OssuaryCardState = { enabled: false, cont: null, highlight: false };

  constructor(private readonly actions: TitleActions, initialTier: PowerTierId) {
    super('title', 'Hollow Covenant');
    this.tier = initialTier;

    const brand = h('div', { class: 'hc-title__brand' }, [
      h('div', { class: 'hc-title__sigil', html: sigilSvg({ prefix: 'hc-title-sigil-', glow: true }) }),
      h('h1', { class: 'hc-logo', id: this.titleId }, [
        h('span', { class: 'hc-logo__a', text: 'Hollow' }),
        h('span', { class: 'hc-logo__rule', 'aria-hidden': 'true' }, [h('span', { class: 'hc-logo__gem' })]),
        h('span', { class: 'hc-logo__b', text: 'Covenant' }),
      ]),
      h('p', { class: 'hc-title__subtitle', text: 'A combat laboratory beneath the Ashen Crypt' }),
    ]);

    this.enterBtn = button('hc-btn hc-btn--primary hc-title__enter', 'Enter the Laboratory', () => this.actions.enter(this.tier));
    this.chipLv = h('span', { class: 'hc-herochip__lv' });
    this.chipXp = h('i', { class: 'hc-herochip__fill' });
    this.chipBag = h('span', { class: 'hc-herochip__bag' });
    this.chip = h('span', { class: 'hc-herochip' }, [
      this.chipLv,
      h('span', { class: 'hc-herochip__xp', 'aria-hidden': 'true' }, [this.chipXp]),
      this.chipBag,
    ]);
    this.spoilsName = h('span', { class: 'hc-title__spoils-name', text: 'Courtyard Spoils' });
    this.spoilsSub = h('span', { class: 'hc-title__spoils-sub', text: 'A short loot run in the courtyard' });
    this.spoilsBtn = h('button', { type: 'button', class: 'hc-btn hc-btn--primary hc-title__spoils', hidden: true }, [this.spoilsName, this.spoilsSub, this.chip]);
    this.spoilsPress = new ArmedPress(this.spoilsBtn, () => courtyardNeedsConfirm(this.ossuary.enabled, this.ossuary.cont !== null),
      (on) => this.renderSpoilsArmed(on), () => this.actions.courtyard?.());

    this.descendSub = h('span', { class: 'hc-title__descend-sub', text: 'The Chapel · Descents and the Forge' });
    this.descendBtn = h('button', { type: 'button', class: 'hc-btn hc-btn--primary hc-title__descend', hidden: true }, [
      h('span', { class: 'hc-title__descend-name', text: 'Descend into the Ossuary' }), this.descendSub,
    ]);
    this.descendBtn.addEventListener('click', () => this.actions.descend?.());
    this.contSub = h('span', { class: 'hc-title__continue-sub' });
    this.contBtn = h('button', { type: 'button', class: 'hc-btn hc-title__continue', hidden: true }, [this.contSub]);
    this.contBtn.addEventListener('click', () => this.actions.cont?.());

    const actionsEl = h('div', { class: 'hc-title__actions' }, [
      this.descendBtn,
      this.contBtn,
      h('div', { class: 'hc-title__modes' }, [this.spoilsBtn, this.enterBtn]),
      h('div', { class: 'hc-title__row' }, [
        button('hc-btn', 'Settings', () => this.actions.settings()),
        button('hc-btn', 'How to Play', () => this.actions.howTo()),
      ]),
    ]);

    const legendId = `${this.titleId}-tiers`;
    const tierList = h('div', { class: 'hc-tiers', role: 'radiogroup', 'aria-labelledby': legendId });
    for (const t of TIERS) {
      const record = h('span', { class: 'hc-tier__record' });
      const el = button('hc-tier', '', () => this.selectTier(t.id, true), { role: 'radio', 'aria-checked': 'false', 'data-tier': t.id });
      el.replaceChildren(
        h('span', { class: 'hc-tier__numeral', 'aria-hidden': 'true', text: t.numeral }),
        h('span', { class: 'hc-tier__body' }, [
          h('span', { class: 'hc-tier__head' }, [
            h('span', { class: 'hc-tier__name', text: t.name }),
            h('span', { class: 'hc-tier__lv', text: `Lv ${t.level}` }),
          ]),
          h('span', { class: 'hc-tier__blurb', text: t.blurb }),
          record,
        ]),
      );
      tierList.appendChild(el);
      this.cards.push({ id: t.id, el, record });
    }
    const tiersEl = h('div', { class: 'hc-title__tiers' }, [
      h('div', { class: 'hc-title__tiers-head' }, [h('span', { class: 'hc-eyebrow', id: legendId, text: 'Choose your power' })]),
      tierList,
    ]);

    this.footer = h('div', { class: 'hc-title__footer' }, [h('span', { class: 'hc-build', text: buildLabel() })]);

    this.el.classList.add('hc-grain');
    this.el.append(
      h('div', { class: 'hc-title__watermark', 'aria-hidden': 'true', html: sigilSvg({ prefix: 'hc-title-wm-' }) }),
      h('div', { class: 'hc-title__embers', 'aria-hidden': 'true' }, Array.from({ length: 9 }, () => h('i'))),
      h('div', { class: 'hc-title' }, [h('div', { class: 'hc-title__left' }, [brand, actionsEl]), tiersEl]),
      this.footer,
    );
    this.selectTier(initialTier, false);
    this.setRecords(null);
  }

  get selectedTier(): PowerTierId { return this.tier; }

  selectTier(id: PowerTierId, fromUser: boolean): void {
    this.tier = id;
    for (const c of this.cards) {
      const on = c.id === id;
      c.el.setAttribute('aria-checked', on ? 'true' : 'false');
      c.el.classList.toggle('is-selected', on);
    }
    if (fromUser) this.actions.tierChanged(id);
  }

  setRecords(records: LabRecords | null): void {
    for (const c of this.cards) {
      const best = records ? records.bestWave[c.id] : 0;
      const fastest = records ? records.fastestVictorySec[c.id] : null;
      if (!best) {
        c.record.textContent = 'No runs yet';
        c.record.classList.add('is-empty');
      } else {
        c.record.textContent = fastest !== null
          ? `Victorious · fastest ${formatDuration(fastest)}`
          : `Furthest: wave ${best}`;
        c.record.classList.remove('is-empty');
      }
    }
  }

  /** M2: show / hide and fill the Courtyard Spoils card. */
  setCourtyard(state: CourtyardCardState): void {
    this.courtyard = state;
    this.spoilsBtn.hidden = !state.enabled;
    this.el.classList.toggle('has-spoils', state.enabled);
    this.spoilsBtn.classList.toggle('is-last', state.enabled && state.highlight);
    const hero = state.hero;
    this.placeChip();
    if (!hero) {
      this.chipLv.textContent = 'A hero rises on your first run';
      this.chipBag.textContent = '';
      this.chipXp.style.transform = 'scaleX(0)';
      this.chip.classList.add('is-new');
      return;
    }
    this.chip.classList.remove('is-new');
    this.chipLv.textContent = `Revenant · Lv ${hero.level}`;
    const f = hero.xpToNext > 0 ? Math.max(0, Math.min(1, hero.xp / hero.xpToNext)) : 1;
    this.chipXp.style.transform = `scaleX(${f.toFixed(3)})`;
    this.chipBag.textContent = `Bag ${hero.bag}/${hero.bagSize}`;
  }

  get courtyardShown(): boolean { return this.courtyard.enabled; }

  /** Inc 2: show / hide and fill the "Descend into the Ossuary" card and its Continue line (R18 arms the courtyard). */
  setOssuary(state: OssuaryCardState): void {
    this.ossuary = state;
    this.descendBtn.hidden = !state.enabled;
    this.contBtn.hidden = !state.enabled || state.cont === null;
    this.contSub.textContent = state.cont ?? '';
    if (state.cont) this.contBtn.setAttribute('aria-label', state.cont);
    else this.contBtn.removeAttribute('aria-label');
    this.el.classList.toggle('has-ossuary', state.enabled);
    this.el.classList.toggle('has-continue', state.enabled && state.cont !== null);
    this.descendBtn.classList.toggle('is-last', state.enabled && state.highlight);
    this.spoilsPress.disarm();
    this.placeChip();
  }

  /** The hero chip's card (see `heroChipHome`); the Descend card shows it in place of its sub-line once a hero exists. */
  private placeChip(): void {
    const home = heroChipHome(this.ossuary.enabled) === 'descend' ? this.descendBtn : this.spoilsBtn;
    if (this.chip.parentElement !== home) home.appendChild(this.chip);
    this.descendBtn.classList.toggle('has-hero', this.ossuary.enabled && this.courtyard.hero !== null);
  }

  /** The card that carries the hero chip now (tests, preview checks). */
  get heroChipCard(): 'descend' | 'spoils' { return this.chip.parentElement === this.descendBtn ? 'descend' : 'spoils'; }

  get ossuaryShown(): boolean { return this.ossuary.enabled; }

  /** R18: the courtyard card is armed ("Abandon expedition?"). */
  get courtyardArmed(): boolean { return this.spoilsPress.isArmed; }

  private renderSpoilsArmed(on: boolean): void {
    this.spoilsName.textContent = on ? COURTYARD_ARMED.label : 'Courtyard Spoils';
    this.spoilsSub.textContent = on ? COURTYARD_ARMED.sub : 'A short loot run in the courtyard';
    // The armed courtyard card hides its own chip only (with `ossuary` on the chip is on the Descend card).
    this.chip.hidden = on && this.chip.parentElement === this.spoilsBtn;
  }

  /** Focus the selected tier card (after "Change tier" on the results screen). */
  focusTiers(): void {
    const card = this.cards.find((c) => c.id === this.tier);
    card?.el.focus({ preventScroll: true });
  }

  initialFocus(): HTMLElement | null {
    if (this.ossuary.enabled && this.ossuary.highlight) return this.ossuary.cont !== null ? this.contBtn : this.descendBtn;
    return this.courtyard.enabled && this.courtyard.highlight ? this.spoilsBtn : this.enterBtn;
  }

  protected override onClose(): void { this.spoilsPress.disarm(); }

  back(): void {
    /* The title is the root screen: Escape does nothing here. */
  }
}
