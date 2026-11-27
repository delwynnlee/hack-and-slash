/**
 * Title screen: the typographic HOLLOW COVENANT logotype under the Covenant sigil, the primary
 * "Enter the Laboratory" action, Settings / How to Play, the power-tier selector (with personal
 * records per tier) and the build stamp. The install hint is mounted here by the UiManager.
 */
import type { LabRecords } from '../../persist/records';
import type { PowerTierId } from '../../sim/types';
import { button, h } from '../dom';
import { formatBuildStamp, formatDuration } from '../format';
import { TIERS } from '../tiers';
import { sigilSvg } from '../widgets/sigil';
import { Screen } from './Screen';
import '../styles/title.css';

export interface TitleActions {
  enter(tier: PowerTierId): void;
  settings(): void;
  howTo(): void;
  tierChanged(tier: PowerTierId): void;
}

interface TierCard { id: PowerTierId; el: HTMLButtonElement; record: HTMLElement }

function buildStamp(): string {
  return formatBuildStamp(typeof __BUILD_TIME__ === 'string' ? __BUILD_TIME__ : null);
}

export class TitleScreen extends Screen {
  readonly footer: HTMLElement;
  private readonly enterBtn: HTMLButtonElement;
  private readonly cards: TierCard[] = [];
  private tier: PowerTierId;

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
    const actionsEl = h('div', { class: 'hc-title__actions' }, [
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

    this.footer = h('div', { class: 'hc-title__footer' }, [h('span', { class: 'hc-build', text: buildStamp() })]);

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

  /** Focus the selected tier card (after "Change tier" on the results screen). */
  focusTiers(): void {
    const card = this.cards.find((c) => c.id === this.tier);
    card?.el.focus({ preventScroll: true });
  }

  initialFocus(): HTMLElement | null { return this.enterBtn; }

  back(): void {
    /* The title is the root screen: Escape does nothing here. */
  }
}
