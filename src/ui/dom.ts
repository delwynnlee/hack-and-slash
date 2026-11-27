/**
 * Tiny DOM construction helpers for the UI layer (no framework). Elements are built once; per-frame
 * code updates them through the cached writers in hud/slots.ts.
 */
export type Child = Node | string | null | undefined | false;
export type Attrs = Record<string, string | number | boolean | undefined | null>;

/**
 * Create an element. Special attribute keys: `class`, `text` (textContent) and `html` (trusted static
 * markup only). `true` sets a boolean attribute, `false` / null / undefined skip it.
 */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, children: readonly Child[] = []): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const key in attrs) {
    const v = attrs[key];
    if (v === undefined || v === null || v === false) continue;
    if (key === 'class') el.className = String(v);
    else if (key === 'text') el.textContent = String(v);
    else if (key === 'html') el.innerHTML = String(v);
    else el.setAttribute(key, v === true ? '' : String(v));
  }
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

/** A real <button type="button"> with a click handler. */
export function button(className: string, label: string | Node, onClick: (e: MouseEvent) => void, attrs: Attrs = {}): HTMLButtonElement {
  const b = h('button', { type: 'button', class: className, ...attrs }, [label]);
  b.addEventListener('click', onClick);
  return b;
}

/** Thin gold ornamental rule with a centre lozenge. */
export function ornamentRule(className = ''): HTMLElement {
  return h('div', { class: `hc-rule ${className}`.trim(), 'aria-hidden': 'true' }, [h('span', { class: 'hc-rule__gem' })]);
}

let idCounter = 0;
/** Document-unique id with a readable prefix. */
export function uid(prefix: string): string {
  return `${prefix}-${++idCounter}`;
}

/** Focusable, visible descendants (buttons, inputs, explicit tabindex) in document order. */
export function focusablesIn(root: HTMLElement): HTMLElement[] {
  const list = root.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])');
  const out: HTMLElement[] = [];
  for (const el of Array.from(list)) {
    if (el.closest('[inert]')) continue;
    if (el.getClientRects().length === 0) continue;
    out.push(el);
  }
  return out;
}
