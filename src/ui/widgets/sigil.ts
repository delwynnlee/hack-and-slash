/**
 * The Covenant sigil: a broken seal ring pierced by a vertical blade. Original artwork, drawn in a
 * -50..50 viewBox. The same geometry is used by public/icons/favicon.svg and scripts/make-icons.py.
 *
 * `prefix` keeps gradient ids unique when several sigils share a document.
 */

/** Outer ring broken at top and bottom where the blade passes (gap half-angle 13 degrees). */
const RING = 'M8.55 -37.03 A38 38 0 0 1 8.55 37.03 M-8.55 37.03 A38 38 0 0 1 -8.55 -37.03';
/** Inner hairline ring with a wider gap. */
const INNER = 'M9.36 -30.6 A32 32 0 0 1 9.36 30.6 M-9.36 30.6 A32 32 0 0 1 -9.36 -30.6';
/** Radial ticks at the four ends of the outer ring. */
const TICKS = 'M7.87 -34.1 L9.22 -39.95 M7.87 34.1 L9.22 39.95 M-7.87 34.1 L-9.22 39.95 M-7.87 -34.1 L-9.22 -39.95';
/** Four covenant marks on the ring diagonals. */
const MARKS = 'M26.87 -30.9 L29.9 -26.87 L26.87 -22.84 L23.84 -26.87 Z M26.87 22.84 L29.9 26.87 L26.87 30.9 L23.84 26.87 Z '
  + 'M-26.87 22.84 L-23.84 26.87 L-26.87 30.9 L-29.9 26.87 Z M-26.87 -30.9 L-23.84 -26.87 L-26.87 -22.84 L-29.9 -26.87 Z';
const POMMEL = 'M0 -48.5 L3.4 -44 L0 -39.5 L-3.4 -44 Z';
const GRIP = 'M-1.7 -39.6 L1.7 -39.6 L1.7 -30.6 L-1.7 -30.6 Z';
const GUARD = 'M-16 -31.6 Q0 -27.2 16 -31.6 L14.6 -27.4 Q0 -23.6 -14.6 -27.4 Z';
const BLADE = 'M-3.8 -25.6 L3.8 -25.6 L3.3 29 L0 45 L-3.3 29 Z';
const FULLER = 'M0 -23 L0 26';

export interface SigilOptions {
  /** Unique id prefix for gradients. */
  prefix: string;
  /** CSS class on the <svg>. */
  className?: string;
  /** Draw the soft radial glow behind the seal. */
  glow?: boolean;
  /** Accessible label; when omitted the sigil is decorative (aria-hidden). */
  label?: string;
}

export function sigilSvg(o: SigilOptions): string {
  const p = o.prefix;
  const a11y = o.label ? `role="img" aria-label="${o.label}"` : 'aria-hidden="true" focusable="false"';
  const glow = o.glow
    ? `<circle r="46" fill="url(#${p}glow)"/>`
    : '';
  return `<svg class="${o.className ?? ''}" viewBox="-50 -50 100 100" ${a11y}>
<defs>
  <linearGradient id="${p}gold" x1="0" y1="-50" x2="0" y2="50" gradientUnits="userSpaceOnUse">
    <stop offset="0" stop-color="#f3dc9a"/><stop offset="0.45" stop-color="#c9a24c"/><stop offset="1" stop-color="#7a5a1e"/>
  </linearGradient>
  <linearGradient id="${p}steel" x1="-4" y1="0" x2="4" y2="0" gradientUnits="userSpaceOnUse">
    <stop offset="0" stop-color="#8f7a4a"/><stop offset="0.5" stop-color="#f6e7bd"/><stop offset="1" stop-color="#9a8048"/>
  </linearGradient>
  <radialGradient id="${p}glow" cx="0" cy="0" r="46" gradientUnits="userSpaceOnUse">
    <stop offset="0" stop-color="#e0a64a" stop-opacity="0.32"/><stop offset="0.55" stop-color="#8a1c1c" stop-opacity="0.12"/><stop offset="1" stop-color="#000" stop-opacity="0"/>
  </radialGradient>
</defs>
${glow}
<g fill="none" stroke-linecap="round">
  <path d="${INNER}" stroke="url(#${p}gold)" stroke-width="1.1" opacity="0.55"/>
  <path d="${RING}" stroke="url(#${p}gold)" stroke-width="3.2"/>
  <path d="${TICKS}" stroke="url(#${p}gold)" stroke-width="1.6"/>
</g>
<path d="${MARKS}" fill="url(#${p}gold)"/>
<path d="${BLADE}" fill="url(#${p}steel)" stroke="#2a1d0a" stroke-width="0.8" stroke-linejoin="round"/>
<path d="${FULLER}" stroke="#5c4519" stroke-width="0.9" opacity="0.7"/>
<path d="${GUARD}" fill="url(#${p}gold)" stroke="#2a1d0a" stroke-width="0.8" stroke-linejoin="round"/>
<path d="${GRIP}" fill="#4a3519" stroke="#2a1d0a" stroke-width="0.6"/>
<path d="${POMMEL}" fill="url(#${p}gold)" stroke="#2a1d0a" stroke-width="0.8" stroke-linejoin="round"/>
</svg>`;
}
