/**
 * Character set of the bitmap fonts (FONT_NUMBERS, FONT_LABEL), pure so DOM-free tests can check strings
 * against it (SPEC §0, §3.10: every displayed content name; §7.6: world labels truncate with ASCII "...").
 * The fonts have NO "…", "·" or "–". Owner: stream D.
 */

/** Ranges and extra characters installed into both bitmap fonts (BitmapFont.install `chars`). */
export const FONT_CHAR_RANGES: readonly (readonly [string, string] | string)[] = [['a', 'z'], ['A', 'Z'], ['0', '9'], ' .,:;!?+-%/()\'"&'];

/** Every character the bitmap fonts can draw. */
export function fontCharset(): ReadonlySet<string> {
  const out = new Set<string>();
  for (const r of FONT_CHAR_RANGES) {
    if (typeof r === 'string') for (const c of r) out.add(c);
    else for (let c = r[0].charCodeAt(0); c <= r[1].charCodeAt(0); c++) out.add(String.fromCharCode(c));
  }
  return out;
}

/** Characters of `s` the bitmap fonts cannot draw (empty = drawable). */
export function undrawable(s: string): string[] {
  const set = fontCharset();
  return [...new Set([...s].filter((c) => !set.has(c)))];
}
