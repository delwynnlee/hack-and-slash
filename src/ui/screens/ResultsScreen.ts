/**
 * Results screen: verdict (Victory / Fallen) with the tier and wave reached, a gold "New record" seal
 * when a personal record was set, the run statistics table, the standing personal best for the tier,
 * Retry / Change tier / Title, and "Copy playtest report" (the finished run's device report).
 */
import type { LabRecords } from '../../persist/records';
import type { PowerTierId } from '../../sim/types';
import { button, h, ornamentRule } from '../dom';
import { formatDuration, formatInt } from '../format';
import { tierInfo } from '../tiers';
import type { RunSummary } from '../types';
import { Screen } from './Screen';
import '../styles/results.css';

export interface ResultsActions {
  retry(tier: PowerTierId): void;
  changeTier(): void;
  title(): void;
  /** Copy the finished run's playtest report (called inside the tap; `btn` shows the feedback). */
  copyReport(btn: HTMLButtonElement): void;
}

const STAT_ROWS: readonly { label: string; value: (s: RunSummary) => string }[] = [
  { label: 'Wave reached', value: (s) => `${formatInt(s.wave)} of ${formatInt(s.totalWaves)}` },
  { label: 'Time', value: (s) => formatDuration(s.timeSec) },
  { label: 'Foes slain', value: (s) => formatInt(s.kills) },
  { label: 'Damage dealt', value: (s) => formatInt(s.damageDealt) },
  { label: 'Damage taken', value: (s) => formatInt(s.damageTaken) },
  { label: 'Highest hit', value: (s) => formatInt(s.highestHit) },
  { label: 'Flasks drunk', value: (s) => formatInt(s.potionsUsed) },
  { label: 'Dodges', value: (s) => formatInt(s.dodges) },
];

export class ResultsScreen extends Screen {
  private readonly eyebrow: HTMLElement;
  private readonly heading: HTMLElement;
  private readonly sub: HTMLElement;
  private readonly seal: HTMLElement;
  private readonly values: HTMLElement[] = [];
  private readonly best: HTMLElement;
  private readonly retryBtn: HTMLButtonElement;
  private readonly copyBtn: HTMLButtonElement;
  private tier: PowerTierId = 'hollow';

  constructor(private readonly actions: ResultsActions) {
    super('results', 'Run results');
    this.el.classList.add('hc-scrim');

    this.eyebrow = h('span', { class: 'hc-eyebrow hc-results__eyebrow' });
    this.heading = h('h2', { class: 'hc-results__title', id: this.titleId });
    this.sub = h('p', { class: 'hc-results__sub' });
    this.seal = h('div', { class: 'hc-record', hidden: true }, [
      h('span', { class: 'hc-record__shine', 'aria-hidden': 'true' }),
      h('span', { class: 'hc-record__text', text: 'New record' }),
    ]);
    this.retryBtn = button('hc-btn hc-btn--primary', 'Retry', () => this.actions.retry(this.tier));
    this.copyBtn = button('hc-btn hc-btn--ghost hc-results__copy', 'Copy playtest report', () => this.actions.copyReport(this.copyBtn));

    const verdict = h('div', { class: 'hc-results__verdict' }, [
      this.eyebrow,
      this.heading,
      ornamentRule('hc-results__rule'),
      this.sub,
      this.seal,
      h('div', { class: 'hc-results__actions' }, [
        this.retryBtn,
        h('div', { class: 'hc-results__row' }, [
          button('hc-btn', 'Change tier', () => this.actions.changeTier()),
          button('hc-btn', 'Title', () => this.actions.title()),
        ]),
        this.copyBtn,
      ]),
    ]);

    const rows = STAT_ROWS.map((r) => {
      const v = h('td', { class: 'hc-stats__value' });
      this.values.push(v);
      return h('tr', {}, [h('th', { scope: 'row', class: 'hc-stats__label', text: r.label }), v]);
    });
    this.best = h('p', { class: 'hc-results__best' });
    const stats = h('div', { class: 'hc-panel hc-grain hc-results__stats' }, [
      h('table', { class: 'hc-stats' }, [h('caption', { class: 'hc-visually-hidden', text: 'Run statistics' }), h('tbody', {}, rows)]),
      this.best,
    ]);

    this.el.appendChild(h('div', { class: 'hc-results' }, [verdict, stats]));
  }

  show(s: RunSummary, records: LabRecords | null): void {
    this.tier = s.tier;
    const tier = tierInfo(s.tier);
    const victory = s.outcome === 'victory';
    this.el.classList.toggle('is-victory', victory);
    this.el.classList.toggle('is-defeat', !victory);
    this.eyebrow.textContent = `${tier.name} · Lv ${tier.level}`;
    this.heading.textContent = victory ? 'Victory' : 'Fallen';
    this.sub.textContent = victory
      ? `The Ashen Vigil is broken in ${formatDuration(s.timeSec)}.`
      : s.wave > 0 ? `The courtyard claims you on wave ${s.wave} of ${s.totalWaves}.` : 'The courtyard claims you before the first wave.';
    this.seal.hidden = !s.newRecord;
    STAT_ROWS.forEach((r, i) => { this.values[i].textContent = r.value(s); });

    const bestWave = records ? records.bestWave[s.tier] : 0;
    const fastest = records ? records.fastestVictorySec[s.tier] : null;
    const parts: string[] = [];
    if (bestWave > 0) parts.push(`best wave ${bestWave}`);
    if (fastest !== null) parts.push(`fastest victory ${formatDuration(fastest)}`);
    this.best.textContent = parts.length > 0 ? `Personal best as ${tier.name}: ${parts.join(' · ')}` : '';
    this.best.hidden = parts.length === 0;
  }

  initialFocus(): HTMLElement | null { return this.retryBtn; }

  back(): void { this.actions.title(); }
}
