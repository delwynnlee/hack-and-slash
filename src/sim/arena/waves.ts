/**
 * Combat-laboratory wave table, exactly as docs/M1_COMBAT_SPEC.md "Waves" lists them. Entries spawn
 * in the listed order (fodder first, elites last) over ~2 s. Flavour lines are shown under the
 * "Wave N" banner.
 */
import type { PowerTierId } from '../types';

export interface WaveEntry {
  defId: string;
  count: number;
  elite?: boolean;
  /** Replaces the base name (elites keep their modifier prefix). */
  title?: string;
  /** Extra visual scale (the Watch Captain towers over his knights). */
  visScale?: number;
}

export interface WaveDef {
  /** Banner title ("Wave N" unless the wave is named). */
  title: string;
  flavour: string;
  entries: WaveEntry[];
}

export const LAB_WAVES: readonly WaveDef[] = [
  {
    title: 'Wave 1',
    flavour: 'The husks claw their way up through the ash.',
    entries: [{ defId: 'husk', count: 3 }],
  },
  {
    title: 'Wave 2',
    flavour: 'More of the hollow dead answer the bell.',
    entries: [{ defId: 'husk', count: 6 }],
  },
  {
    title: 'Wave 3',
    flavour: 'A cultist tends the pyre. Close the distance.',
    entries: [{ defId: 'husk', count: 4 }, { defId: 'ash_cultist', count: 1 }],
  },
  {
    title: 'Wave 4',
    flavour: 'A Grave Knight raises his shield. Flank him, or break it.',
    entries: [{ defId: 'husk', count: 3 }, { defId: 'grave_knight', count: 1 }],
  },
  {
    title: 'Wave 5',
    flavour: 'Gorehounds. Put a pillar between you and the charge.',
    entries: [{ defId: 'husk', count: 2 }, { defId: 'gorehound', count: 2 }],
  },
  {
    title: 'Wave 6',
    flavour: 'A Bone Caller wakes the yard. Silence it first.',
    entries: [{ defId: 'grave_knight', count: 2 }, { defId: 'ash_cultist', count: 1 }, { defId: 'bone_caller', count: 1 }],
  },
  {
    title: 'Wave 7',
    flavour: 'The swarm thickens. Something stronger walks among them.',
    entries: [{ defId: 'husk', count: 7 }, { defId: 'ash_cultist', count: 2 }, { defId: 'husk', count: 1, elite: true }],
  },
  {
    title: 'Wave 8',
    flavour: 'Hounds and fire, and a knight who will not kneel.',
    entries: [{ defId: 'gorehound', count: 2 }, { defId: 'ash_cultist', count: 2 }, { defId: 'grave_knight', count: 1, elite: true }],
  },
  {
    title: 'Wave 9',
    flavour: 'Two callers, two shields, and the endless dead.',
    entries: [{ defId: 'husk', count: 6 }, { defId: 'grave_knight', count: 2 }, { defId: 'bone_caller', count: 2 }],
  },
  {
    // Renamed in M2 W0 (SPEC §3.10, §6.12): the Ossuary boss owns "The Ashen Vigil".
    title: 'The Last Watch',
    flavour: 'Wave 10. The captain keeps his last watch. End it.',
    entries: [
      { defId: 'husk', count: 4 },
      { defId: 'gorehound', count: 2 },
      { defId: 'ash_cultist', count: 2 },
      { defId: 'bone_caller', count: 1 },
      { defId: 'grave_knight', count: 1, elite: true, title: 'Watch Captain', visScale: 1.12 },
    ],
  },
];

/**
 * Tier delivery (M1 polish 2; lab presentation of the power curve — enemy STATS are never scaled):
 * how a wave arrives at each power tier. The wave's arrivals start `firstDelay` after the banner and
 * are spread evenly over `spread` seconds (last arrival at firstDelay + spread); husks rise in
 * `riseSeconds`; plain (non-elite) husk entries are multiplied by `huskMult`.
 *  - Hollow: careful fights — the authored trickle (last arrival 2.3 s, 0.9 s rise).
 *  - Risen: the whole wave is in within 1.2 s.
 *  - Ascendant: one surge within 0.6 s from the 2 arrival points nearest the player, husks rise in
 *    0.45 s and come in double numbers — "annihilate whole waves".
 */
export interface TierDelivery {
  firstDelay: number;
  spread: number;
  riseSeconds: number;
  huskMult: number;
  /** 0: arrivals rotate through every gate / rise point; k > 0: only the k points nearest the player (≥ 5 u). */
  nearest: number;
}

export const TIER_DELIVERY: Readonly<Record<PowerTierId, TierDelivery>> = {
  hollow: { firstDelay: 0.3, spread: 2.0, riseSeconds: 0.9, huskMult: 1, nearest: 0 },
  risen: { firstDelay: 0.3, spread: 0.9, riseSeconds: 0.9, huskMult: 1, nearest: 0 },
  ascendant: { firstDelay: 0.2, spread: 0.4, riseSeconds: 0.45, huskMult: 2, nearest: 2 },
};

/** Count of an entry at a tier (plain husks × huskMult). */
export function entryCount(entry: WaveEntry, delivery: TierDelivery = TIER_DELIVERY.hollow): number {
  return entry.defId === 'husk' && !entry.elite ? entry.count * delivery.huskMult : entry.count;
}

/** Total enemies a wave spawns at a tier (summons not included; Hollow by default). */
export function waveSize(wave: WaveDef, delivery: TierDelivery = TIER_DELIVERY.hollow): number {
  let n = 0;
  for (const e of wave.entries) n += entryCount(e, delivery);
  return n;
}
