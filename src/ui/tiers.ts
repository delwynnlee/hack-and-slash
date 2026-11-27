/**
 * Presentation data of the three laboratory power tiers (names, levels and one-line blurbs shown on
 * the title screen, HUD and results). Gameplay numbers live in the simulation (docs/M1_COMBAT_SPEC.md).
 */
import type { PowerTierId } from '../sim/types';

export interface TierInfo {
  id: PowerTierId;
  name: string;
  level: number;
  numeral: string;
  blurb: string;
}

export const TIERS: readonly TierInfo[] = [
  { id: 'hollow', name: 'The Hollow', level: 1, numeral: 'I', blurb: 'Rusted steel. Every husk is a duel.' },
  { id: 'risen', name: 'The Risen', level: 15, numeral: 'II', blurb: 'Tempered steel. Packs fall; knights endure.' },
  { id: 'ascendant', name: 'The Ascendant', level: 40, numeral: 'III', blurb: 'A walking cataclysm. Whole waves break.' },
];

export function tierInfo(id: PowerTierId | null | undefined): TierInfo {
  return TIERS.find((t) => t.id === id) ?? TIERS[0];
}
