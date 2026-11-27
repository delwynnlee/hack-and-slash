/**
 * Elite name-plate rule (pure; tests/render-entities-nameplate.test.ts).
 *
 * Creative direction D8: several elite name plates floating at once clutter the fight, so a plate shows
 * only for the targeted elite, or for NAMEPLATE_SPAWN_SEC after the elite appears (so its arrival is
 * announced by name), then fades out over NAMEPLATE_FADE_SEC. Otherwise the elite is marked by its
 * tint and aura alone. Health bars keep their own rule (shown while recently damaged).
 */

/** Seconds an elite's name plate shows after it appears. */
export const NAMEPLATE_SPAWN_SEC = 1.5;
/** Seconds the spawn plate takes to fade out. */
export const NAMEPLATE_FADE_SEC = 0.35;

/**
 * Wanted name-plate opacity.
 * @param elite whether the entity is an elite (only elites carry plates)
 * @param targeted whether it is the target the HUD shows
 * @param age seconds since the entity's view appeared
 */
export function nameplateAlpha(elite: boolean, targeted: boolean, age: number): number {
  if (!elite) return 0;
  if (targeted) return 1;
  if (!(age >= 0)) return 1;
  if (age <= NAMEPLATE_SPAWN_SEC) return 1;
  const k = (age - NAMEPLATE_SPAWN_SEC) / NAMEPLATE_FADE_SEC;
  return k >= 1 ? 0 : 1 - k;
}

/** Ease a shown opacity toward the wanted one (fast in, a little slower out). */
export function easePlate(current: number, want: number, dt: number): number {
  const rate = want > current ? 12 : 7;
  const next = current + (want - current) * Math.min(1, Math.max(0, dt) * rate);
  return Math.abs(next - want) < 0.01 ? want : next;
}
