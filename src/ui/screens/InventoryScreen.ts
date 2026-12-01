/**
 * Inventory (SPEC §7.4; criterion C5): the 40-cell bag, a doll strip of the 10 worn items, tooltip and compare on
 * the far side, and every other control in the thumb column (mirrored when left-handed). Geometry comes from
 * the pure `ui/items/layout.ts` (tested at 874 × 402 and 852 × 393, both hands); cell contents from
 * `ui/items/grid.ts`, words from `ui/items/tooltip.ts` and `ui/items/compare.ts`.
 *
 * Two taps: tap a bag cell (tap 1: selected, tooltip and compare shown) → Equip (tap 2). Opened from the bag
 * control, the newest unseen Magic+ item is preselected, so a fresh upgrade is bag + Equip.
 *
 * Doll strip (owner, Inc 1 iPhone session: "cannot tap on equipped item to view details"; it used to be a
 * read-only picture): each square is a button. A worn item's square selects it exactly as its cell under the Worn
 * chip does (tooltip, "Worn in …", Unequip, the square marked selected) while the chip stays, so the bag is still
 * one tap away; an empty square switches the filter to the chip holding that slot's items, highlights the slot and
 * says how many bag items fit it (`grid.ts` dollTap). The Worn chip stays the one-handed way in.
 *
 * Every operation goes through `InventoryActions` (C's ProfileService; equip rules are A's equip.ts) and the
 * screen then re-reads the ProfileView. Salvage and Junk all are armed two-press buttons. Cells are built once and
 * updated in place; icons are painted after the open in frame slices (IconHub), never inside it, and a cell
 * without its bitmap shows the category silhouette.
 *
 * Metrics (report v3, SPEC §9): every pointer-down on a control is a `tap` with its id (a doll square:
 * `doll:<slot>`, filled or empty); one in the thumb column that hits no control is a dead tap (`target: null`); the
 * rest of the far side (wallet, detail) is never counted. Equipping or salvaging an
 * item after viewing a mixed compare, or closing with one viewed and kept, logs a C7 `decision` (kind 'mixed').
 * Equipping a bag item while another bag item for the same slot from the same Descent floor also beats the worn one
 * logs kind 'competing' (SPEC §9 (b), `items/competing.ts`; once per pair, 'mixed' wins when both apply), and a later
 * Salvage / Junk all of that other item logs 'competing' / 'salvage' (QA Q12). Found one by one, the pair is the bag
 * item and the worn same-floor upgrade it replaces, when this screen equipped that one as an upgrade this session.
 */
import type { CompareModel, ProfileView } from '../../meta/types';
import { BAG_SIZE } from '../../meta/types';
import { itemTitle } from '../../sim/items/describe';
import type { EquipSlot, ItemInstance } from '../../sim/items/types';
import { button, h } from '../dom';
import {
  compareBlock, decisionText, isDecision, primaryAction, wornName, type PrimaryAction,
} from '../items/compare';
import {
  bagCount, categoryOf, DOLL_ORDER, dollLabel, dollSquares, dollTap, fitsSlot, gridCells, junkUids, locate, preselectUid, silhouetteOf,
  SLOT_LABELS, targetSlot, type CellModel,
} from '../items/grid';
import { IconHub, makeIconTarget, type IconTarget } from '../items/icons';
import { competingFind, competingText, floorUpgrade, pairKey, replacedCompetitor } from '../items/competing';
import { CHIP_IDS, contains, inventoryLayout, type ChipId, type InventoryLayout, type Rect } from '../items/layout';
import { COOLDOWNS_LABEL, tooltipModel, type TooltipLine } from '../items/tooltip';
import type { InventoryActions, OpResult, UiMetric } from '../types';
import { makeArmed, type ArmedButton } from '../widgets/armed';
import { Screen } from './Screen';
import '../styles/inventory.css';

export interface InventoryHost {
  /** The current profile snapshot (re-read after every action). */
  view(): ProfileView | null;
  readonly actions: InventoryActions;
  /** ✕ / Escape. */
  close(): void;
  metric(ev: UiMetric): void;
  /** playSec for decision logs (−1 when unknown). */
  playSec(): number;
  readonly icons: IconHub;
  leftHanded(): boolean;
}

export type InventoryVia = 'bag' | 'pause' | 'chapel';

const CHIP_LABELS: Readonly<Record<ChipId, string>> = { all: 'All', weapons: 'Weapons', armour: 'Armour', jewellery: 'Jewels', worn: 'Worn' };
/** Text of a save failure (SPEC §7.13). */
export const SAVE_FAILED_TEXT = 'Could not save — storage is full or blocked. Nothing was changed.';
/** Why every action is locked on a read-only profile (the seal says "Read only"): a newer build owns the save … */
export const READ_ONLY_TEXT = 'A newer version of the game owns this save';
/** … or another tab wrote it since this one loaded it (ProfileView.readOnlyCause 'otherInstance'). */
export const READ_ONLY_TAB_TEXT = 'This save was changed in another tab. Reload to continue.';
/** The lock text of a read-only view, by its cause (absent = a newer build, the r2.3 wording). */
export const readOnlyText = (v: ProfileView | null): string => (v?.readOnlyCause === 'otherInstance' ? READ_ONLY_TAB_TEXT : READ_ONLY_TEXT);

interface CellEl { el: HTMLButtonElement; icon: IconTarget; mark: HTMLElement; sig: string }
interface DollEl { el: HTMLButtonElement; icon: IconTarget; sig: string }

const place = (el: HTMLElement, r: Rect): void => {
  el.style.left = `${r.x}px`;
  el.style.top = `${r.y}px`;
  el.style.width = `${r.w}px`;
  el.style.height = `${r.h}px`;
};

const nowMs = (): number => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export class InventoryScreen extends Screen {
  private readonly root: HTMLElement;
  private readonly safeProbe: HTMLElement;
  private readonly wallet: HTMLElement;
  private readonly walletMain: HTMLElement;
  private readonly walletNote: HTMLElement;
  private readonly seal: HTMLElement;
  private readonly doll: HTMLElement;
  private readonly dollEls: DollEl[] = [];
  private readonly detail: HTMLElement;
  private readonly tip: HTMLElement;
  private readonly tipIconHost: HTMLElement;
  private readonly tipIcon: IconTarget;
  private readonly tipBody: HTMLElement;
  private readonly cmp: HTMLElement;
  private readonly chips: HTMLButtonElement[] = [];
  private readonly sortBtn: HTMLButtonElement;
  private readonly closeBtn: HTMLButtonElement;
  private readonly grid: HTMLElement;
  private readonly cells: CellEl[] = [];
  private readonly primaryBtn: HTMLButtonElement;
  private readonly ringBtns: HTMLButtonElement[] = [];
  private readonly salvageBtn: HTMLButtonElement;
  private readonly junkBtn: HTMLButtonElement;
  private readonly favBtn: HTMLButtonElement;
  private readonly junkAllBtn: HTMLButtonElement;
  private readonly armed: ArmedButton[] = [];
  private readonly status: HTMLElement;
  private layout: InventoryLayout | null = null;
  private layoutKey = '';
  private view: ProfileView | null = null;
  private model: CellModel[] = [];
  private chip: ChipId = 'all';
  private selected: string | null = null;
  /** An empty doll slot just tapped: highlighted until the selection or the chip changes. */
  private focusSlot: EquipSlot | null = null;
  private primary: PrimaryAction = primaryAction(nullView(), null);
  private detailKey = '';
  /** Mixed compares viewed this open (C7 'keep' on close). */
  private readonly viewedMixed = new Map<string, { item: ItemInstance; c: CompareModel }>();
  /**
   * C7 (b) 'competing' (session-local; not saved): pairs already logged at an equip, and the other item of each
   * equipped pair (its uid → the equipped item) so a later salvage of it logs 'salvage' once.
   */
  private readonly competingPairs = new Set<string>();
  private readonly competingOthers = new Map<string, { equipped: ItemInstance; slot: EquipSlot }>();
  /** Magic+ Ossuary finds equipped from the bag as upgrades this session (uid → slot): the first of a pair found one by one. */
  private readonly floorUpgrades = new Map<string, EquipSlot>();
  /** Duration of the last open() (ms; report v3 "first open"). */
  lastOpenMs = 0;
  opens = 0;

  constructor(private readonly host: InventoryHost, private readonly win: Window | null) {
    super('inventory', 'Inventory');
    this.el.classList.add('hc-scrim', 'hc-inv-screen');
    const doc = this.el.ownerDocument;

    this.safeProbe = h('div', { class: 'hc-inv__safe', 'aria-hidden': 'true' });

    // ───── far side (read-only) ─────
    this.walletMain = h('span', { class: 'hc-inv__wallet-main' });
    this.seal = h('span', { class: 'hc-seal-ns', hidden: true, text: 'Not saved' });
    this.walletNote = h('span', { class: 'hc-inv__wallet-note' });
    this.wallet = h('div', { class: 'hc-inv__wallet', id: this.titleId }, [h('span', { class: 'hc-inv__wallet-row' }, [this.walletMain, this.seal]), this.walletNote]);

    // Doll strip: one real button per worn slot (each its full 44 × 44 pt pitch square, like a bag cell).
    this.doll = h('div', { class: 'hc-inv__doll', role: 'group', 'aria-label': 'Worn items' });
    for (const slot of DOLL_ORDER) {
      const el = button('hc-doll is-empty', '', () => this.tapDoll(slot), { 'data-m': `doll:${slot}`, 'aria-label': dollLabel(slot, null), 'aria-pressed': 'false' });
      const icon = makeIconTarget(doc, el, 'hc-ic');
      el.append(h('i', { class: 'hc-sil', 'aria-hidden': 'true' }));
      this.doll.appendChild(el);
      this.dollEls.push({ el, icon, sig: '' });
    }

    this.tipIconHost = h('div', { class: 'hc-tip__icon' });
    this.tipIcon = makeIconTarget(doc, this.tipIconHost, 'hc-ic');
    this.tipIconHost.append(h('i', { class: 'hc-sil', 'aria-hidden': 'true' }));
    this.tipBody = h('div', { class: 'hc-tip__body' });
    this.tip = h('div', { class: 'hc-tip' }, [this.tipIconHost, this.tipBody]);
    this.cmp = h('div', { class: 'hc-cmp', 'aria-live': 'polite' });
    this.detail = h('div', { class: 'hc-inv__detail' }, [this.tip, this.cmp]);

    // ───── thumb column (every control) ─────
    for (const id of CHIP_IDS) {
      const b = button('hc-btn hc-chip', CHIP_LABELS[id], () => this.setChip(id), { 'data-m': `chip:${id}`, role: 'tab', 'aria-selected': 'false' });
      this.chips.push(b);
    }
    this.sortBtn = button('hc-btn hc-inv__sort', 'Sort', () => this.run(this.host.actions.sort(), 'Sorted'), { 'data-m': 'sort' });
    this.closeBtn = button('hc-btn hc-inv__close', '✕', () => this.host.close(), { 'data-m': 'close', 'aria-label': 'Close inventory' });

    this.grid = h('div', { class: 'hc-inv__grid', role: 'grid', 'aria-label': 'Bag' });
    for (let i = 0; i < BAG_SIZE; i++) {
      const el = button('hc-cell is-empty', '', () => this.tapCell(i), { 'data-m': 'cell', 'data-i': i });
      const icon = makeIconTarget(doc, el, 'hc-ic');
      const mark = h('i', { class: 'hc-cell__cmp', 'aria-hidden': 'true' });
      el.append(
        h('i', { class: 'hc-sil', 'aria-hidden': 'true' }),
        mark,
        h('i', { class: 'hc-cell__dot', 'aria-hidden': 'true' }),
        h('i', { class: 'hc-cell__lvl', 'aria-hidden': 'true' }),
        h('i', { class: 'hc-cell__junk', 'aria-hidden': 'true' }),
        h('i', { class: 'hc-cell__fav', 'aria-hidden': 'true', text: '★' }),
      );
      this.grid.appendChild(el);
      this.cells.push({ el, icon, mark, sig: '' });
    }

    this.primaryBtn = button('hc-btn hc-btn--primary hc-inv__primary', 'Equip', () => this.doPrimary(), { 'data-m': 'equip' });
    for (const slot of ['ring1', 'ring2'] as const) {
      const b = button('hc-btn hc-btn--primary hc-inv__ring', '', () => this.doEquip(slot), { 'data-m': slot, hidden: true });
      this.ringBtns.push(b);
    }
    this.salvageBtn = h('button', { type: 'button', class: 'hc-btn hc-inv__small', 'data-m': 'salvage' });
    this.armed.push(makeArmed(this.salvageBtn, 'Salvage', 'Sure?', () => this.doSalvage()));
    this.junkBtn = button('hc-btn hc-inv__small', 'Junk', () => this.doJunk(), { 'data-m': 'junk' });
    this.favBtn = button('hc-btn hc-inv__small hc-inv__fav', '★', () => this.doFavourite(), { 'data-m': 'favourite', 'aria-label': 'Favourite' });
    this.junkAllBtn = h('button', { type: 'button', class: 'hc-btn hc-inv__small hc-inv__junkall', 'data-m': 'junkAll' });
    this.armed.push(makeArmed(this.junkAllBtn, 'Junk all', 'Sure?', () => this.doJunkAll()));
    this.status = h('p', { class: 'hc-inv__status', role: 'status', 'aria-live': 'polite' });

    this.root = h('div', { class: 'hc-inv' }, [
      this.safeProbe, this.wallet, this.doll, this.detail,
      ...this.chips, this.sortBtn, this.closeBtn, this.grid,
      this.primaryBtn, ...this.ringBtns, this.salvageBtn, this.junkBtn, this.favBtn, this.junkAllBtn, this.status,
    ]);
    this.el.appendChild(this.root);
    this.el.addEventListener('pointerdown', this.onPointerDown);
    win?.addEventListener('resize', this.onResize);
  }

  // ───────── public ─────────

  /**
   * Prepare the screen before it opens: read the view, preselect (bag control: the newest unseen Magic+ item),
   * lay out, update cells in place and queue icon painting. Measured as `lastOpenMs` (painting excluded).
   */
  prepare(via: InventoryVia): void {
    const t0 = nowMs();
    this.opens++;
    this.viewedMixed.clear();
    this.chip = 'all';
    this.focusSlot = null;
    this.view = this.host.view();
    this.selected = via === 'bag' && this.view ? preselectUid(this.view) : null;
    this.setStatus('');
    this.applyLayout(true);
    this.render();
    if (this.selected) this.markSeen(this.selected);
    const v = this.view;
    if (v) this.host.icons.warm([...v.bag, ...Object.values(v.equipped), ...v.recovered], 'now');
    this.lastOpenMs = nowMs() - t0;
  }

  /** Re-read the view (an outside change: pickup while open is impossible, but save health can change). */
  refresh(): void {
    this.view = this.host.view();
    if (this.selected && (!this.view || !locate(this.view, this.selected))) this.selected = null;
    this.render();
  }

  get selectedUid(): string | null { return this.selected; }
  get activeChip(): ChipId { return this.chip; }
  get currentLayout(): InventoryLayout | null { return this.layout; }

  initialFocus(): HTMLElement | null {
    if (this.selected) {
      const i = this.model.findIndex((c) => c.uid === this.selected);
      if (i >= 0) return this.cells[i].el;
    }
    return this.cells[0]?.el ?? this.closeBtn;
  }

  back(): void { this.host.close(); }

  destroy(): void {
    this.win?.removeEventListener('resize', this.onResize);
    this.el.removeEventListener('pointerdown', this.onPointerDown);
  }

  protected override onClose(): void {
    for (const a of this.armed) a.disarm();
    // C7: a mixed compare viewed and neither equipped nor salvaged = kept.
    if (this.view) {
      for (const [uid, v] of this.viewedMixed) {
        const loc = locate(this.view, uid);
        if (loc && loc.where !== 'worn') this.logDecision('keep', v.item, v.c);
      }
    }
    this.viewedMixed.clear();
  }

  // ───────── layout ─────────

  private readonly onResize = (): void => { if (this.isOpen) this.applyLayout(false); };

  private applyLayout(force: boolean): void {
    const w = this.el.clientWidth || this.win?.innerWidth || 0;
    const hgt = this.el.clientHeight || this.win?.innerHeight || 0;
    const cs = this.win?.getComputedStyle?.(this.safeProbe);
    const px = (v: string | undefined): number => (v ? parseFloat(v) || 0 : 0);
    const safe = { top: px(cs?.paddingTop), right: px(cs?.paddingRight), bottom: px(cs?.paddingBottom), left: px(cs?.paddingLeft) };
    const left = this.host.leftHanded();
    const key = `${w}|${hgt}|${safe.top}|${safe.right}|${safe.bottom}|${safe.left}|${left}`;
    if (!force && key === this.layoutKey) return;
    if (this.layout && key === this.layoutKey) return;
    this.layoutKey = key;
    const l = inventoryLayout({ width: w, height: hgt, safe, leftHanded: left });
    this.layout = l;
    this.el.classList.toggle('is-lh', left);
    place(this.wallet, l.wallet);
    place(this.doll, l.doll);
    place(this.detail, l.detail);
    this.chips.forEach((b, i) => place(b, l.chips[i]));
    place(this.sortBtn, l.sort);
    place(this.closeBtn, l.close);
    place(this.grid, l.grid);
    // Cells and doll squares are laid out by CSS grid inside their boxes (row-major; mirrored by direction).
    place(this.primaryBtn, l.primary);
    place(this.ringBtns[0], l.ring1);
    place(this.ringBtns[1], l.ring2);
    place(this.salvageBtn, l.salvage);
    place(this.junkBtn, l.junk);
    place(this.favBtn, l.favourite);
    place(this.junkAllBtn, l.junkAll);
    place(this.status, l.status);
  }

  // ───────── rendering ─────────

  private render(): void {
    const v = this.view;
    this.renderWallet(v);
    this.renderChips(v);
    this.model = v ? gridCells(v, this.chip) : [];
    for (let i = 0; i < this.cells.length; i++) this.renderCell(this.cells[i], this.model[i] ?? null);
    const sel = v && this.selected ? locate(v, this.selected) : null;
    // Highlight: the empty slot just tapped, else the slot a selected bag / recovered item goes to. A selected worn
    // item marks its own square selected instead (is-sel, like a selected cell).
    const highlight = this.focusSlot ?? (v && sel && sel.where !== 'worn' ? targetSlot(v, sel.item) : null);
    const squares = v ? dollSquares(v, highlight, this.selected) : null;
    this.dollEls.forEach((d, i) => {
      const s = squares?.[i];
      const sig = s ? `${s.item?.uid ?? ''}|${s.highlight}|${s.selected}|${s.silhouette}|${s.label}` : '';
      if (sig === d.sig) return;
      d.sig = sig;
      d.el.className = `hc-doll${s?.item ? '' : ' is-empty'}${s?.highlight ? ' is-hl' : ''}${s?.selected ? ' is-sel' : ''}`;
      d.el.dataset.sil = s?.silhouette ?? 'chest';
      if (s?.item) d.el.dataset.r = s.item.rarity; else delete d.el.dataset.r;
      d.el.setAttribute('aria-label', s?.label ?? dollLabel(DOLL_ORDER[i], null));
      d.el.setAttribute('aria-pressed', s?.selected ? 'true' : 'false');
      this.host.icons.assign(d.icon, s?.item ?? null);
    });
    this.renderDetail(v, sel?.item ?? null);
    this.renderActions(v);
  }

  private renderWallet(v: ProfileView | null): void {
    if (!v) {
      this.walletMain.textContent = 'No hero yet';
      this.walletNote.textContent = 'Play Courtyard Spoils to raise one.';
      this.seal.hidden = true;
      return;
    }
    const parts = [`Grave Ash ${v.wallet.ash}`, `Oath Embers ${v.wallet.embers}`];
    if (v.wallet.tears > 0) parts.push(`Martyr's Tears ${v.wallet.tears}`);
    this.walletMain.textContent = parts.join(' · ');
    this.walletNote.textContent = `Bag ${bagCount(v)}/${BAG_SIZE} · Ash and Embers are spent at the Forge in a later build`;
    const failing = v.saveHealth !== 'ok' || v.isDebug;
    this.seal.hidden = !failing;
    this.seal.textContent = v.isDebug ? 'Debug, not saved' : v.saveHealth === 'readOnly' ? 'Read only' : 'Not saved';
  }

  private renderChips(v: ProfileView | null): void {
    this.chips.forEach((b, i) => {
      const on = CHIP_IDS[i] === this.chip;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    const worn = this.chips[CHIP_IDS.indexOf('worn')];
    const rec = v?.recovered.length ?? 0;
    worn.textContent = rec > 0 ? `Worn ${rec}` : CHIP_LABELS.worn;
  }

  private renderCell(c: CellEl, m: CellModel | null): void {
    const it = m?.item ?? null;
    const mk = m?.markers;
    const sel = !!it && it.uid === this.selected;
    const sig = it
      ? `${it.uid}|${it.rarity}|${m?.dim}|${sel}|${mk?.compare}|${mk?.unseen}|${mk?.levelUnmet}|${mk?.junk}|${mk?.favourite}|${m?.source}`
      : `empty|${m?.slot ?? ''}|${m?.silhouette}`;
    if (sig === c.sig) return;
    c.sig = sig;
    let cls = 'hc-cell';
    if (!it) cls += ' is-empty';
    if (m?.dim) cls += ' is-dim';
    if (sel) cls += ' is-sel';
    if (mk?.compare === 'upgrade') cls += ' is-up';
    if (mk?.compare === 'mixed') cls += ' is-mixed';
    if (mk?.unseen) cls += ' is-unseen';
    if (mk?.levelUnmet) cls += ' is-unmet';
    if (mk?.junk) cls += ' is-junk';
    if (mk?.favourite) cls += ' is-fav';
    if (m?.slot && !it) cls += ' is-slot';
    c.el.className = cls;
    c.el.dataset.sil = m?.silhouette ?? 'chest';
    if (it) c.el.dataset.r = it.rarity; else delete c.el.dataset.r;
    c.mark.textContent = mk?.compare === 'upgrade' ? '▲' : mk?.compare === 'mixed' ? '▲▼' : '';
    const label = it ? `${itemTitle(it)}, ${it.rarity}${mk?.compare === 'upgrade' ? ', upgrade' : mk?.compare === 'mixed' ? ', mixed' : ''}`
      : m?.slot ? `${SLOT_LABELS[m.slot]}: empty` : 'Empty';
    c.el.setAttribute('aria-label', label);
    c.el.setAttribute('aria-pressed', sel ? 'true' : 'false');
    this.host.icons.assign(c.icon, it);
  }

  private renderDetail(v: ProfileView | null, item: ItemInstance | null): void {
    const key = `${item?.uid ?? ''}|${v?.loadoutVersion ?? -1}|${item ? `${item.flags.junk}${item.flags.favourite}` : ''}|${v?.hero.level ?? 0}`;
    if (key === this.detailKey) return;
    this.detailKey = key;
    const body = this.tipBody;
    body.replaceChildren();
    this.cmp.replaceChildren();
    if (!v || !item) {
      this.tip.className = 'hc-tip is-empty';
      delete this.tip.dataset.r;
      this.host.icons.assign(this.tipIcon, null);
      if (v) {
        const c = v.hero;
        body.append(
          h('p', { class: 'hc-tip__title', text: `Level ${c.level} Revenant` }),
          h('p', { class: 'hc-tip__kind', text: `Strike ${fmt1(c.strike)} · Toughness ${Math.round(c.toughness)} · Life ${Math.round(c.life)} · Armour ${Math.round(c.armour)}` }),
          h('p', { class: 'hc-tip__hint', text: 'Tap an item to see it and compare it with what you wear. Strike is damage per second of the Grave Cleave combo; Toughness is effective life against a knight\'s cleave and an ember bolt.' }),
        );
      } else body.append(h('p', { class: 'hc-tip__hint', text: 'Your hero is created when you first enter Courtyard Spoils.' }));
      return;
    }
    const m = tooltipModel(item, v.hero.level);
    this.tip.className = `hc-tip hc-shape--${m.shape}`;
    this.tip.dataset.r = m.rarity;
    this.tipIconHost.dataset.sil = silhouetteOf(categoryOf(item));
    this.host.icons.assign(this.tipIcon, item);
    body.append(
      h('p', { class: 'hc-tip__title' }, [h('span', { text: m.title })]),
      h('p', { class: 'hc-tip__rarity' }, [
        h('i', { class: 'hc-shape', 'aria-hidden': 'true' }), m.rarityLabel,
        m.potency ? h('span', { class: 'hc-tip__potency', text: ` · ${m.potency}` }) : null,
      ]),
    );
    if (!m.veiled) {
      // The affixes (the rolled values and tiers C4 is about) come right after the rarity line, before the kind and
      // base lines, then the implicits and drawbacks: every Inc 1 Rare has 4 affixes, and with the kind and weapon
      // lines first the 4th fell below the fold next to a worn item at 874 × 402 and 852 × 393 (fix round 2, UI-2).
      if (m.affixes.length > 0) body.append(h('ul', { class: 'hc-tip__lines hc-tip__affixes' }, m.affixes.map((l) => lineEl(l))));
      const kind = h('p', { class: `hc-tip__kind${m.levelUnmet ? ' is-unmet' : ''}`, text: m.kind });
      body.append(kind);
      if (m.base) body.append(h('p', { class: 'hc-tip__base', text: m.base }));
      const fixed = [...m.implicits, ...m.drawbacks];
      if (fixed.length > 0) body.append(h('ul', { class: 'hc-tip__lines hc-tip__fixed' }, fixed.map((l) => lineEl(l))));
      if (m.power) {
        // Inc 3 (SPEC §7.5, C4): the power text with each rolled value (13 pt) and its range (11 pt) inline, every
        // cooldown by name, the lore in italics.
        const p = m.power;
        body.append(h('div', { class: 'hc-tip__power', 'aria-label': `Power: ${p.text}` }, [
          h('p', { class: 'hc-tip__power-text' }, p.parts.map((part) => (part.roll
            ? h('span', { class: 'hc-tip__roll' }, [h('b', { class: 'hc-tip__pv', text: part.roll.value }), ' ', h('span', { class: 'hc-tip__range', text: part.roll.range })])
            : part.text))),
          ...p.rolls.map((r) => h('p', { class: 'hc-tip__cd', text: r })),
          p.cooldowns.length > 0 ? h('p', { class: 'hc-tip__cd' }, [h('span', { class: 'hc-tip__label', text: COOLDOWNS_LABEL }), ` ${p.cooldowns.join(' · ')}`]) : null,
          p.lore ? h('p', { class: 'hc-tip__lore', text: p.lore }) : null,
        ]));
      }
      body.append(h('p', { class: 'hc-tip__foot', text: m.footer }));
    }
    body.append(h('p', { class: 'hc-tip__found', text: m.found }));
    this.tip.scrollTop = 0;

    // Compare (bag / recovered items only).
    const loc = locate(v, item.uid);
    if (loc?.where === 'worn') {
      this.cmp.append(h('p', { class: 'hc-cmp__against', text: `Worn in ${SLOT_LABELS[loc.slot as EquipSlot]}` }));
      return;
    }
    const c = v.compare(item.uid);
    if (!c) return;
    const b = compareBlock(c);
    this.cmp.dataset.v = b.verdict;
    const extra: HTMLElement[] = [];
    if (b.unequips) extra.push(h('p', { class: 'hc-cmp__note', text: b.unequips }));
    if (b.blocked) extra.push(h('p', { class: 'hc-cmp__blocked', text: b.blocked }));
    this.cmp.append(
      h('p', { class: 'hc-cmp__against', text: b.against, title: b.against }),
      h('p', { class: 'hc-cmp__deltas' }, [
        'Strike ', h('b', { class: `is-${b.strike.tone}`, text: b.strike.text }),
        ' · Toughness ', h('b', { class: `is-${b.toughness.tone}`, text: b.toughness.text }),
        b.mark ? h('span', { class: `hc-cmp__mark is-${b.verdict}`, text: ` ${b.mark}` }) : null,
      ]),
      ...extra,
    );
    if (isDecision(c)) this.viewedMixed.set(item.uid, { item, c });
  }

  private renderActions(v: ProfileView | null): void {
    const sel = v && this.selected ? locate(v, this.selected) : null;
    const it = sel?.item ?? null;
    const p = v ? primaryAction(v, this.selected) : primaryAction(nullView(), null);
    this.primary = p;
    const lockAll = v?.saveHealth === 'readOnly';
    const rings = p.kind === 'rings' && p.rings;
    this.primaryBtn.hidden = !!rings;
    this.ringBtns.forEach((b) => { b.hidden = !rings; });
    if (rings) {
      p.rings!.forEach((r, i) => {
        const b = this.ringBtns[i];
        b.replaceChildren(
          h('span', { class: 'hc-inv__ring-l', text: r.label }),
          h('span', { class: 'hc-inv__ring-d', text: r.strike }),
          h('span', { class: 'hc-inv__ring-d', text: r.toughness }),
        );
        b.setAttribute('aria-label', `Equip as ${r.label}: ${r.sub}`);
        b.disabled = !!r.reason || lockAll;
        b.title = r.reason ?? '';
      });
    } else {
      this.primaryBtn.textContent = p.label;
      this.primaryBtn.disabled = p.kind === 'none' || !!p.reason || lockAll;
      this.primaryBtn.dataset.m = p.kind === 'unequip' ? 'unequip' : p.kind === 'take' ? 'take' : 'equip';
    }
    const inBag = sel?.where === 'bag';
    const failing = v?.saveHealth === 'failing';
    this.salvageBtn.disabled = !inBag || !!it?.flags.favourite || failing || lockAll;
    this.salvageBtn.title = failing ? SAVE_FAILED_TEXT : it?.flags.favourite ? 'Favourites cannot be salvaged' : '';
    this.junkBtn.disabled = !inBag || lockAll;
    this.junkBtn.classList.toggle('is-on', !!it?.flags.junk);
    this.junkBtn.setAttribute('aria-pressed', it?.flags.junk ? 'true' : 'false');
    this.favBtn.disabled = !inBag || lockAll;
    this.favBtn.classList.toggle('is-on', !!it?.flags.favourite);
    this.favBtn.setAttribute('aria-pressed', it?.flags.favourite ? 'true' : 'false');
    const n = v ? junkUids(v).length : 0;
    this.junkAllBtn.disabled = n === 0 || failing || lockAll;
    if (!this.junkAllBtn.classList.contains('hc-btn--armed')) this.junkAllBtn.textContent = n > 0 ? `Junk all ${n}` : 'Junk all';
    this.sortBtn.disabled = !v || lockAll;
    // The status line explains a disabled Primary (level, bag full …) unless a result message is showing. Looking at
    // the worn weapon (doll square or Worn chip) is not a failed attempt: its "never empty" note is neutral, not red.
    if (!this.statusSticky) {
      const reason = lockAll ? readOnlyText(v) : failing && inBag ? SAVE_FAILED_TEXT : it ? (p.reason ?? '') : '';
      const note = !lockAll && sel?.where === 'worn' && sel.slot === 'weapon' && reason === p.reason;
      this.writeStatus(reason, reason && !note ? 'warn' : '');
    }
  }

  // ───────── input ─────────

  private readonly onPointerDown = (e: PointerEvent): void => {
    const target = e.target as Element | null;
    const ctl = target?.closest?.('[data-m]') as HTMLElement | null;
    const at = nowMs();
    if (ctl && this.root.contains(ctl)) {
      const id = ctl.dataset.m ?? 'control';
      this.host.metric({ kind: 'tap', screen: 'inventory', target: (ctl as HTMLButtonElement).disabled ? `${id}:disabled` : id, at });
      return;
    }
    const l = this.layout;
    if (l && contains(l.thumb, e.clientX, e.clientY)) this.host.metric({ kind: 'tap', screen: 'inventory', target: null, at });
  };

  private tapCell(i: number): void {
    const m = this.model[i];
    this.statusSticky = false;
    this.focusSlot = null;
    for (const a of this.armed) a.disarm();
    if (!m || !m.uid) {
      this.selected = null;
      this.render();
      return;
    }
    this.selected = m.uid;
    this.markSeen(m.uid);
    this.render();
  }

  /**
   * A doll square (see the module doc): a worn item becomes the selection as under the Worn chip; an empty slot
   * switches the filter to its chip, highlights it and says how many bag items fit it.
   */
  private tapDoll(slot: EquipSlot): void {
    const v = this.view;
    for (const a of this.armed) a.disarm();
    this.statusSticky = false;
    if (!v) return;
    const t = dollTap(v, slot, this.chip, this.selected);
    this.chip = t.chip;
    this.selected = t.selected;
    this.focusSlot = t.focusSlot;
    if (t.focusSlot) {
      let n = 0;
      for (const it of v.bag) if (it && fitsSlot(it, slot)) n++;
      this.statusSticky = true;
      this.writeStatus(`${SLOT_LABELS[slot]} slot is empty · ${n === 0 ? 'nothing in the bag fits it' : `${n} bag ${n === 1 ? 'item fits' : 'items fit'} it`}`, '');
    }
    if (t.selected) this.markSeen(t.selected);
    this.render();
  }

  private setChip(id: ChipId): void {
    if (id === this.chip) return;
    this.chip = id;
    this.focusSlot = null;
    this.statusSticky = false;
    if (this.view && this.selected) {
      const loc = locate(this.view, this.selected);
      const visible = id === 'worn' ? loc?.where !== 'bag' : loc?.where === 'bag';
      if (!visible) this.selected = null;
    }
    this.render();
  }

  private markSeen(uid: string): void {
    const v = this.view;
    const loc = v ? locate(v, uid) : null;
    if (!loc || loc.item.flags.seen) return;
    const r = this.host.actions.markSeen([uid]);
    if (r.ok) {
      this.view = this.host.view();
      this.render();
    }
  }

  private doPrimary(): void {
    const p = this.primary;
    if (p.kind === 'equip') this.doEquip(undefined);
    else if (p.kind === 'unequip') {
      const loc = this.view && this.selected ? locate(this.view, this.selected) : null;
      if (loc?.slot) this.run(this.host.actions.unequip(loc.slot), `Unequipped ${itemTitle(loc.item)}`, true);
    } else if (p.kind === 'take' && this.selected) {
      this.run(this.host.actions.takeRecovered(this.selected), 'Moved to the bag', true);
    }
  }

  private doEquip(slot: EquipSlot | undefined): void {
    const v = this.view, uid = this.selected;
    if (!v || !uid) return;
    const loc = locate(v, uid);
    if (!loc) return;
    const c = v.compare(uid, slot);
    // Read before the equip: the competing find is judged against the item worn now — another bag item, or (found one
    // by one) the worn upgrade this equip replaces.
    const fromBag = loc.where === 'bag' && c !== null;
    const other = fromBag && c ? competingFind(v, loc.item, c)?.other ?? replacedCompetitor(loc.item, c, this.floorUpgrades) : null;
    const r = this.host.actions.equip(uid, slot);
    if (r.ok && c && isDecision(c)) { this.logDecision('equip', loc.item, c); this.viewedMixed.delete(uid); }
    else if (r.ok && c && other && !this.competingPairs.has(pairKey(uid, other.uid))) {
      this.logCompeting('equip', loc.item, other, c.slot, c.strikeDelta, c.toughnessDelta);
    }
    if (r.ok && c && other) {
      this.competingPairs.add(pairKey(uid, other.uid));
      this.competingOthers.set(other.uid, { equipped: loc.item, slot: c.slot });
    }
    if (r.ok && fromBag && c && floorUpgrade(loc.item, c)) this.floorUpgrades.set(uid, c.slot);
    this.run(r, `Equipped ${itemTitle(loc.item)}${c && c.replaces.length > 0 ? `; ${c.replaces.map(wornName).join(', ')} went to the bag` : ''}`, true);
  }

  private doSalvage(): void {
    const v = this.view, uid = this.selected;
    if (!v || !uid) return;
    const loc = locate(v, uid);
    if (!loc) return;
    const c = v.compare(uid);
    const r = this.host.actions.salvage([uid]);
    if (r.ok && c && isDecision(c)) { this.logDecision('salvage', loc.item, c); this.viewedMixed.delete(uid); }
    else if (r.ok) this.logCompetingSalvage(v, uid);
    if (r.ok) this.competingOthers.delete(uid);
    this.run(r, `Salvaged ${itemTitle(loc.item)}`, true);
  }

  private doJunk(): void {
    const loc = this.view && this.selected ? locate(this.view, this.selected) : null;
    if (!loc) return;
    this.run(this.host.actions.markJunk(loc.item.uid, !loc.item.flags.junk), loc.item.flags.junk ? 'Junk mark removed' : 'Marked as junk');
  }

  private doFavourite(): void {
    const loc = this.view && this.selected ? locate(this.view, this.selected) : null;
    if (!loc) return;
    this.run(this.host.actions.favourite(loc.item.uid, !loc.item.flags.favourite), loc.item.flags.favourite ? 'Favourite removed' : 'Favourite: never salvaged');
  }

  private doJunkAll(): void {
    const v = this.view;
    if (!v) return;
    const uids = junkUids(v);
    if (uids.length === 0) return;
    const r = this.host.actions.salvage(uids);
    if (r.ok) for (const uid of uids) { this.logCompetingSalvage(v, uid); this.competingOthers.delete(uid); }
    this.run(r, `Salvaged ${uids.length} junk ${uids.length === 1 ? 'item' : 'items'}`, uids.includes(this.selected ?? ''));
  }

  /** Apply an action's result: re-read the view, show the outcome in the status line. */
  private run(r: OpResult, okText: string, clearSelection = false): void {
    for (const a of this.armed) a.disarm();
    this.focusSlot = null;
    if (!r.ok) {
      this.statusSticky = true;
      this.writeStatus(r.reason ?? 'Not possible', 'warn');
      this.view = this.host.view();
      this.render();
      return;
    }
    this.view = this.host.view();
    if (clearSelection || (this.selected && this.view && !locate(this.view, this.selected))) this.selected = null;
    this.statusSticky = true;
    this.writeStatus(okText, 'ok');
    this.render();
  }

  private logDecision(action: 'equip' | 'keep' | 'salvage', item: ItemInstance, c: CompareModel): void {
    const otherUid = c.replaces[0]?.uid ?? null;
    this.host.metric({
      kind: 'decision',
      decision: {
        at: this.host.playSec(), kind: 'mixed', action, uid: item.uid, otherUid, slot: c.slot,
        strikeDelta: c.strikeDelta, toughnessDelta: c.toughnessDelta, text: decisionText(action, item, c),
      },
    });
  }

  /** C7 (b): the salvage of the other item of an equipped competing pair (`v` = the view read before the salvage). */
  private logCompetingSalvage(v: ProfileView, uid: string): void {
    const pend = this.competingOthers.get(uid);
    const loc = pend ? locate(v, uid) : null;
    if (!pend || !loc) return;
    const c = v.compare(uid, pend.slot);
    this.logCompeting('salvage', loc.item, pend.equipped, pend.slot, c?.strikeDelta ?? 0, c?.toughnessDelta ?? 0);
  }

  private logCompeting(action: 'equip' | 'salvage', item: ItemInstance, other: ItemInstance, slot: EquipSlot, strikeDelta: number, toughnessDelta: number): void {
    this.host.metric({
      kind: 'decision',
      decision: {
        at: this.host.playSec(), kind: 'competing', action, uid: item.uid, otherUid: other.uid, slot,
        strikeDelta, toughnessDelta, text: competingText(action, item, other),
      },
    });
  }

  private statusSticky = false;

  private setStatus(text: string): void {
    this.statusSticky = false;
    this.writeStatus(text, '');
  }

  private writeStatus(text: string, tone: '' | 'ok' | 'warn'): void {
    if (this.status.textContent !== text) this.status.textContent = text;
    this.status.dataset.tone = tone;
  }
}

function fmt1(v: number): string { return (Math.round(v * 10) / 10).toFixed(1); }

function lineEl(l: TooltipLine): HTMLElement {
  return h('li', { class: `hc-tip__line hc-tip__line--${l.kind}${l.note ? ' is-inert' : ''}` }, [
    h('span', { class: 'hc-tip__label', text: l.label }),
    l.tier ? h('span', { class: 'hc-tip__tier', text: l.tier }) : null,
    h('span', { class: 'hc-tip__value', text: l.value }),
    l.range ? h('span', { class: 'hc-tip__range', text: l.range }) : null,
    l.note ? h('span', { class: 'hc-tip__note', text: l.note }) : null,
  ]);
}

/** An empty view for the "nothing selected" Primary state. */
function nullView(): ProfileView {
  return {
    heroId: '', hero: { level: 1, xp: 0, xpToNext: 1, strike: 0, toughness: 0, life: 0, armour: 0 },
    equipped: {}, bag: [], recovered: [], wallet: { ash: 0, embers: 0, tears: 0 }, glyphs: {}, stash: null, journal: null,
    saveHealth: 'ok', loadoutVersion: 0, isDebug: false, compare: () => null, markers: () => null,
  };
}
