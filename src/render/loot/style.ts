/**
 * Ground-loot look per rarity (pure data; SPEC §7.6, ART_DIRECTION §4.3). Owner: stream D.
 *
 * Every rarity has a colour AND a frame shape, so rarity never depends on colour alone. The ground treatment
 * escalates: Common = an icon pip, Magic = a 0.5 u blue ground-ring pulse, Rare = a 1.8 u gold beam with a
 * double-notch cap and a light of radius 1.6, Legendary (veiled) = a 3.6 u ember beam with a flame crest
 * pulsing every 1.2 s (light 2.6), Mythic (veiled) = a 4.0 u pale-void beam with a crimson rim and a
 * broken-halo cap (light 3.2). 'set' is reserved in M2 (never rolled) and borrows Rare's beam.
 */
import { LAND_SEC } from '../../content/loot/rules';
import type { Rarity } from '../../sim/types';

export type FrameShape = 'plain' | 'notch1' | 'notch2' | 'flame' | 'chain' | 'halo';

export interface RarityStyle {
  /** Display colour (0xRRGGBB), ART_DIRECTION §4.3. */
  color: number;
  /** Second colour (Mythic's crimson rim), or null. */
  rim: number | null;
  shape: FrameShape;
  /** Ground treatment. */
  ground: 'pip' | 'ring' | 'beam';
  /** Beam height in world units (0 = none). */
  beamU: number;
  /** Ground-ring radius in world units (Magic), else 0. */
  ringU: number;
  /** Loot light radius in world units (0 = none). */
  lightU: number;
  /** Pulse period in seconds (0 = steady). `reducedFlashes` disables pulses. */
  pulseSec: number;
  /** Label priority (higher first). */
  rank: number;
}

export const RARITY_STYLE: Readonly<Record<Rarity, RarityStyle>> = {
  common: { color: 0xc8c2b4, rim: null, shape: 'plain', ground: 'pip', beamU: 0, ringU: 0, lightU: 0, pulseSec: 0, rank: 0 },
  magic: { color: 0x6f8fd8, rim: null, shape: 'notch1', ground: 'ring', beamU: 0, ringU: 0.5, lightU: 0, pulseSec: 1.6, rank: 1 },
  rare: { color: 0xe3c35a, rim: null, shape: 'notch2', ground: 'beam', beamU: 1.8, ringU: 0, lightU: 1.6, pulseSec: 0, rank: 2 },
  set: { color: 0x4fae6a, rim: null, shape: 'chain', ground: 'beam', beamU: 1.8, ringU: 0, lightU: 1.6, pulseSec: 0, rank: 3 },
  legendary: { color: 0xe07a2a, rim: null, shape: 'flame', ground: 'beam', beamU: 3.6, ringU: 0, lightU: 2.6, pulseSec: 1.2, rank: 4 },
  mythic: { color: 0xe8e0ff, rim: 0xc2304a, shape: 'halo', ground: 'beam', beamU: 4.0, ringU: 0, lightU: 3.2, pulseSec: 1.2, rank: 5 },
};

/** Rarities that show a (compact) label during a sealed encounter (SPEC §7.6: Rare+). */
export function isRarePlus(r: Rarity): boolean { return RARITY_STYLE[r].rank >= RARITY_STYLE.rare.rank; }

/** At most this many loot lights at once (inside the light buffer's MAX_LIGHTS 160, SPEC §7.6). */
export const MAX_LOOT_LIGHTS = 8;
/** Landing flight time (s) of a drop: the loot runtime sets GroundItem.landAt = spawn time + LAND_SEC (SPEC §4.2 step 4). */
export const LANDING_SEC = LAND_SEC;
/** Gather flight to the bag control (SPEC §4.10, §7.7). */
export const GATHER_FLIGHT_SEC = 0.6;

/** Atlas key of a rarity's 10 pt frame-shape sprite (painted in final colours, art/loot.ts). */
export function shapeKey(shape: FrameShape): string { return `fx.loot.shape.${shape}`; }

/** Hex colour as CSS (#rrggbb). */
export function cssHex(c: number): string { return `#${c.toString(16).padStart(6, '0')}`; }
