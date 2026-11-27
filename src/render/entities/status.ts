/**
 * Status-effect visuals: multiplicative body tints (pure, unit-tested) and the per-status particle
 * cadence used by EntityLayer (burning embers, bleed drips, poison bubbles, frost motes, shock sparks,
 * stun swirl).
 */
import type { StatusId, StatusInstance } from '../../sim/types';

/** Multiply two 0xRRGGBB colours channel-wise. */
export function mulColor(a: number, b: number): number {
  const r = (((a >> 16) & 255) * ((b >> 16) & 255)) / 255;
  const g = (((a >> 8) & 255) * ((b >> 8) & 255)) / 255;
  const bl = ((a & 255) * (b & 255)) / 255;
  return (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(bl);
}

/** Linear blend between two colours (t = 0 → a). */
export function mixColor(a: number, b: number, t: number): number {
  const k = t < 0 ? 0 : t > 1 ? 1 : t;
  const r = ((a >> 16) & 255) + ((((b >> 16) & 255) - ((a >> 16) & 255)) * k);
  const g = ((a >> 8) & 255) + ((((b >> 8) & 255) - ((a >> 8) & 255)) * k);
  const bl = (a & 255) + (((b & 255) - (a & 255)) * k);
  return (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(bl);
}

const STATUS_TINT: Partial<Record<StatusId, number>> = {
  burn: 0xffb487,
  bleed: 0xffcfcf,
  poison: 0xc0e39a,
  chill: 0xa9c9ff,
  shock: 0xd6e4ff,
  slow: 0xb8c0d0,
  vulnerable: 0xffb8b0,
  enrage: 0xffa08a,
  weaken: 0xbdb6b3,
  fortify: 0xffeccc,
};

/**
 * Combined body tint for an entity: base tint (elites) × every active status tint, with a gentle pulse
 * on damaging statuses so they read at a glance.
 */
export function statusTint(base: number | null, statuses: readonly StatusInstance[], time: number): number {
  let c = base ?? 0xffffff;
  for (let i = 0; i < statuses.length; i++) {
    const s = statuses[i];
    const t = STATUS_TINT[s.id];
    if (t === undefined) continue;
    const pulse = s.id === 'burn' || s.id === 'shock' || s.id === 'vulnerable' ? 0.55 + 0.45 * Math.sin(time * (s.id === 'shock' ? 31 : 7)) : 1;
    c = mulColor(c, mixColor(0xffffff, t, pulse));
  }
  return c;
}

/** Seconds between particle emissions for a status (0 = no particles). */
export function statusEmitInterval(id: StatusId): number {
  switch (id) {
    case 'burn': return 0.07;
    case 'bleed': return 0.22;
    case 'poison': return 0.2;
    case 'chill': return 0.18;
    case 'shock': return 0.16;
    case 'stun': return 0.08;
    case 'enrage': return 0.25;
    default: return 0;
  }
}
