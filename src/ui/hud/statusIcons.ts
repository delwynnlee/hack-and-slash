/**
 * Status-effect glyphs (inline SVG symbols, viewBox -10..10, drawn in currentColor) and their names.
 * The sprite is injected once per HUD; icons reference it with <use href="#hc-st-<id>">.
 */
import type { StatusId } from '../../sim/types';

export interface StatusMeta { label: string; harmful: boolean }

export const STATUS_META: Readonly<Record<StatusId, StatusMeta>> = {
  bleed: { label: 'Bleeding', harmful: true },
  burn: { label: 'Burning', harmful: true },
  poison: { label: 'Poisoned', harmful: true },
  chill: { label: 'Chilled', harmful: true },
  shock: { label: 'Shocked', harmful: true },
  slow: { label: 'Slowed', harmful: true },
  stun: { label: 'Stunned', harmful: true },
  vulnerable: { label: 'Vulnerable', harmful: true },
  weaken: { label: 'Weakened', harmful: true },
  fortify: { label: 'Fortified', harmful: false },
  enrage: { label: 'Enraged', harmful: false },
};

const star = (cx: number, cy: number, r: number): string =>
  `M${cx} ${cy - r} L${cx + r * 0.3} ${cy - r * 0.3} L${cx + r} ${cy} L${cx + r * 0.3} ${cy + r * 0.3} L${cx} ${cy + r} L${cx - r * 0.3} ${cy + r * 0.3} L${cx - r} ${cy} L${cx - r * 0.3} ${cy - r * 0.3} Z`;

const GLYPHS: Readonly<Record<StatusId, string>> = {
  bleed: '<path d="M0 -8.5 C3.6 -3 6 0.2 6 3.2 A6 6 0 0 1 -6 3.2 C-6 0.2 -3.6 -3 0 -8.5 Z"/><path d="M-2.6 2.6 A2.8 2.8 0 0 0 0.4 5.6" fill="none" stroke="rgba(0,0,0,.45)" stroke-width="1.2" stroke-linecap="round"/>',
  burn: '<path d="M0.5 -9 C1.5 -5 6.5 -2.5 6.5 2.6 A6.5 6.5 0 0 1 -6.5 2.6 C-6.5 -0.8 -4.6 -2.6 -3.4 -5.2 C-2.6 -2.4 -1.6 -1.4 -0.4 -0.8 C0.6 -3.4 0.9 -6 0.5 -9 Z"/>',
  poison: '<circle cx="-1.6" cy="3" r="4.8"/><circle cx="4" cy="-3.6" r="2.6"/><circle cx="-3.6" cy="-5.6" r="1.7"/>',
  chill: '<g fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><path d="M0 -8.5 V8.5 M-7.4 -4.25 L7.4 4.25 M-7.4 4.25 L7.4 -4.25"/><path d="M-2.4 -7 L0 -4.6 L2.4 -7 M-2.4 7 L0 4.6 L2.4 7"/></g>',
  shock: '<path d="M2.4 -9 L-5.4 1.2 L-0.6 1.2 L-2.6 9 L5.6 -1.8 L0.8 -1.8 Z"/>',
  slow: '<path d="M-6 -8.5 H6 V-6.6 L1.6 0 L6 6.6 V8.5 H-6 V6.6 L-1.6 0 L-6 -6.6 Z"/><path d="M-3.4 6.6 H3.4 L0 3 Z" fill="rgba(0,0,0,.45)"/>',
  stun: `<path d="${star(0, -4.6, 4.2)} ${star(-5, 3.6, 3.4)} ${star(5, 3.6, 3.4)}"/>`,
  vulnerable: '<path d="M0 -8.8 L7 -6 V0 C7 4.8 3.6 7.6 0 9 C-3.6 7.6 -7 4.8 -7 0 V-6 Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M-1 -7 L1.6 -2.4 L-1.6 0.6 L1.4 5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/>',
  weaken: '<path d="M-2.2 -8.5 H2.2 V0.8 H6.4 L0 8.6 L-6.4 0.8 H-2.2 Z"/>',
  fortify: '<path d="M0 -8.8 L7 -6 V0 C7 4.8 3.6 7.6 0 9 C-3.6 7.6 -7 4.8 -7 0 V-6 Z"/><path d="M0 -6.4 V6.4" stroke="rgba(0,0,0,.4)" stroke-width="1.4"/>',
  enrage: '<g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M-6.5 -7 C-3.5 -2 -3.5 3 -6 8"/><path d="M-0.6 -8.5 C2.2 -3 2.2 3 -0.4 8.5"/><path d="M5.2 -7 C7.8 -2 7.8 3 5.4 8"/></g>',
};

export const STATUS_SPRITE_ID_PREFIX = 'hc-st-';

/** Hidden <svg> holding one <symbol> per status. Inject once per document. */
export function statusSpriteMarkup(): string {
  let symbols = '';
  for (const id of Object.keys(GLYPHS) as StatusId[]) {
    symbols += `<symbol id="${STATUS_SPRITE_ID_PREFIX}${id}" viewBox="-10 -10 20 20" fill="currentColor">${GLYPHS[id]}</symbol>`;
  }
  return `<svg class="hc-sprite" width="0" height="0" aria-hidden="true" focusable="false">${symbols}</svg>`;
}
