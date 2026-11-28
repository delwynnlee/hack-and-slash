/**
 * Combat-intensity heuristic (pure) for `AudioEngine.setCombatIntensity`: maps the director state to
 * 0..1 so the ritual drum swells with the fight. Provided for the app shell; any other 0..1 source
 * works too.
 *
 *  - fighting: 0.45 base + 0.07 per living enemy (a full wave of 8+ reaches 1.0);
 *  - intro / intermission: a low simmer (0.15) so the drum breathes between waves;
 *  - victory / defeat: silence (0).
 *
 * Dungeon worlds (M2, `director.mode === 'dungeon'`, SPEC §11.3; stream F) keep the phase vocabulary with their
 * own levels: an active encounter ('fighting', or a sealed room) starts a little hotter (DUNGEON_FIGHT_BASE: the
 * drum is the "the dead rise" cue) with the same per-foe rise; exploring ('intermission') is quieter than the
 * lab's wave break (DUNGEON_EXPLORE: the courtyard and the Ossuary breathe between fights); a run's end is
 * silence. The lab (mode 'lab' or absent) is exactly M1.
 */
import type { DirectorState } from '../../sim/types';

/** M2 dungeon levels (SPEC §11.3). */
export const DUNGEON_FIGHT_BASE = 0.5;
export const DUNGEON_EXPLORE = 0.08;

export function combatIntensity(
  d: Pick<DirectorState, 'phase' | 'enemiesAlive'> & { mode?: DirectorState['mode']; dungeon?: DirectorState['dungeon'] },
): number {
  if (d.mode === 'dungeon') {
    if (d.phase === 'victory' || d.phase === 'defeat') return 0;
    if (d.phase === 'fighting' || d.dungeon?.sealed) return Math.min(1, DUNGEON_FIGHT_BASE + 0.07 * Math.max(0, d.enemiesAlive));
    return DUNGEON_EXPLORE;
  }
  switch (d.phase) {
    case 'fighting': return Math.min(1, 0.45 + 0.07 * Math.max(0, d.enemiesAlive));
    case 'intro':
    case 'intermission': return 0.15;
    case 'victory':
    case 'defeat': return 0;
  }
}
