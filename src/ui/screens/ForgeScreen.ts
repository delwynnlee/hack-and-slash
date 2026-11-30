/**
 * The Forge (SPEC §7.9; Inc 2 Salvage + Enhance, flag `forge`; reached from the Chapel). Thumb column (mirrored when
 * left-handed; geometry from the pure `ui/expedition/layout.ts forgeLayout`, tested by tests/ui-forge.test.ts): row 1
 * tabs Salvage · Enhance, the Bag · Worn view (Enhance only), ✕; the inventory's 8 × 5 grid at pitch 44; the action bar
 * (Salvage: Select junk · All Commons · the armed "Salvage 7 → +31 Ash · +1 Ember"; Enhance: "Enhance +3 · 90 Ash").
 * Far side, read-only: the wallet with the "Not saved" seal and the detail (the salvage preview, or the Enhance before →
 * after rows, the exact cost and the ladder +1…+10). Words come from the pure `ui/expedition/forge.ts`.
 *
 * Every operation goes through `InventoryActions.salvage / enhance` (C's ProfileService; the shell saves at the Chapel's
 * safe point) and then re-reads the ProfileView. C7 Forge decisions (SPEC §9 (d)) are logged after a successful
 * operation: one per Rare+ item salvaged (`salvageDecisions`), and an Enhance while another item could also be
 * enhanced (`enhanceAlternative`). A read-only profile locks both actions; a failing save disables them (§7.13).
 *
 * Selectors: .hc-screen--forge, .hc-forge__tab[data-tab="salvage|enhance"], .hc-forge__view[data-view="bag|worn"],
 * .hc-forge__close, .hc-forge__cell, .hc-forge__junk, .hc-forge__commons, .hc-forge__salvage, .hc-forge__enhance.
 */
import type { ProfileView } from '../../meta/types';
import type { ItemInstance } from '../../sim/items/types';
import { button, h } from '../dom';
import { ArmedPress, place, readSafe, tapMetrics } from '../expedition/dom';
import {
  commonSelection, enhanceAlternative, enhanceDetail, forgeCells, forgeSeal, junkSelection, pruneSelection, salvageBar, salvageDecisions,
  salvageSummary, toggleSelection, walletText, wornUids, type ForgeCell, type ForgeTab, type ForgeView,
} from '../expedition/forge';
import { forgeLayout, type ForgeLayout } from '../expedition/layout';
import { itemTitle } from '../../sim/items/describe';
import { makeIconTarget, type IconHub, type IconTarget } from '../items/icons';
import type { InventoryActions, OpResult, UiMetric } from '../types';
import { Screen } from './Screen';
import '../styles/inventory.css';
import '../styles/expedition.css';

export interface ForgeHost {
  view(): ProfileView | null;
  actions: InventoryActions;
  leftHanded(): boolean;
  icons: IconHub;
  /** ✕ / Escape: back to the Chapel. */
  close(): void;
  metric(ev: UiMetric): void;
  /** playSec for decision metrics (−1 outside a run). */
  playSec(): number;
}

interface CellEl { el: HTMLButtonElement; icon: IconTarget; sig: string }

export class ForgeScreen extends Screen {
  private readonly root: HTMLElement;
  private readonly safeProbe: HTMLElement;
  private readonly tabBtns: HTMLButtonElement[];
  private readonly viewBtns: HTMLButtonElement[];
  private readonly closeBtn: HTMLButtonElement;
  private readonly grid: HTMLElement;
  private readonly cells: CellEl[] = [];
  private readonly junkBtn: HTMLButtonElement;
  private readonly commonsBtn: HTMLButtonElement;
  private readonly salvageBtn: HTMLButtonElement;
  private readonly salvagePress: ArmedPress;
  private readonly enhanceBtn: HTMLButtonElement;
  private readonly status: HTMLElement;
  private readonly wallet: HTMLElement;
  private readonly walletMain: HTMLElement;
  private readonly seal: HTMLElement;
  private readonly detail: HTMLElement;
  private layout: ForgeLayout | null = null;
  private layoutKey = '';
  private tab: ForgeTab = 'salvage';
  private viewMode: ForgeView = 'bag';
  private sel: string[] = [];
  private enhSel: string | null = null;
  private v: ProfileView | null = null;
  private cellModels: ForgeCell[] = [];
  private statusText = '';

  constructor(private readonly host: ForgeHost, private readonly win: Window | null) {
    super('forge', 'Forge');
    this.el.classList.add('hc-scrim', 'hc-xp-screen');
    const doc = win?.document ?? document;
    this.safeProbe = h('div', { class: 'hc-xp__safe', 'aria-hidden': 'true' });
    this.tabBtns = (['salvage', 'enhance'] as const).map((t) => button(`hc-btn hc-chip hc-forge__tab`, t === 'salvage' ? 'Salvage' : 'Enhance', () => this.setTab(t),
      { 'data-tab': t, 'data-m': `tab:${t}`, role: 'tab', 'aria-selected': 'false' }));
    this.viewBtns = (['bag', 'worn'] as const).map((m) => button('hc-btn hc-chip hc-forge__view', m === 'bag' ? 'Bag' : 'Worn', () => this.setView(m),
      { 'data-view': m, 'data-m': `view:${m}`, 'aria-pressed': 'false' }));
    this.closeBtn = button('hc-btn hc-forge__close', '✕', () => this.host.close(), { 'data-m': 'close', 'aria-label': 'Close the Forge' });

    this.grid = h('div', { class: 'hc-inv__grid hc-forge__grid', role: 'grid', 'aria-label': 'Items' });
    for (let i = 0; i < 40; i++) {
      const el = button('hc-cell hc-forge__cell is-empty', '', () => this.tapCell(i), { 'data-m': 'cell', 'data-i': i });
      const icon = makeIconTarget(doc, el, 'hc-ic');
      el.append(h('i', { class: 'hc-sil', 'aria-hidden': 'true' }), h('i', { class: 'hc-cell__fav', 'aria-hidden': 'true', text: '★' }),
        h('i', { class: 'hc-cell__junk', 'aria-hidden': 'true' }), h('i', { class: 'hc-forge__enh', 'aria-hidden': 'true' }));
      this.grid.appendChild(el);
      this.cells.push({ el, icon, sig: '' });
    }

    this.junkBtn = button('hc-btn hc-forge__small hc-forge__junk', 'Select junk', () => this.select(junkSelection, 'No junk-marked items'), { 'data-m': 'selectJunk' });
    this.commonsBtn = button('hc-btn hc-forge__small hc-forge__commons', 'All Commons', () => this.select(commonSelection, 'No Commons in the bag'), { 'data-m': 'selectCommons' });
    this.salvageBtn = h('button', { type: 'button', class: 'hc-btn hc-btn--primary hc-forge__salvage', 'data-m': 'salvage' });
    this.salvagePress = new ArmedPress(this.salvageBtn, () => true, () => this.renderBar(), () => this.doSalvage());
    this.enhanceBtn = button('hc-btn hc-btn--primary hc-forge__enhance', 'Enhance', () => this.doEnhance(), { 'data-m': 'enhance' });
    this.status = h('p', { class: 'hc-inv__status hc-forge__status', role: 'status', 'aria-live': 'polite' });

    this.walletMain = h('span', { class: 'hc-forge__wallet-main' });
    this.seal = h('span', { class: 'hc-seal-ns', hidden: true, text: 'Not saved' });
    this.wallet = h('div', { class: 'hc-forge__wallet', id: this.titleId }, [
      h('span', { class: 'hc-eyebrow', text: 'The Forge' }), h('span', { class: 'hc-forge__wallet-row' }, [this.walletMain, this.seal]),
    ]);
    this.detail = h('div', { class: 'hc-forge__detail', 'aria-live': 'polite' });

    this.root = h('div', { class: 'hc-xp' }, [
      this.safeProbe, this.wallet, this.detail, ...this.tabBtns, ...this.viewBtns, this.closeBtn, this.grid, this.junkBtn, this.commonsBtn,
      this.salvageBtn, this.enhanceBtn, this.status,
    ]);
    this.el.appendChild(this.root);
    tapMetrics(this.root, 'forge', () => this.layout?.thumb ?? null, (ev) => this.host.metric(ev));
    win?.addEventListener('resize', this.onResize);
  }

  // ───────── public ─────────

  /** Prepare before opening: Salvage tab, empty selection. */
  show(tab: ForgeTab = 'salvage'): void {
    this.tab = tab;
    this.viewMode = 'bag';
    this.sel = [];
    this.enhSel = null;
    this.statusText = '';
    this.salvagePress.disarm();
    this.applyLayout(true);
    this.refresh();
  }

  /** Re-read the view (after an operation, save health changed). */
  refresh(): void {
    this.v = this.host.view();
    if (this.v) {
      this.sel = pruneSelection(this.sel, this.v);
      if (this.enhSel && !this.findItem(this.enhSel)) this.enhSel = null;
      this.host.icons.warm([...this.v.bag, ...Object.values(this.v.equipped)], 'now');
    }
    this.render();
  }

  get currentTab(): ForgeTab { return this.tab; }
  get selection(): readonly string[] { return this.tab === 'salvage' ? this.sel : this.enhSel ? [this.enhSel] : []; }
  get currentLayout(): ForgeLayout | null { return this.layout; }

  initialFocus(): HTMLElement | null { return this.tabBtns[this.tab === 'salvage' ? 0 : 1]; }

  back(): void { this.host.close(); }

  destroy(): void { this.win?.removeEventListener('resize', this.onResize); }

  protected override onOpen(): void { this.applyLayout(false); }

  protected override onClose(): void { this.salvagePress.disarm(); }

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
    const l = forgeLayout({ width: w, height: hgt, safe, leftHanded: left });
    this.layout = l;
    this.el.classList.toggle('is-lh', left);
    this.tabBtns.forEach((b, i) => place(b, l.tabs[i]));
    this.viewBtns.forEach((b, i) => place(b, l.views[i]));
    place(this.closeBtn, l.close);
    place(this.grid, l.grid);
    place(this.junkBtn, l.salvageBar[0]);
    place(this.commonsBtn, l.salvageBar[1]);
    place(this.salvageBtn, l.salvageBar[2]);
    place(this.enhanceBtn, l.enhance);
    place(this.status, l.status);
    place(this.wallet, l.wallet);
    place(this.detail, l.detail);
  }

  // ───────── interaction ─────────

  private setTab(t: ForgeTab): void {
    if (t === this.tab) return;
    this.tab = t;
    if (t === 'salvage') this.viewMode = 'bag';
    this.salvagePress.disarm();
    this.statusText = '';
    this.render();
  }

  private setView(m: ForgeView): void {
    if (this.tab !== 'enhance' || m === this.viewMode) return;
    this.viewMode = m;
    if (m === 'worn' && this.v && (!this.enhSel || !wornUids(this.v).includes(this.enhSel))) this.enhSel = wornUids(this.v)[0] ?? null;
    this.render();
  }

  private tapCell(i: number): void {
    const c = this.cellModels[i];
    if (!c || !c.uid) return;
    if (!c.selectable) {
      this.statusText = c.reason ?? '';
      this.renderStatus();
      return;
    }
    this.statusText = '';
    if (this.tab === 'salvage') {
      this.sel = toggleSelection(this.sel, c.uid, this.cellModels);
      this.salvagePress.disarm();
    } else this.enhSel = c.uid;
    this.host.actions.markSeen([c.uid]);
    this.render();
  }

  private select(pick: (v: ProfileView) => string[], none: string): void {
    if (!this.v) return;
    const uids = pick(this.v);
    this.sel = uids;
    this.statusText = uids.length === 0 ? none : '';
    this.salvagePress.disarm();
    this.render();
  }

  private doSalvage(): void {
    const v = this.v;
    if (!v || this.sel.length === 0) return;
    const bar = salvageBar(v, this.sel);
    if (bar.disabled) { this.statusText = bar.note ?? ''; this.renderStatus(); return; }
    const gain = bar.quote ? bar.label.split(' → ')[1] ?? '' : '';
    const uids = bar.quote ? bar.quote.uids : this.sel;
    // Read before the salvage: the items leave the view with it.
    const decisions = salvageDecisions(v, uids, this.host.playSec());
    const r = this.host.actions.salvage(uids);
    if (r.ok) for (const decision of decisions) this.host.metric({ kind: 'decision', decision });
    this.finish(r, `Salvaged ${uids.length}${gain ? ` → ${gain}` : ''}`);
    this.sel = [];
  }

  private doEnhance(): void {
    const v = this.v;
    const item = this.enhSel ? this.findItem(this.enhSel) : null;
    if (!v || !item) return;
    const d = enhanceDetail(v, item);
    if (d.disabled) { this.statusText = d.note ?? ''; this.renderStatus(); return; }
    const other = enhanceAlternative(v, item.uid);
    const r = this.host.actions.enhance(item.uid);
    if (r.ok && other) {
      const o = this.findItem(other);
      this.host.metric({
        kind: 'decision',
        decision: {
          at: this.host.playSec(), kind: 'forge', action: 'enhance', uid: item.uid, otherUid: other, slot: null, strikeDelta: 0, toughnessDelta: 0,
          text: `enhanced ${itemTitle(item)} to +${d.quote?.to ?? (item.enhance ?? 0) + 1}${o ? ` over ${itemTitle(o)}` : ''}`,
        },
      });
    }
    this.finish(r, `Enhanced to +${d.quote?.to ?? (item.enhance ?? 0) + 1}`);
  }

  private finish(r: OpResult, okText: string): void {
    this.statusText = r.ok ? okText : r.reason ?? 'Could not do that';
    this.refresh();
  }

  private findItem(uid: string): ItemInstance | null {
    const v = this.v;
    if (!v) return null;
    return v.bag.find((c) => c?.uid === uid) ?? Object.values(v.equipped).find((c) => c?.uid === uid) ?? null;
  }

  // ───────── rendering ─────────

  private render(): void {
    const v = this.v;
    const salvage = this.tab === 'salvage';
    this.tabBtns.forEach((b, i) => {
      const on = (i === 0) === salvage;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    this.viewBtns.forEach((b, i) => {
      const on = (i === 0) === (this.viewMode === 'bag');
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      b.disabled = salvage;
    });
    this.el.dataset.tab = this.tab;
    this.cellModels = v ? forgeCells(v, this.tab, this.viewMode) : [];
    for (let i = 0; i < this.cells.length; i++) this.renderCell(this.cells[i], this.cellModels[i] ?? null);
    this.junkBtn.hidden = !salvage;
    this.commonsBtn.hidden = !salvage;
    this.salvageBtn.hidden = !salvage;
    this.enhanceBtn.hidden = salvage;
    this.renderWallet(v);
    this.renderBar();
    this.renderDetail(v);
    this.renderStatus();
  }

  private renderCell(c: CellEl, m: ForgeCell | null): void {
    const it = m?.item ?? null;
    const sel = !!it && (this.tab === 'salvage' ? this.sel.includes(it.uid) : this.enhSel === it.uid);
    const sig = it ? `${it.uid}|${it.rarity}|${it.enhance}|${m?.dim}|${sel}|${it.flags.junk}|${it.flags.favourite}|${m?.selectable}` : `empty|${m?.slot ?? ''}|${m?.silhouette}`;
    if (sig === c.sig) return;
    c.sig = sig;
    let cls = 'hc-cell hc-forge__cell';
    if (!it) cls += ' is-empty';
    if (m?.dim) cls += ' is-dim';
    if (sel) cls += ' is-sel';
    if (it?.flags.junk) cls += ' is-junk';
    if (it?.flags.favourite) cls += ' is-fav';
    if (m?.slot && !it) cls += ' is-slot';
    c.el.className = cls;
    c.el.dataset.sil = m?.silhouette ?? 'chest';
    if (it) c.el.dataset.r = it.rarity; else delete c.el.dataset.r;
    const enh = c.el.querySelector('.hc-forge__enh');
    if (enh) enh.textContent = it && (it.enhance ?? 0) > 0 ? `+${it.enhance}` : '';
    c.el.setAttribute('aria-label', it ? `${itemTitle(it)}, ${it.rarity}${(it.enhance ?? 0) > 0 ? `, +${it.enhance}` : ''}${m?.reason ? `, ${m.reason}` : ''}` : 'Empty');
    c.el.setAttribute('aria-pressed', sel ? 'true' : 'false');
    this.host.icons.assign(c.icon, it);
  }

  private renderWallet(v: ProfileView | null): void {
    this.walletMain.textContent = v ? walletText(v) : '';
    const seal = forgeSeal(v);
    this.seal.hidden = seal === null;
    this.seal.textContent = seal ?? '';
  }

  private renderBar(): void {
    if (this.tab === 'salvage') {
      const b = salvageBar(this.v, this.sel);
      const armed = this.salvagePress.isArmed;
      this.salvageBtn.textContent = armed ? `${b.label} · tap again` : b.label;
      this.salvageBtn.disabled = b.disabled;
      this.salvageBtn.setAttribute('aria-label', armed ? `Confirm: ${b.label}` : b.label);
      return;
    }
    const item = this.enhSel ? this.findItem(this.enhSel) : null;
    const d = enhanceDetail(this.v, item);
    this.enhanceBtn.textContent = d.button;
    this.enhanceBtn.disabled = d.disabled;
  }

  private renderStatus(): void {
    let text = this.statusText;
    if (!text && this.tab === 'salvage') text = salvageBar(this.v, this.sel).note ?? '';
    if (!text && this.tab === 'enhance') {
      const item = this.enhSel ? this.findItem(this.enhSel) : null;
      text = item ? enhanceDetail(this.v, item).note ?? '' : 'Tap an item to enhance it';
    }
    this.status.textContent = text;
  }

  private renderDetail(v: ProfileView | null): void {
    if (!v) {
      this.detail.replaceChildren(h('p', { class: 'hc-forge__line', text: 'No hero yet: a Revenant rises when you first descend.' }));
      return;
    }
    if (this.tab === 'salvage') {
      const s = salvageSummary(v, this.sel);
      this.detail.replaceChildren(h('p', { class: 'hc-forge__head', text: s.head }), ...s.lines.map((l) => h('p', { class: 'hc-forge__line', text: l })));
      return;
    }
    const item = this.enhSel ? this.findItem(this.enhSel) : null;
    const d = enhanceDetail(v, item);
    const out: HTMLElement[] = [h('p', { class: 'hc-forge__title', 'data-r': item?.rarity ?? null, text: d.title })];
    if (d.step) out.push(h('p', { class: 'hc-forge__step', text: d.step }));
    if (d.rows.length > 0) {
      out.push(h('div', { class: 'hc-forge__rows' }, d.rows.map((r) => h('p', { class: `hc-forge__row${r.changed ? ' is-up' : ''}` }, [
        h('span', { class: 'hc-forge__rl', text: r.label }), h('span', { class: 'hc-forge__rb', text: r.before }),
        h('span', { class: 'hc-forge__ra', text: `→ ${r.after}` }),
      ]))));
    }
    if (d.cost) out.push(h('p', { class: 'hc-forge__cost', text: d.cost }));
    if (!item) out.push(h('p', { class: 'hc-forge__line', text: d.note ?? '' }));
    out.push(h('div', { class: 'hc-forge__ladder', 'aria-label': 'Enhance costs' }, d.ladder.map((s) => h('span', { class: `hc-forge__lstep is-${s.state}` }, [
      h('b', { text: `+${s.to}` }), ` ${s.cost}`,
    ]))));
    this.detail.replaceChildren(...out);
  }
}
