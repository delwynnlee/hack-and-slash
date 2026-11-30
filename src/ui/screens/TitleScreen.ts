/**
 * Title screen: the typographic HOLLOW COVENANT logotype under the Covenant sigil, the primary
 * "Enter the Laboratory" action, Settings / How to Play, the power-tier selector (with personal
 * records per tier) and the build id (git hash + build time, also in Settings and every playtest
 * report). The install hint is mounted here by the UiManager.
 *
 * M2 (SPEC §1.1, §7.2): the **Courtyard Spoils** card (`.hc-title__spoils`) above the laboratory button, shown only
 * while the `courtyard` feature is enabled on this device (SPEC §2.6), with a hero chip (Lv, XP bar, bag n/40) once
 * a hero exists. The laboratory card (`.hc-title__enter`, `.hc-tier[data-tier]`) is unchanged.
 */
import type { LabRecords } from '../../persist/records';
import type { PowerTierId } from '../../sim/types';
import { button, h } from '../dom';
import { buildLabel } from '../../app/buildInfo';
import { formatDuration } from '../format';
import { TIERS } from '../tiers';
import { sigilSvg } from '../widgets/sigil';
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

export class TitleScreen extends Screen {
  readonly footer: HTMLElement;
  private readonly enterBtn: HTMLButtonElement;
  private readonly spoilsBtn: HTMLButtonElement;
  private readonly chip: HTMLElement;
  private readonly chipLv: HTMLElement;
  private readonly chipXp: HTMLElement;
  private readonly chipBag: HTMLElement;
  private readonly cards: TierCard[] = [];
  private tier: PowerTierId;
  private courtyard: CourtyardCardState = { enabled: false, hero: null, highlight: false };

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
    this.spoilsBtn = button('hc-btn hc-btn--primary hc-title__spoils', '', () => this.actions.courtyard?.(), { hidden: true });
    this.spoilsBtn.replaceChildren(
      h('span', { class: 'hc-title__spoils-name', text: 'Courtyard Spoils' }),
      h('span', { class: 'hc-title__spoils-sub', text: 'A short loot run in the courtyard' }),
      this.chip,
    );
    const actionsEl = h('div', { class: 'hc-title__actions' }, [
      this.spoilsBtn,
      this.enterBtn,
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

  /** Focus the selected tier card (after "Change tier" on the results screen). */
  focusTiers(): void {
    const card = this.cards.find((c) => c.id === this.tier);
    card?.el.focus({ preventScroll: true });
  }

  initialFocus(): HTMLElement | null {
    return this.courtyard.enabled && this.courtyard.highlight ? this.spoilsBtn : this.enterBtn;
  }

  back(): void {
    /* The title is the root screen: Escape does nothing here. */
  }
}
