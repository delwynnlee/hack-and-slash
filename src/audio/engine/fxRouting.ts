/**
 * FxEvent → sound mapping (pure).
 *
 *  - 'sfx': play the requested sound at its position, volume and pitch.
 *  - 'hit': subtle extra layering on top of the material sound the combat module already emits —
 *    a sub thump for heavy hits that were not blocked, a bright transient for crits.
 *  - 'riposte' phase 'ready' (a perfect dodge armed a Riposte): the bright metallic ring cue.
 *  - 'death', 'announce' and everything else: nothing (combat and the director emit 'sfx' events
 *    for deaths and wave cues).
 *
 * M2 loot (SPEC §7.7, §11.3; `routeLootFx`): the loot runtime emits FX, not 'sfx', so this layer names the sounds —
 * a drop plays its rarity's sound (veiled items: the Legendary / Mythic bell); a walk-over or tap pickup plays
 * `loot_pickup`; each item of a gather cascade plays `loot_gather` one semitone higher than the previous one
 * (the cascade resets after GATHER_RESET_SEC of silence); a reveal plays `loot_reveal`; a refused pickup plays
 * `ui_bag_full` at most once per BAG_FULL_SEC; a currency pickup plays `currency_pickup`. Urn, chest and level-up
 * sounds are 'sfx' events of the sim already.
 */
import type { Vec2 } from '../../core/math';
import type { FxEvent, Rarity } from '../../sim/types';
import type { BankId } from '../synth/types';

export interface FxSink {
  play(id: BankId, pos: Vec2 | undefined, volume: number, pitch: number): void;
}

/** Relative level of the heavy-hit sub layer (louder when the blow kills). */
export const HEAVY_LAYER_VOLUME = 0.7;
export const HEAVY_KILL_LAYER_VOLUME = 0.9;
export const CRIT_LAYER_VOLUME = 0.6;
export const RIPOSTE_CUE_VOLUME = 1;

const clampVolume = (v: number | undefined): number => (v === undefined || !(v >= 0) ? 1 : v > 2 ? 2 : v);
const clampPitch = (p: number | undefined): number => (p === undefined || !(p > 0) ? 1 : p < 0.25 ? 0.25 : p > 4 ? 4 : p);

export function routeFx(events: readonly FxEvent[], sink: FxSink): void {
  for (let i = 0; i < events.length; i++) {
    const e = events[i];
    if (e.type === 'sfx') {
      sink.play(e.id, e.pos, clampVolume(e.volume), clampPitch(e.pitch));
    } else if (e.type === 'hit') {
      if (e.heavy && !e.blocked) sink.play('layer_heavy', e.pos, e.killed ? HEAVY_KILL_LAYER_VOLUME : HEAVY_LAYER_VOLUME, 1);
      if (e.crit) sink.play('layer_crit', e.pos, CRIT_LAYER_VOLUME, 1);
    } else if (e.type === 'riposte' && e.phase === 'ready') {
      sink.play('cue_riposte', e.pos, RIPOSTE_CUE_VOLUME, 1);
    }
  }
}

/** Gather cascade: one semitone per item, capped, reset after this much silence (s). */
export const GATHER_STEP_SEMITONES = 1;
export const GATHER_MAX_STEPS = 12;
export const GATHER_RESET_SEC = 0.6;
/** "Bag full" plays at most once per this many seconds (the toast is throttled to 5 s as well, SPEC §4.10). */
export const BAG_FULL_SEC = 5;

/** State of the loot routing across frames (the cascade pitch, the bag-full throttle). */
export interface LootRouteState { gatherSteps: number; lastGatherAt: number; lastBagFullAt: number }

export function createLootRouteState(): LootRouteState {
  return { gatherSteps: 0, lastGatherAt: Number.NEGATIVE_INFINITY, lastBagFullAt: Number.NEGATIVE_INFINITY };
}

/** The drop sound of a rarity (veiled = Legendary-class: the bell even before the reveal). */
export function dropSound(rarity: Rarity, veiled: boolean): BankId {
  if (rarity === 'mythic') return 'loot_drop_mythic';
  if (rarity === 'legendary' || rarity === 'set' || veiled) return 'loot_drop_legendary';
  if (rarity === 'rare') return 'loot_drop_rare';
  if (rarity === 'magic') return 'loot_drop_magic';
  return 'loot_drop_common';
}

/** M2 loot FX → sounds (see the module doc). `nowSec` is any monotonic clock in seconds. */
export function routeLootFx(events: readonly FxEvent[], sink: FxSink, state: LootRouteState, nowSec: number): void {
  for (let i = 0; i < events.length; i++) {
    const e = events[i];
    if (e.type === 'loot') {
      switch (e.phase) {
        case 'drop':
          sink.play(dropSound(e.rarity, e.veiled), e.pos, 1, 1);
          break;
        case 'gather': {
          if (nowSec - state.lastGatherAt > GATHER_RESET_SEC) state.gatherSteps = 0;
          state.lastGatherAt = nowSec;
          const step = Math.min(GATHER_MAX_STEPS, state.gatherSteps++);
          sink.play('loot_gather', undefined, 1, Math.pow(2, (step * GATHER_STEP_SEMITONES) / 12));
          break;
        }
        case 'pickup':
          // Gathered items already played their cascade note.
          if (e.method !== 'gather') sink.play('loot_pickup', undefined, 1, 1);
          break;
        case 'reveal':
          sink.play('loot_reveal', undefined, 1, 1);
          break;
        case 'bagFull':
          if (nowSec - state.lastBagFullAt >= BAG_FULL_SEC) {
            state.lastBagFullAt = nowSec;
            sink.play('ui_bag_full', undefined, 1, 1);
          }
          break;
        default:
          break;
      }
    } else if (e.type === 'currency' && e.phase === 'pickup') {
      sink.play('currency_pickup', undefined, 1, 1);
    }
  }
}
