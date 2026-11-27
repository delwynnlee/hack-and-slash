/**
 * Live banner subtitles (pure; tests/ui-banner-countdown.test.ts). Creative direction D8.
 *
 * The director announces "Wave 1 begins in 3 seconds" / "Wave 2 in 4 seconds" once; a banner holding
 * that text for 2.4 s would contradict the live wave counter. A subtitle ending in "in N second(s)" is
 * treated as a countdown template: while the director counts down it shows the live whole seconds,
 * and once the count is over (or there is no director) the number is dropped ("Wave 2 begins").
 */

/** Director fields the live subtitle needs. */
export interface CountdownSource { phase: string; countdown: number }

const COUNTDOWN_RE = /^(.*?)\s+in\s+(\d+)\s+seconds?(\.?)$/i;

/** The text before " in N seconds" when `sub` is a countdown subtitle, else null. */
export function countdownStem(sub: string | undefined): string | null {
  if (!sub) return null;
  const m = COUNTDOWN_RE.exec(sub.trim());
  return m ? m[1] : null;
}

/**
 * What liveSub's output depends on, as a number (whole seconds left while counting, 0 once the count
 * is over, -1 without a director): the banner rebuilds its subtitle only when this changes.
 */
export function liveKey(d: CountdownSource | null | undefined): number {
  if (!d) return -1;
  const counting = (d.phase === 'intro' || d.phase === 'intermission') && d.countdown > 0;
  return counting ? Math.max(1, Math.ceil(d.countdown - 1e-9)) : 0;
}

/** The subtitle to show now: live seconds while counting down, no number otherwise. */
export function liveSub(sub: string | undefined, d: CountdownSource | null | undefined): string {
  const stem = countdownStem(sub);
  if (stem === null) return sub ?? '';
  const counting = !!d && (d.phase === 'intro' || d.phase === 'intermission') && d.countdown > 0;
  if (counting) {
    const n = Math.max(1, Math.ceil((d as CountdownSource).countdown - 1e-9));
    return `${stem} in ${n} ${n === 1 ? 'second' : 'seconds'}`;
  }
  return /\bbegins$/i.test(stem) ? stem : `${stem} begins`;
}
