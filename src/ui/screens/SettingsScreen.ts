/**
 * Settings screen: every Settings field (see settings/fields.ts), grouped into tabs (Audio, Combat, Controls,
 * Display and, M2, Loot) with large sliders, switches, steppers and segmented controls, plus custom tabs
 * supplied by the UiManager (Device tests). Every change is reported immediately through `change`
 * (applied live by the shell; persisted by the UiManager). The Loot steppers offer "Set to my level − 3"
 * (SPEC §7.12), which reads the hero's level through `heroLevel` (disabled without a hero).
 */
import type { Settings } from '../../app/contracts';
import { button, h, uid } from '../dom';
import { choiceIndex, levelMinus3, SETTINGS_GROUPS, type ChoiceField, type SettingsField } from '../settings/fields';
import { makeArmed, type ArmedButton } from '../widgets/armed';
import { Segmented } from '../widgets/Segmented';
import { Slider } from '../widgets/Slider';
import { Stepper } from '../widgets/Stepper';
import { Switch } from '../widgets/Switch';
import { Screen } from './Screen';
import '../styles/settings.css';

export interface SettingsActions {
  /** A field changed; `commit` is false while a slider is still being dragged. */
  change(patch: Partial<Settings>, commit: boolean): void;
  restoreDefaults(): void;
  back(): void;
  /** M2: the hero's level for "Set to my level − 3", or null (no hero). */
  heroLevel?(): number | null;
}

type Binding = (s: Settings) => void;

/** A tab whose panel is built outside the settings schema (e.g. Device tests). */
export interface ExtraTab {
  label: string;
  el: HTMLElement;
  /** Called whenever the tab is shown. */
  onShow?(): void;
  /** Called when the tab is left or the screen closes. */
  onHide?(): void;
}

export class SettingsScreen extends Screen {
  private readonly tabs: HTMLButtonElement[] = [];
  private readonly panels: HTMLElement[] = [];
  private readonly bindings: Binding[] = [];
  private readonly reset: ArmedButton;
  private readonly backBtn: HTMLButtonElement;
  private active = 0;
  private readonly extras: (ExtraTab | null)[] = [];

  constructor(private readonly actions: SettingsActions, initial: Settings, extraTabs: readonly ExtraTab[] = []) {
    super('settings', 'Settings');
    this.el.classList.add('hc-scrim');

    this.backBtn = button('hc-btn hc-btn--ghost hc-back', '', () => this.actions.back(), { 'aria-label': 'Back' });
    this.backBtn.innerHTML = '<svg class="hc-btn__chev" viewBox="0 0 14 14" aria-hidden="true"><path d="M9 2 L4 7 L9 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg><span>Back</span>';
    const resetBtn = h('button', { type: 'button', class: 'hc-btn hc-btn--ghost hc-settings__reset' });
    this.reset = makeArmed(resetBtn, 'Restore defaults', 'Confirm restore', () => this.actions.restoreDefaults());

    const head = h('header', { class: 'hc-settings__head' }, [
      this.backBtn,
      h('h2', { class: 'hc-h2', id: this.titleId, text: 'Settings' }),
      resetBtn,
    ]);

    const tablist = h('div', { class: 'hc-tabs', role: 'tablist', 'aria-orientation': 'vertical', 'aria-label': 'Settings sections' });
    const panelsEl = h('div', { class: 'hc-settings__panels' });
    const addTab = (label: string, fill: (panel: HTMLElement) => void, extra: ExtraTab | null): void => {
      const i = this.tabs.length;
      const tabId = uid('hc-tab');
      const panelId = uid('hc-panel');
      const tab = button('hc-tab', label, () => this.selectTab(i, false), {
        role: 'tab', id: tabId, 'aria-controls': panelId, 'aria-selected': 'false',
      });
      // Automatic activation: focusing a tab (arrow keys, gamepad) shows its panel.
      tab.addEventListener('focus', () => { if (this.active !== i) this.selectTab(i, false); });
      const panel = h('div', { class: 'hc-settings__panel', role: 'tabpanel', id: panelId, 'aria-labelledby': tabId, hidden: true });
      fill(panel);
      tablist.appendChild(tab);
      panelsEl.appendChild(panel);
      this.tabs.push(tab);
      this.panels.push(panel);
      this.extras.push(extra);
    };
    for (const group of SETTINGS_GROUPS) addTab(group.label, (panel) => { for (const field of group.fields) panel.appendChild(this.row(field)); }, null);
    for (const extra of extraTabs) addTab(extra.label, (panel) => panel.appendChild(extra.el), extra);

    const panelEl = h('div', { class: 'hc-panel hc-grain hc-settings' }, [head, h('div', { class: 'hc-settings__body' }, [tablist, panelsEl])]);
    this.el.appendChild(panelEl);
    this.selectTab(0, false);
    this.sync(initial);
  }

  /** Reflect `s` in every control (no callbacks fire). */
  sync(s: Settings): void {
    for (const bind of this.bindings) bind(s);
  }

  initialFocus(): HTMLElement | null { return this.tabs[this.active] ?? this.backBtn; }

  back(): void { this.actions.back(); }

  protected override onOpen(): void {
    this.extras[this.active]?.onShow?.();
    this.refreshLevelButtons();
  }

  private readonly levelButtons: HTMLButtonElement[] = [];

  /** Enable "Set to my level − 3" only when a hero exists (its label names the value it sets). */
  private refreshLevelButtons(): void {
    const lv = this.actions.heroLevel?.() ?? null;
    for (const b of this.levelButtons) {
      b.disabled = lv === null;
      b.textContent = lv === null ? 'Set to my level − 3' : `Set to my level − 3 (${Math.max(0, lv - 3)})`;
    }
  }

  protected override onClose(): void {
    this.reset.disarm();
    this.extras[this.active]?.onHide?.();
  }

  /** Show tab `i` (0-based, in display order). */
  showTab(i: number): void {
    if (i >= 0 && i < this.tabs.length) this.selectTab(i, false);
  }

  get tabCount(): number { return this.tabs.length; }

  private selectTab(i: number, focus: boolean): void {
    const prev = this.active;
    this.active = i;
    if (prev !== i) this.extras[prev]?.onHide?.();
    this.tabs.forEach((t, j) => {
      const on = i === j;
      t.setAttribute('aria-selected', on ? 'true' : 'false');
      t.classList.toggle('is-on', on);
      t.tabIndex = on ? 0 : -1;
      this.panels[j].hidden = !on;
    });
    this.panels[i].scrollTop = 0;
    if (this.isOpen && prev !== i) this.extras[i]?.onShow?.();
    if (focus) this.tabs[i].focus({ preventScroll: true });
  }

  private row(field: SettingsField): HTMLElement {
    const labelId = uid('hc-lbl');
    const text = h('div', { class: 'hc-row__text' }, [
      h('span', { class: 'hc-row__label', id: labelId, text: field.label }),
      field.hint ? h('span', { class: 'hc-row__hint', text: field.hint }) : null,
    ]);
    let control: HTMLElement;
    switch (field.kind) {
      case 'slider': {
        const slider = new Slider({
          min: field.min, max: field.max, step: field.step, labelledBy: labelId, format: field.format,
          onInput: (v) => this.actions.change({ [field.key]: v } as Partial<Settings>, false),
          onCommit: (v) => this.actions.change({ [field.key]: v } as Partial<Settings>, true),
        });
        this.bindings.push((s) => slider.set(s[field.key]));
        control = slider.el;
        break;
      }
      case 'toggle': {
        const sw = new Switch(labelId, (on) => this.actions.change({ [field.key]: on } as Partial<Settings>, true));
        this.bindings.push((s) => sw.set(s[field.key]));
        control = sw.el;
        break;
      }
      case 'stepper': {
        const st = new Stepper({
          min: field.min, max: field.max, step: field.step, labelledBy: labelId, format: field.format,
          onChange: (v) => this.actions.change({ [field.key]: v } as Partial<Settings>, true),
        });
        this.bindings.push((s) => st.set(s[field.key]));
        if (field.levelShortcut) {
          const lvBtn = button('hc-btn hc-stepper__level', 'Set to my level − 3', () => {
            const lv = this.actions.heroLevel?.() ?? null;
            if (lv !== null) st.commit(levelMinus3(lv, field));
          });
          this.levelButtons.push(lvBtn);
          control = h('div', { class: 'hc-stepper__wrap' }, [st.el, lvBtn]);
        } else control = st.el;
        break;
      }
      case 'choice': {
        const f: ChoiceField = field;
        const seg = new Segmented(labelId, f.options, (v) => this.actions.change({ [f.key]: v } as Partial<Settings>, true));
        this.bindings.push((s) => seg.select(choiceIndex(f, s[f.key])));
        control = seg.el;
        break;
      }
    }
    return h('div', { class: `hc-row hc-row--${field.kind}` }, [text, h('div', { class: 'hc-row__control' }, [control])]);
  }
}
