/**
 * FxEvent → sound mapping (pure).
 *
 *  - 'sfx': play the requested sound at its position, volume and pitch.
 *  - 'hit': subtle extra layering on top of the material sound the combat module already emits —
 *    a sub thump for heavy hits that were not blocked, a bright transient for crits.
 *  - 'riposte' phase 'ready' (a perfect dodge armed a Riposte): the bright metallic ring cue.
 *  - 'death', 'announce' and everything else: nothing (combat and the director emit 'sfx' events
 *    for deaths and wave cues).
 */
import type { Vec2 } from '../../core/math';
import type { FxEvent } from '../../sim/types';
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
