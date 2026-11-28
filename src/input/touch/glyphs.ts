/**
 * Inline SVG glyphs for the touch controls, drawn for a viewBox of -50..50 (glyph art within ±34).
 * Bone-white shapes with gold accents and a near-black outline so they read on the dark iron disks.
 *
 * Glyph ids: grave_cleave (greatsword), ruinous_leap (descending arc + crack), reaping_gale (spiral of
 * blades), earthsplitter (fissure), dodge, potion (flask), pause, bag (M2: a strapped satchel). Unknown ids get a
 * neutral rune.
 * `p` is the per-instance id prefix of the shared gradients (see defsMarkup).
 */
export type GlyphId = 'grave_cleave' | 'ruinous_leap' | 'reaping_gale' | 'earthsplitter' | 'dodge' | 'potion' | 'pause' | 'bag';

const OUTLINE = '#0b0a0c';

const greatsword = (p: string): string => `
<path d="M-31 12 C-33 -10 -18 -28 4 -33 C-12 -24 -22 -10 -22 10 Z" fill="url(#${p}gold)" opacity="0.42"/>
<g transform="rotate(45)">
  <path d="M0 -36 L5.5 -27 L5.5 7 L-5.5 7 L-5.5 -27 Z" fill="url(#${p}bone)" stroke="${OUTLINE}" stroke-width="1.8" stroke-linejoin="round"/>
  <path d="M0 -29 L0 4" stroke="rgba(70,62,50,0.75)" stroke-width="1.4"/>
  <path d="M-15 7 L15 7 L12.5 12.5 L-12.5 12.5 Z" fill="url(#${p}gold)" stroke="${OUTLINE}" stroke-width="1.5" stroke-linejoin="round"/>
  <rect x="-2.8" y="12.5" width="5.6" height="13" fill="#4a3426" stroke="${OUTLINE}" stroke-width="1.3"/>
  <circle cy="29.5" r="4.3" fill="url(#${p}gold)" stroke="${OUTLINE}" stroke-width="1.4"/>
</g>`;

const ruinousLeap = (p: string): string => `
<path d="M-30 23 L30 23" stroke="url(#${p}bone)" stroke-width="2.6" stroke-linecap="round" opacity="0.75"/>
<path d="M-27 17 C-24 -28 6 -33 10 8" fill="none" stroke="url(#${p}bone)" stroke-width="3.4" stroke-dasharray="6 4.5" stroke-linecap="round"/>
<path d="M2.5 4 L10.5 19 L17.5 3.5 Z" fill="url(#${p}gold)" stroke="${OUTLINE}" stroke-width="1.4" stroke-linejoin="round"/>
<path d="M10.5 23 L6.5 29 L11 34 M10.5 23 L17 28.5 L15 34 M10.5 23 L0 25.5 M10.5 23 L23 24.5" fill="none" stroke="#f0e2bf" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M-1 15 L-7 10 M22 15 L28 9.5" stroke="url(#${p}gold)" stroke-width="2.2" stroke-linecap="round"/>`;

const galeBlade = (p: string, rot: number): string =>
  `<path transform="rotate(${rot})" d="M3 -8 C17 -19 31 -11 33 6 C24 -4 14 -5 5.5 1 Z" fill="url(#${p}bone)" stroke="${OUTLINE}" stroke-width="1.6" stroke-linejoin="round"/>`;

const reapingGale = (p: string): string => `
<g fill="none" stroke="rgba(240,232,212,0.32)" stroke-width="1.6" stroke-linecap="round">
  <path d="M0 -22 A22 22 0 0 1 19 11"/><path transform="rotate(120)" d="M0 -22 A22 22 0 0 1 19 11"/><path transform="rotate(240)" d="M0 -22 A22 22 0 0 1 19 11"/>
</g>
${galeBlade(p, 0)}${galeBlade(p, 120)}${galeBlade(p, 240)}
<circle r="6.5" fill="url(#${p}gold)" stroke="${OUTLINE}" stroke-width="1.5"/>`;

const earthsplitter = (p: string): string => `
<path d="M-33 30 L33 30" stroke="url(#${p}bone)" stroke-width="2.4" stroke-linecap="round" opacity="0.6"/>
<path d="M-2 -33 L3 -24 L-1 -16 L6 -6 L1 3 L9 13 L5 30 L-9 30 L-4 16 L-11 6 L-5 -4 L-11 -13 L-5 -23 Z" fill="url(#${p}ember)" stroke="url(#${p}bone)" stroke-width="2" stroke-linejoin="round"/>
<path d="M-24 14 L-16 6 L-12 16 Z M17 4 L27 -1 L25 11 Z M-21 -8 L-15 -14 L-13 -6 Z M14 -18 L21 -21 L19 -13 Z" fill="url(#${p}bone)" stroke="${OUTLINE}" stroke-width="1.3" stroke-linejoin="round"/>`;

const dodge = (p: string): string => `
<g fill="none" stroke-linecap="round" stroke-linejoin="round">
  <path d="M-24 -18 L-8 0 L-24 18" stroke="url(#${p}bone)" stroke-width="6" opacity="0.22"/>
  <path d="M-10 -18 L6 0 L-10 18" stroke="url(#${p}bone)" stroke-width="6" opacity="0.5"/>
  <path d="M4 -20 L22 0 L4 20" stroke="${OUTLINE}" stroke-width="9.5"/>
  <path d="M4 -20 L22 0 L4 20" stroke="url(#${p}gold)" stroke-width="6.5"/>
</g>`;

const potion = (p: string): string => `
<path d="M-6.5 -24 L6.5 -24 L6.5 -11 C18 -6 24 2 24 11 C24 24 13 32 0 32 C-13 32 -24 24 -24 11 C-24 2 -18 -6 -6.5 -11 Z" fill="rgba(24,22,28,0.92)" stroke="${OUTLINE}" stroke-width="4.2" stroke-linejoin="round"/>
<path d="M-22 7 C-11 2 10 12 22 5 C23.5 22 12 30 0 30 C-12 30 -23.5 22 -22 7 Z" fill="url(#${p}blood)"/>
<path d="M-6.5 -24 L6.5 -24 L6.5 -11 C18 -6 24 2 24 11 C24 24 13 32 0 32 C-13 32 -24 24 -24 11 C-24 2 -18 -6 -6.5 -11 Z" fill="none" stroke="url(#${p}bone)" stroke-width="2.3" stroke-linejoin="round"/>
<rect x="-8.5" y="-32" width="17" height="9" rx="2.2" fill="#6e5038" stroke="${OUTLINE}" stroke-width="1.5"/>
<path d="M-14 0 C-17.5 8 -16.5 16 -11.5 21" fill="none" stroke="rgba(255,255,255,0.38)" stroke-width="2.6" stroke-linecap="round"/>`;

const pause = (p: string): string => `
<rect x="-14" y="-18" width="9.5" height="36" rx="2.4" fill="url(#${p}bone)" stroke="${OUTLINE}" stroke-width="1.6"/>
<rect x="4.5" y="-18" width="9.5" height="36" rx="2.4" fill="url(#${p}bone)" stroke="${OUTLINE}" stroke-width="1.6"/>`;

/** M2 bag control: a leather satchel with a gold buckle (original procedural art, same style as pause). */
const bag = (p: string): string => `
<path d="M-9 -17 C-9 -27 9 -27 9 -17" fill="none" stroke="url(#${p}bone)" stroke-width="3.4" stroke-linecap="round"/>
<path d="M-21 -13 L21 -13 L24 20 C24 25 20 27 16 27 L-16 27 C-20 27 -24 25 -24 20 Z" fill="#5a3f2a" stroke="${OUTLINE}" stroke-width="2" stroke-linejoin="round"/>
<path d="M-21 -13 L21 -13 L22 0 C10 6 -10 6 -22 0 Z" fill="url(#${p}bone)" stroke="${OUTLINE}" stroke-width="1.6" stroke-linejoin="round"/>
<rect x="-5" y="-2" width="10" height="10" rx="1.6" fill="url(#${p}gold)" stroke="${OUTLINE}" stroke-width="1.4"/>
<path d="M-17 13 L17 13" stroke="rgba(20,14,10,0.6)" stroke-width="1.6" stroke-linecap="round"/>`;

const rune = (p: string): string => `
<path d="M0 -28 L20 0 L0 28 L-20 0 Z" fill="none" stroke="url(#${p}bone)" stroke-width="3" stroke-linejoin="round"/>
<path d="M0 -16 L0 16 M-8 -4 L8 4" stroke="url(#${p}gold)" stroke-width="2.6" stroke-linecap="round"/>`;

const GLYPHS: Record<GlyphId, (p: string) => string> = {
  grave_cleave: greatsword,
  ruinous_leap: ruinousLeap,
  reaping_gale: reapingGale,
  earthsplitter,
  dodge,
  potion,
  pause,
  bag,
};

export function isGlyphId(id: string): id is GlyphId {
  return Object.prototype.hasOwnProperty.call(GLYPHS, id);
}

/** SVG markup (children of a <g>) for a glyph id; unknown ids render a neutral rune. */
export function glyphMarkup(id: string, prefix: string): string {
  return isGlyphId(id) ? GLYPHS[id](prefix) : rune(prefix);
}

/** Shared gradients, emitted once per input layer. Ids are `${prefix}<name>`. */
export function defsMarkup(p: string): string {
  return `<defs>
<radialGradient id="${p}iron" cx="50%" cy="36%" r="68%">
  <stop offset="0" stop-color="#3b3b42"/><stop offset="0.55" stop-color="#1d1c21"/><stop offset="1" stop-color="#0b0a0d"/>
</radialGradient>
<radialGradient id="${p}inner" cx="50%" cy="50%" r="50%">
  <stop offset="0.6" stop-color="#000" stop-opacity="0"/><stop offset="0.86" stop-color="#000" stop-opacity="0.32"/><stop offset="1" stop-color="#000" stop-opacity="0.68"/>
</radialGradient>
<linearGradient id="${p}gold" x1="0" y1="0" x2="0" y2="1">
  <stop offset="0" stop-color="#f0cf78"/><stop offset="0.48" stop-color="#a9802f"/><stop offset="1" stop-color="#4f3812"/>
</linearGradient>
<linearGradient id="${p}bone" x1="0" y1="0" x2="0.35" y2="1">
  <stop offset="0" stop-color="#f6efdd"/><stop offset="0.5" stop-color="#cfc4a8"/><stop offset="1" stop-color="#8a7f66"/>
</linearGradient>
<linearGradient id="${p}ember" x1="0" y1="0" x2="0" y2="1">
  <stop offset="0" stop-color="#fff2c8"/><stop offset="0.35" stop-color="#ff9a3c"/><stop offset="0.75" stop-color="#b23a30"/><stop offset="1" stop-color="#3a0b0d"/>
</linearGradient>
<linearGradient id="${p}blood" x1="0" y1="0" x2="0" y2="1">
  <stop offset="0" stop-color="#c2402f"/><stop offset="1" stop-color="#4a0b0c"/>
</linearGradient>
<linearGradient id="${p}rage" x1="0" y1="1" x2="0" y2="0">
  <stop offset="0" stop-color="#7a1a1c"/><stop offset="0.55" stop-color="#c2402f"/><stop offset="1" stop-color="#ffb347"/>
</linearGradient>
<radialGradient id="${p}joy" cx="50%" cy="50%" r="50%">
  <stop offset="0.55" stop-color="#0c0b0e" stop-opacity="0.12"/><stop offset="0.93" stop-color="#0c0b0e" stop-opacity="0.5"/><stop offset="1" stop-color="#0c0b0e" stop-opacity="0"/>
</radialGradient>
</defs>`;
}
