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
 *
 * M2 (SPEC §7.12, §9; UI here, the callbacks behind it are F's):
 *  - Dungeon bake probe (Inc 1 chamber probe, ≈ 10 s, menu only): rows of median / max ms per floor resolution,
 *    the peak RenderTexture MB and whether the 32 MB cap stopped it.
 *  - Preview features: one switch per feature in 'preview' state (this device's opt-in, localStorage
 *    `hc.preview`); features that are 'on' for everyone are listed as such.
 *  - Storage: characters per key, the total, `navigator.storage.estimate()`, and "Delete old playtest reports"
 *    (armed; keeps the newest KEEP_REPORTS).
 *
 * Inc 3 (SPEC §7.7, §3.7; E + F): "Try a reveal (not saved)" — **Legendary** / **Mythic** (`.hc-dev__reveal[data-rarity]`,
 * ≥ 44 pt, side by side): the shell starts a throwaway world on an in-memory hero with one veiled drop of that rarity
 * beside it (`UiCallbacks.onTryReveal`); nothing is saved and the report flags "debug drops: yes". Not from a running
 * game (opened from the pause menu): it would abandon the run, so the buttons are disabled there with a note, as the bake
 * probe is. A single press (not destructive outside a run, so no two-press).
 */
import type { BakeProbeResult, FeatureId, PreviewFeatureRow } from '../../app/contracts';
import type { ReportEntry } from '../../persist/reports';
import type { StorageUsage } from '../types';
import { copyText, flashLabel } from '../clipboard';
import { button, h, uid } from '../dom';
import { ARM_MS, armClock, inArmGuard, makeArmed, type ArmedButton } from '../widgets/armed';
import { Segmented } from '../widgets/Segmented';
import { Switch } from '../widgets/Switch';

export interface DeviceTestsActions {
  startSoak(minutes: number): void;
  /** Show one stored report (ReportScreen). `copyFailed` when it opens as the copy fallback. */
  viewReport(entry: ReportEntry, copyFailed: boolean): void;
  // ── M2 (optional so the panel still builds without them) ──
  bakeProbe?(): Promise<BakeProbeResult>;
  previewFeatures?(): readonly PreviewFeatureRow[];
  setPreviewFeature?(id: FeatureId, on: boolean): void;
  storageUsage?(): StorageUsage;
  deleteOldReports?(keepNewest: number): number;
  /** Inc 3: "Try a reveal (not saved)" (inside the tap; the UiManager hides the menus, then calls onTryReveal). */
  tryReveal?(rarity: RevealRarity): void;
}

/** The rarities "Try a reveal" offers (SPEC §7.7). */
export type RevealRarity = 'legendary' | 'mythic';
export const REVEAL_RARITIES: readonly { rarity: RevealRarity; label: string }[] = [
  { rarity: 'legendary', label: 'Legendary' }, { rarity: 'mythic', label: 'Mythic' },
];
/** The section's words (tests and the preview read them). */
export const TRY_REVEAL_TITLE = 'Try a reveal (not saved)';
export const TRY_REVEAL_HINT = 'Starts a short test room with one veiled relic next to your hero, so its beam and the reveal can be seen. '
  + 'Tap the relic to reveal it. Nothing is saved and nothing is kept; leave from the pause menu to return to the title. '
  + 'The playtest report notes "debug drops: yes".';
export const TRY_REVEAL_IN_RUN = 'Open Device tests from the title screen to try a reveal (it would end the current run).';

/** "Delete old playtest reports" keeps this many. */
export const KEEP_REPORTS = 3;

const kchars = (n: number): string => (n >= 1000 ? `${(n / 1000).toFixed(1)} K` : String(n));
const mb = (bytes: number): string => `${(bytes / (1024 * 1024)).toFixed(1)} MB`;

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
  private armedAt = 0;
  private readonly buildEl: HTMLElement;
  private minutes = 30;
  private inRun = false;
  // ── M2 ──
  private readonly probeBtn: HTMLButtonElement;
  private readonly probeOut: HTMLElement;
  private probing = false;
  private readonly previewList: HTMLElement;
  private readonly storageOut: HTMLElement;
  private readonly deleteBtn: HTMLButtonElement;
  private readonly deleteArmed: ArmedButton;
  // ── Inc 3 ──
  private readonly revealBtns: HTMLButtonElement[] = [];
  private readonly revealNote: HTMLElement;

  constructor(private readonly actions: DeviceTestsActions, private readonly win: Window) {
    const lenLabel = uid('hc-lbl');
    const seg = new Segmented(lenLabel, DURATIONS.map((m) => ({ value: m, label: `${m} min` })), (m) => { this.minutes = m; this.disarm(); });
    seg.select(DURATIONS.indexOf(30));
    this.soakHint = h('span', { class: 'hc-row__hint' });
    // Outside a run Start starts at once; during a run (opened from the pause menu) it needs a second press, which a
    // double tap (< ARM_GUARD_MS after arming) does not give (QA Q19, the same guard as widgets/armed.ts).
    this.startBtn = button('hc-btn hc-btn--primary hc-dev__start', 'Start soak', () => {
      if (this.armedTimer !== null && inArmGuard(this.armedAt)) return;
      if (!this.inRun || this.armedTimer !== null) {
        this.disarm();
        this.actions.startSoak(this.minutes);
        return;
      }
      this.startBtn.textContent = 'Quit run and start';
      this.startBtn.classList.add('hc-btn--armed');
      this.armedAt = armClock();
      this.armedTimer = setTimeout(() => this.disarm(), ARM_MS);
    });
    this.startBtn.addEventListener('blur', () => this.disarm());

    this.list = h('div', { class: 'hc-dev__reports', role: 'list' });
    this.buildEl = h('span', { class: 'hc-row__hint hc-dev__build' });

    this.probeBtn = button('hc-btn hc-btn--primary hc-dev__probe', 'Run the bake probe', () => this.runProbe());
    this.probeOut = h('div', { class: 'hc-dev__probe-out', 'aria-live': 'polite' });
    this.previewList = h('div', { class: 'hc-dev__preview', role: 'list' });
    this.storageOut = h('div', { class: 'hc-dev__storage' });
    this.deleteBtn = h('button', { type: 'button', class: 'hc-btn hc-dev__delete' });
    this.deleteArmed = makeArmed(this.deleteBtn, 'Delete old playtest reports', `Delete all but the newest ${KEEP_REPORTS}?`, () => this.deleteReports());
    this.revealNote = h('p', { class: 'hc-note hc-dev__reveal-note', hidden: true, text: TRY_REVEAL_IN_RUN });
    for (const r of REVEAL_RARITIES) {
      this.revealBtns.push(button(`hc-btn hc-dev__reveal${r.rarity === 'legendary' ? ' hc-btn--primary' : ''}`, r.label, () => this.tryReveal(r.rarity), {
        'data-rarity': r.rarity, 'aria-label': `${TRY_REVEAL_TITLE}: ${r.label}`,
      }));
    }
    const m2: HTMLElement[] = [];
    if (actions.tryReveal) {
      m2.push(
        h('div', { class: 'hc-dev__section' }, [
          h('span', { class: 'hc-eyebrow', text: 'Device tests' }),
          h('h3', { class: 'hc-h3', text: TRY_REVEAL_TITLE }),
          h('span', { class: 'hc-row__hint', text: TRY_REVEAL_HINT }),
        ]),
        h('div', { class: 'hc-dev__actions hc-dev__reveals' }, this.revealBtns),
        this.revealNote,
      );
    }
    if (actions.bakeProbe) {
      m2.push(
        h('div', { class: 'hc-dev__section' }, [
          h('span', { class: 'hc-eyebrow', text: 'Device tests' }),
          h('h3', { class: 'hc-h3', text: 'Dungeon bake probe' }),
          h('span', { class: 'hc-row__hint', text: 'Bakes a test chamber at three resolutions to measure this phone for the dungeon renderer. About 10 seconds; keep the phone still. The numbers go into the next playtest report.' }),
        ]),
        h('div', { class: 'hc-dev__actions' }, [this.probeBtn]),
        this.probeOut,
      );
    }
    if (actions.previewFeatures) {
      m2.push(
        h('div', { class: 'hc-dev__section' }, [
          h('h3', { class: 'hc-h3', text: 'Preview features' }),
          h('span', { class: 'hc-row__hint', text: 'Turn on features that are still being tested, on this device only. The title screen updates when you go back.' }),
        ]),
        this.previewList,
      );
    }
    if (actions.storageUsage) {
      m2.push(
        h('div', { class: 'hc-dev__section' }, [h('h3', { class: 'hc-h3', text: 'Storage' })]),
        this.storageOut,
        h('div', { class: 'hc-dev__actions' }, [this.deleteBtn]),
      );
    }

    this.el = h('div', { class: 'hc-dev' }, [
      ...m2,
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
    this.refreshM2();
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

  /** M2 sections: preview switches, storage usage, probe availability; Inc 3: the reveal buttons (never during a run). */
  private refreshM2(): void {
    const a = this.actions;
    this.probeBtn.disabled = this.probing || this.inRun;
    for (const b of this.revealBtns) b.disabled = this.inRun || !a.tryReveal;
    this.revealNote.hidden = !this.inRun;
    if (this.inRun && !this.probing && this.probeOut.childElementCount === 0) {
      this.probeOut.replaceChildren(h('p', { class: 'hc-note', text: 'Open Device tests from the title screen to run the probe (never during play).' }));
    }
    if (a.previewFeatures) {
      const rows = a.previewFeatures().filter((r) => r.state !== 'off');
      this.previewList.replaceChildren();
      if (rows.length === 0) this.previewList.appendChild(h('p', { class: 'hc-note', text: 'No preview features in this build.' }));
      for (const r of rows) {
        const lbl = uid('hc-lbl');
        const sw = new Switch(lbl, (on) => { a.setPreviewFeature?.(r.id, on); this.refreshM2(); });
        sw.set(r.enabled);
        if (r.state === 'on') sw.el.disabled = true;
        this.previewList.appendChild(h('div', { class: 'hc-row hc-row--toggle', role: 'listitem', 'data-feature': r.id }, [
          h('div', { class: 'hc-row__text' }, [
            h('span', { class: 'hc-row__label', id: lbl, text: r.label }),
            h('span', { class: 'hc-row__hint', text: r.state === 'on' ? 'On for everyone in this build' : r.optedIn ? 'Preview: on for this device' : 'Preview: off' }),
          ]),
          h('div', { class: 'hc-row__control' }, [sw.el]),
        ]));
      }
    }
    if (a.storageUsage) {
      let u: StorageUsage;
      try { u = a.storageUsage(); } catch { u = { keys: [], totalChars: 0, estimateBytes: null, quotaBytes: null }; }
      const lines = u.keys.slice().sort((x, y) => y.chars - x.chars).map((k) => h('div', { class: 'hc-dev__kv' }, [h('span', { text: k.key }), h('span', { text: `${kchars(k.chars)} chars` })]));
      lines.push(h('div', { class: 'hc-dev__kv hc-dev__kv--total' }, [h('span', { text: 'Total' }), h('span', { text: `${kchars(u.totalChars)} chars` })]));
      if (u.estimateBytes !== null) {
        lines.push(h('div', { class: 'hc-dev__kv' }, [h('span', { text: 'Browser estimate' }), h('span', { text: `${mb(u.estimateBytes)}${u.quotaBytes !== null ? ` of ${mb(u.quotaBytes)}` : ''}` })]));
      }
      this.storageOut.replaceChildren(...lines);
      this.deleteBtn.disabled = !a.deleteOldReports;
    }
  }

  /** Inc 3: "Try a reveal" (only outside a run; the button is disabled during one). */
  private tryReveal(rarity: RevealRarity): void {
    if (this.inRun) return;
    this.actions.tryReveal?.(rarity);
  }

  private runProbe(): void {
    const probe = this.actions.bakeProbe;
    if (!probe || this.probing) return;
    this.probing = true;
    this.probeBtn.disabled = true;
    this.probeBtn.textContent = 'Probing…';
    this.probeOut.replaceChildren(h('p', { class: 'hc-note', text: 'Keep the phone still…' }));
    const done = (): void => {
      this.probing = false;
      this.probeBtn.disabled = this.inRun;
      this.probeBtn.textContent = 'Run the bake probe';
    };
    let p: Promise<BakeProbeResult>;
    try { p = probe(); } catch (e) { p = Promise.reject(e); }
    p.then((r) => { done(); this.showProbe(r); }, (e: unknown) => {
      done();
      this.probeOut.replaceChildren(h('p', { class: 'hc-note hc-dev__err', text: `The probe failed: ${e instanceof Error ? e.message : String(e)}` }));
    });
  }

  /** Show a probe result (also used by tests and the preview). */
  showProbe(r: BakeProbeResult): void {
    const head = h('tr', {}, ['Bake', 'Res', 'Median', 'Max'].map((t) => h('th', { scope: 'col', text: t })));
    const rows = r.rows.map((row) => h('tr', {}, [
      h('td', { text: row.label }), h('td', { text: `${row.res}×` }), h('td', { text: `${row.medianMs.toFixed(1)} ms` }), h('td', { text: `${row.maxMs.toFixed(1)} ms` }),
    ]));
    this.probeOut.replaceChildren(
      r.rows.length > 0 ? h('table', { class: 'hc-dev__table' }, [h('thead', {}, [head]), h('tbody', {}, rows)]) : h('p', { class: 'hc-note', text: 'No rows were measured in this build.' }),
      h('p', { class: 'hc-row__hint', text: `Peak render textures ${r.peakRtMB.toFixed(1)} MB${r.capped ? ' · stopped early at the 32 MB cap' : ''}. Copy the playtest report to send these numbers.` }),
    );
  }

  private deleteReports(): void {
    const n = this.actions.deleteOldReports?.(KEEP_REPORTS) ?? 0;
    this.storageOut.insertBefore(h('p', { class: 'hc-note', text: n > 0 ? `Removed ${n} old ${n === 1 ? 'report' : 'reports'}.` : 'Nothing to remove.' }), this.storageOut.firstChild);
    setTimeout(() => this.refreshM2(), 0);
  }

  /** Return Start to its unarmed label (tab or screen closed, length changed). */
  disarm(): void {
    this.deleteArmed.disarm();
    if (this.armedTimer !== null) clearTimeout(this.armedTimer);
    this.armedTimer = null;
    this.startBtn.textContent = 'Start soak';
    this.startBtn.classList.remove('hc-btn--armed');
  }
}
