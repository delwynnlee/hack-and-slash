/**
 * The complete sound catalogue: every `SfxId` of the simulation contract plus the internal hit layers
 * and FX-keyed cues (LayerId).
 * The explicit `Record<BankId, SoundDef>` type makes a missing sound a compile error.
 *
 * `BAKE_ORDER` lists sounds from most to least urgent after unlock: UI first (the unlocking tap itself
 * may click), then the sounds of the first seconds of combat, then the rest, with the M2 sounds last.
 */
import type { BankId, SoundDef } from './types';
import { ABILITY_SOUNDS } from './recipes/abilities';
import { CUE_SOUNDS } from './recipes/cues';
import { DEATH_SOUNDS } from './recipes/deaths';
import { ENEMY_SOUNDS } from './recipes/enemies';
import { IMPACT_SOUNDS } from './recipes/impacts';
import { MELEE_SOUNDS } from './recipes/melee';
import { RIPOSTE_SOUNDS } from './recipes/riposte';
import { M2_STUB_SOUNDS } from './recipes/m2stubs';

export const SOUNDS: Readonly<Record<BankId, SoundDef>> = {
  ...MELEE_SOUNDS,
  ...IMPACT_SOUNDS,
  ...ABILITY_SOUNDS,
  ...ENEMY_SOUNDS,
  ...DEATH_SOUNDS,
  ...CUE_SOUNDS,
  ...RIPOSTE_SOUNDS,
  // M2 ids LAST (W0 stubs, SPEC §11.3): BANK_IDS keeps every M1 id in its M1 position, so BAKE_ORDER bakes
  // URGENT, then the M1 rest unchanged, then the M2 sounds.
  ...M2_STUB_SOUNDS,
};

export const BANK_IDS = Object.keys(SOUNDS) as BankId[];

const URGENT: readonly BankId[] = [
  'ui_click', 'ui_back', 'ui_open',
  'swing_light', 'swing_heavy', 'hit_flesh', 'wave_start', 'enemy_windup', 'death_husk', 'dodge', 'player_hurt',
  'layer_heavy', 'layer_crit', 'crit', 'slam', 'enemy_attack', 'cue_riposte',
];

export const BAKE_ORDER: readonly BankId[] = [...URGENT, ...BANK_IDS.filter((id) => !URGENT.includes(id))];

export function isBankId(id: string): id is BankId {
  return Object.prototype.hasOwnProperty.call(SOUNDS, id);
}
