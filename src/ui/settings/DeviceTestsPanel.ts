/**
 * Settings → Device tests: the tools for an iPhone playtest that the installed Home-Screen app can
 * reach without URL parameters.
 *
 *  - Performance soak (M1 criterion 9): length 5 / 15 / 30 min and Start. It plays The Ascendant on
 *    wave 10 with an autoplay bot at the CURRENT Visual effects and Resolution settings. Started from
 *    the pause menu it abandons the run, so Start is two-step there.
 *  - Recent playtest reports: the last ten run / soak reports (kept across app kills), each with
 *    Copy and View.
 *  - Build id and whether storage is durable.
 */
import type { ReportEntry } from '../../persist/reports';
import { copyText, flashLabel } from '../clipboard';
import { button, h, uid } from '../dom';
import { Segmented } from '../widgets/Segmented';

export interface DeviceTestsActions {
  startSoak(minutes: number): void;
  /** Show one stored report (ReportScreen). `copyFailed` when it opens as the copy fallback. */
  viewReport(entry: ReportEntry, copyFailed: boolean): void;
}

export interface DeviceTestsInfo {
  build: string;
  storageDurable: boolean;
  /** Effects setting the soak will use (shown in the description). */
  effects: string;
  /** `?soakMinutes` override, if any. */
  minutesOverride: number | null;
}

const DURATIONS = [5, 15, 30] as const;

function when(epochMs: number): string {
  const d = new Date(epochMs);
  const p = (n: number): string => (n < 10 ? `0${n}` : String(n));
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export class DeviceTestsPanel {
  readonly el: HTMLElement;
  private readonly list: HTMLElement;
  private readonly soakHint: HTMLElement;
  private readonly startBtn: HTMLButtonElement;
  private armedTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly buildEl: HTMLElement;
  private minutes = 30;
  private inRun = false;

  constructor(private readonly actions: DeviceTestsActions, private readonly win: Window) {
    const lenLabel = uid('hc-lbl');
    const seg = new Segmented(lenLabel, DURATIONS.map((m) => ({ value: m, label: `${m} min` })), (m) => { this.minutes = m; this.disarm(); });
    seg.select(DURATIONS.indexOf(30));
    this.soakHint = h('span', { class: 'hc-row__hint' });
    // Outside a run Start starts at once; during a run (opened from the pause menu) it needs a second press.
    this.startBtn = button('hc-btn hc-btn--primary hc-dev__start', 'Start soak', () => {
      if (!this.inRun || this.armedTimer !== null) {
        this.disarm();
        this.actions.startSoak(this.minutes);
        return;
      }
      this.startBtn.textContent = 'Quit run and start';
      this.startBtn.classList.add('hc-btn--armed');
      this.armedTimer = setTimeout(() => this.disarm(), 3000);
    });
    this.startBtn.addEventListener('blur', () => this.disarm());

    this.list = h('div', { class: 'hc-dev__reports', role: 'list' });
    this.buildEl = h('span', { class: 'hc-row__hint hc-dev__build' });

    this.el = h('div', { class: 'hc-dev' }, [
      h('div', { class: 'hc-dev__section' }, [
        h('span', { class: 'hc-eyebrow', text: 'Device tests' }),
        h('h3', { class: 'hc-h3', text: 'Performance soak' }),
        this.soakHint,
      ]),
      h('div', { class: 'hc-row hc-row--choice' }, [
        h('div', { class: 'hc-row__text' }, [
          h('span', { class: 'hc-row__label', id: lenLabel, text: 'Length of play' }),
          h('span', { class: 'hc-row__hint', text: 'Criterion 9: 30 min at Medium, 5 min at High' }),
        ]),
        h('div', { class: 'hc-row__control' }, [seg.el]),
      ]),
      h('div', { class: 'hc-dev__actions' }, [this.startBtn]),
      h('div', { class: 'hc-dev__section hc-dev__section--reports' }, [
        h('h3', { class: 'hc-h3', text: 'Recent playtest reports' }),
        h('span', { class: 'hc-row__hint', text: 'The last ten runs and soaks, kept even if the app is closed. Copy one, then paste it into PLAYTEST_LOG.md.' }),
      ]),
      this.list,
      h('div', { class: 'hc-dev__section hc-dev__section--build' }, [h('h3', { class: 'hc-h3', text: 'Build' }), this.buildEl]),
    ]);
  }

  /** Refresh texts and the report list (called when the tab is shown). */
  refresh(info: DeviceTestsInfo, entries: readonly ReportEntry[], inRun: boolean): void {
    this.inRun = inRun;
    this.disarm();
    const override = info.minutesOverride !== null ? ` Length overridden by ?soakMinutes=${info.minutesOverride}.` : '';
    this.soakHint.textContent = `Plays The Ascendant on wave 10 with an autoplay bot, in a loop, at your current Visual effects (${info.effects}) `
      + `and Resolution. Keeps the screen awake where iOS allows. Not recorded as a lab record; the report opens at the end.${override}`
      + (inRun ? ' Starting it abandons the current run.' : '');
    this.buildEl.textContent = `${info.build} · storage ${info.storageDurable ? 'durable' : 'in memory only (private browsing?)'}`;
    this.list.replaceChildren();
    if (entries.length === 0) {
      this.list.appendChild(h('p', { class: 'hc-note hc-dev__empty', text: 'No reports yet. A report is kept when a run ends, pauses or the app goes to the background.' }));
      return;
    }
    for (const e of entries) {
      const copy = button('hc-btn hc-dev__mini', 'Copy', () => {
        void copyText(e.text, this.win).then((ok) => {
          if (ok) flashLabel(copy, 'Copied');
          else this.actions.viewReport(e, true);
        });
      });
      const view = button('hc-btn hc-dev__mini', 'View', () => this.actions.viewReport(e, false));
      this.list.appendChild(h('div', { class: 'hc-dev__report', role: 'listitem' }, [
        h('div', { class: 'hc-row__text' }, [
          h('span', { class: 'hc-row__label', text: e.title || (e.kind === 'soak' ? 'Performance soak' : 'Run') }),
          h('span', { class: 'hc-row__hint', text: when(e.savedAt) }),
        ]),
        h('div', { class: 'hc-dev__buttons' }, [copy, view]),
      ]));
    }
  }

  /** Return Start to its unarmed label (tab or screen closed, length changed). */
  disarm(): void {
    if (this.armedTimer !== null) clearTimeout(this.armedTimer);
    this.armedTimer = null;
    this.startBtn.textContent = 'Start soak';
    this.startBtn.classList.remove('hc-btn--armed');
  }
}
