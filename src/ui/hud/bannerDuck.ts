/**
 * Does the announcement banner cover the Revenant? (pure; tests/ui-banner-duck.test.ts)
 *
 * Near the north walls the camera may frame the feet as high as 0.30 H (ARCHITECTURE.md "Camera
 * framing"), which puts the head inside the banner band (bottom ≤ 0.30 H). The HUD then fades the
 * banner back instead of letting its subtitle cross the head.
 */
export interface BannerRect { left: number; top: number; right: number; bottom: number }

/** Screen half-width (points) of the Revenant's body around its feet → head line, plus a margin. */
export const DUCK_HALF_WIDTH = 26;
/**
 * Points the head must reach into the banner before it fades: with the feet at the top of the comfort
 * rectangle (0.42 H) the hood just touches the banner's bottom edge, which needs no fade.
 */
export const DUCK_MIN_OVERLAP = 8;

/**
 * True when the body column from `head` to `feet` (screen points; `head.y` < `feet.y`) widened by
 * `halfWidth` on each side intersects `rect`, reaching at least `minOverlap` above its bottom edge.
 */
export function bannerCoversBody(
  rect: BannerRect,
  head: { x: number; y: number },
  feet: { x: number; y: number },
  halfWidth = DUCK_HALF_WIDTH,
  minOverlap = DUCK_MIN_OVERLAP,
): boolean {
  if (!(rect.right > rect.left && rect.bottom > rect.top)) return false;
  const top = Math.min(head.y, feet.y), bottom = Math.max(head.y, feet.y);
  const left = Math.min(head.x, feet.x) - halfWidth, right = Math.max(head.x, feet.x) + halfWidth;
  return left < rect.right && right > rect.left && top < rect.bottom - minOverlap && bottom > rect.top;
}

/**
 * Inc 3 (SPEC §7.7): the small in-encounter reveal banner never covers `radius` screen points around `centre` (the
 * hero's mid-body, the radius being 3 u projected): true when the circle's bounding square intersects `rect`.
 */
export function bannerCoversArea(rect: BannerRect, centre: { x: number; y: number }, radius: number): boolean {
  if (!(rect.right > rect.left && rect.bottom > rect.top) || !(radius > 0)) return false;
  return centre.x - radius < rect.right && centre.x + radius > rect.left && centre.y - radius < rect.bottom && centre.y + radius > rect.top;
}
