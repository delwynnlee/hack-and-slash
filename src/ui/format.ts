/**
 * Number and time formatting for the HUD and menus (pure, unit-tested in tests/ui-format.test.ts).
 * Thousands are grouped with a narrow no-break space ("12 480"), the typographic choice for a
 * serif interface; durations read "0:42", "12:05", "1:02:03".
 */
const GROUP = ' ';

/** Rounded integer with digit grouping; non-finite values render as an em dash. */
export function formatInt(n: number): string {
  if (!Number.isFinite(n)) return '—';
  const neg = n < 0;
  const digits = String(Math.round(Math.abs(n)));
  let out = '';
  for (let i = 0; i < digits.length; i++) {
    if (i > 0 && (digits.length - i) % 3 === 0) out += GROUP;
    out += digits[i];
  }
  return neg && digits !== '0' ? '−' + out : out;
}

/** m:ss below an hour, h:mm:ss above; negative or non-finite values clamp to 0:00. */
export function formatDuration(sec: number): string {
  const total = Number.isFinite(sec) && sec > 0 ? Math.floor(sec) : 0;
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = s < 10 ? `0${s}` : String(s);
  if (h > 0) return `${h}:${m < 10 ? `0${m}` : m}:${ss}`;
  return `${m}:${ss}`;
}

/** 0.8 → "80%". */
export function formatPercent(v: number): string {
  return `${Math.round((Number.isFinite(v) ? v : 0) * 100)}%`;
}

/** 1.5 → "1.5×", 2 → "2×". */
export function formatMultiplier(v: number): string {
  const r = Math.round(v * 100) / 100;
  return `${r}×`;
}

/** ISO timestamp → "Build 2026-11-27 09:31 UTC"; anything unparseable → "Build dev". */
export function formatBuildStamp(iso: string | undefined | null): string {
  const t = iso ? Date.parse(iso) : NaN;
  if (!Number.isFinite(t)) return 'Build dev';
  const d = new Date(t);
  const p = (n: number): string => (n < 10 ? `0${n}` : String(n));
  return `Build ${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())} UTC`;
}

/** Singular/plural helper: plural(1, 'foe') → "1 foe", plural(3, 'foe') → "3 foes". */
export function plural(n: number, word: string, pluralWord = `${word}s`): string {
  return `${formatInt(n)} ${Math.round(n) === 1 ? word : pluralWord}`;
}
