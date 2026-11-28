/**
 * Pickup toasts (SPEC §7.3; pure timing and merging, tests/ui-hud-dungeon.test.ts). Under the top-centre room
 * label, `pointer-events: none`: at most 3 at once, each 2.5 s; an item toast shows the rarity colour, its frame
 * shape and ▲ / ▲▼ when it upgrades; Commons collapse into one "+3 items" toast; currency reads "+12 Grave Ash"
 * and merges with a visible toast of the same currency; a refused pickup shows "Bag full".
 *
 * The queue never allocates in steady state beyond one record per new toast (pooled by the DOM layer).
 */
import type { CurrencyId, Rarity } from '../../sim/items/types';

export const TOAST_MAX = 3;
export const TOAST_SEC = 2.5;

export const CURRENCY_NAMES: Readonly<Record<CurrencyId, string>> = { ash: 'Grave Ash', embers: 'Oath Embers', tears: "Martyr's Tears" };

export type ToastKind = 'item' | 'commons' | 'currency' | 'notice';

export interface Toast {
  id: number;
  kind: ToastKind;
  rarity: Rarity | null;
  /** Display text ("Kettle Hat", "+3 items", "+12 Grave Ash", "Bag full"). */
  text: string;
  /** '▲' clear upgrade · '▲▼' mixed · ''. */
  mark: '' | '▲' | '▲▼';
  /** Commons collapsed / currency summed. */
  count: number;
  currency: CurrencyId | null;
  /** Seconds left. */
  left: number;
  /** Changes whenever the text changes (the DOM rewrites only then). */
  rev: number;
}

export class ToastQueue {
  readonly visible: Toast[] = [];
  private nextId = 1;
  /** Incremented on every change of the visible list or a toast's text. */
  version = 0;

  /** An item was picked up. `name` / `mark` come from the profile (null name: the rarity label is used). */
  item(rarity: Rarity, name: string | null, mark: Toast['mark']): void {
    if (rarity === 'common' && mark === '') {
      const t = this.find('commons', null);
      if (t) { t.count++; t.text = `+${t.count} items`; t.left = TOAST_SEC; t.rev++; this.version++; return; }
      this.add({ kind: 'commons', rarity: 'common', text: name ?? '+1 item', mark: '', count: 1, currency: null });
      return;
    }
    this.add({ kind: 'item', rarity, text: name ?? `${rarity[0].toUpperCase()}${rarity.slice(1)} item`, mark, count: 1, currency: null });
  }

  currencyGain(id: CurrencyId, amount: number): void {
    if (!(amount > 0)) return;
    const t = this.find('currency', id);
    if (t) { t.count += amount; t.text = `+${t.count} ${CURRENCY_NAMES[id]}`; t.left = TOAST_SEC; t.rev++; this.version++; return; }
    this.add({ kind: 'currency', rarity: null, text: `+${amount} ${CURRENCY_NAMES[id]}`, mark: '', count: amount, currency: id });
  }

  notice(text: string): void {
    const t = this.visible.find((v) => v.kind === 'notice' && v.text === text);
    if (t) { t.left = TOAST_SEC; return; }
    this.add({ kind: 'notice', rarity: null, text, mark: '', count: 1, currency: null });
  }

  /** Advance timers; returns true when the visible list changed. */
  update(dt: number): boolean {
    let changed = false;
    for (let i = this.visible.length - 1; i >= 0; i--) {
      const t = this.visible[i];
      t.left -= dt;
      if (t.left <= 0) { this.visible.splice(i, 1); changed = true; }
    }
    if (changed) this.version++;
    return changed;
  }

  clear(): void {
    if (this.visible.length === 0) return;
    this.visible.length = 0;
    this.version++;
  }

  private find(kind: ToastKind, currency: CurrencyId | null): Toast | undefined {
    for (const t of this.visible) if (t.kind === kind && t.currency === currency) return t;
    return undefined;
  }

  private add(t: Omit<Toast, 'id' | 'left' | 'rev'>): void {
    // A commons toast that just started reads "+1 item" only when no name was given; normalise to the count form.
    const toast: Toast = { ...t, id: this.nextId++, left: TOAST_SEC, rev: 0 };
    if (toast.kind === 'commons') toast.text = toast.count > 1 ? `+${toast.count} items` : t.text;
    if (this.visible.length >= TOAST_MAX) this.visible.shift();
    this.visible.push(toast);
    this.version++;
  }
}
