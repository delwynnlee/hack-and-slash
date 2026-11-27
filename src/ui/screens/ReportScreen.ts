/**
 * Report screen: one playtest report (or a finished performance soak) as selectable Markdown, with
 * Copy and Back. It is also the clipboard fallback: when the browser refuses to copy, the same text
 * opens here, selected, with a note to use the system Copy.
 *
 * Layout: header (Back · eyebrow + title · Copy), an optional summary strip (soak verdict lines), and
 * a read-only monospace textarea that scrolls on its own (user-select re-enabled for it alone).
 */
import { copyText, flashLabel } from '../clipboard';
import { button, h } from '../dom';
import { Screen } from './Screen';
import '../styles/report.css';

export interface ReportView {
  eyebrow: string;
  title: string;
  text: string;
  /** Short lines above the text (soak verdict, 60 fps check). */
  summary?: readonly { label: string; value: string; tone?: 'good' | 'warn' | 'bad' }[];
  /** Shown when the text is here because copying failed. */
  copyFailed?: boolean;
  /** Back button label (default "Back"). */
  backLabel?: string;
}

export interface ReportActions {
  back(): void;
}

export class ReportScreen extends Screen {
  private readonly eyebrowEl: HTMLElement;
  private readonly titleEl: HTMLElement;
  private readonly summaryEl: HTMLElement;
  private readonly noteEl: HTMLElement;
  private readonly textEl: HTMLTextAreaElement;
  private readonly copyBtn: HTMLButtonElement;
  private readonly backBtn: HTMLButtonElement;
  private readonly backText: HTMLElement;

  constructor(private readonly actions: ReportActions, private readonly win: Window) {
    super('report', 'Playtest report');
    this.el.classList.add('hc-scrim');
    this.backText = h('span', { text: 'Back' });
    this.backBtn = button('hc-btn hc-btn--ghost hc-back', '', () => this.actions.back(), { 'aria-label': 'Back' });
    this.backBtn.innerHTML = '<svg class="hc-btn__chev" viewBox="0 0 14 14" aria-hidden="true"><path d="M9 2 L4 7 L9 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    this.backBtn.appendChild(this.backText);
    this.copyBtn = button('hc-btn hc-report__copy', 'Copy', () => this.copy());
    this.eyebrowEl = h('span', { class: 'hc-eyebrow' });
    this.titleEl = h('h2', { class: 'hc-h2 hc-report__title', id: this.titleId });
    this.summaryEl = h('dl', { class: 'hc-report__summary' });
    this.noteEl = h('p', { class: 'hc-note hc-report__note', role: 'status', 'aria-live': 'polite' });
    this.textEl = h('textarea', { class: 'hc-report__text', readonly: true, spellcheck: 'false', 'aria-labelledby': this.titleId });
    this.textEl.addEventListener('focus', () => this.selectAll());
    const head = h('header', { class: 'hc-report__head' }, [
      this.backBtn,
      h('div', { class: 'hc-report__heading' }, [this.eyebrowEl, this.titleEl]),
      this.copyBtn,
    ]);
    this.el.appendChild(h('div', { class: 'hc-panel hc-grain hc-report' }, [head, this.summaryEl, this.noteEl, this.textEl]));
  }

  show(v: ReportView): void {
    this.eyebrowEl.textContent = v.eyebrow;
    this.titleEl.textContent = v.title;
    this.backText.textContent = v.backLabel ?? 'Back';
    this.textEl.value = v.text;
    this.textEl.scrollTop = 0;
    this.summaryEl.replaceChildren();
    for (const line of v.summary ?? []) {
      this.summaryEl.append(
        h('dt', { text: line.label }),
        h('dd', { class: line.tone ? `is-${line.tone}` : '', text: line.value }),
      );
    }
    this.summaryEl.hidden = !v.summary || v.summary.length === 0;
    this.noteEl.textContent = v.copyFailed
      ? 'This browser blocked copying. The text below is selected: use the system Copy (or tap and hold → Select All → Copy).'
      : 'Copy pastes this report into PLAYTEST_LOG.md; it is also kept under Settings → Device tests.';
    this.noteEl.classList.toggle('is-warn', !!v.copyFailed);
  }

  /** The report text currently shown. */
  get text(): string { return this.textEl.value; }

  initialFocus(): HTMLElement | null { return this.copyBtn; }

  back(): void { this.actions.back(); }

  protected override onOpen(): void {
    if (this.noteEl.classList.contains('is-warn')) {
      this.win.setTimeout(() => {
        this.textEl.focus({ preventScroll: true });
        this.selectAll();
      }, 60);
    }
  }

  private selectAll(): void {
    try { this.textEl.setSelectionRange(0, this.textEl.value.length); } catch { /* detached */ }
  }

  private copy(): void {
    void copyText(this.textEl.value, this.win).then((ok) => {
      if (ok) {
        flashLabel(this.copyBtn, 'Copied');
        return;
      }
      this.noteEl.textContent = 'This browser blocked copying. The text below is selected: use the system Copy.';
      this.noteEl.classList.add('is-warn');
      this.textEl.focus({ preventScroll: true });
      this.selectAll();
    });
  }
}
