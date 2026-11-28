/**
 * Combat-intensity heuristic (pure) for `AudioEngine.setCombatIntensity`: maps the director state to
 * 0..1 so the ritual drum swells with the fight. Provided for the app shell; any other 0..1 source
 * works too.
 *
 *  - fighting: 0.45 base + 0.07 per living enemy (a full wave of 8+ reaches 1.0);
 *  - intro / intermission: a low simmer (0.15) so the drum breathes between waves;
 *  - victory / defeat: silence (0).
 *
 * Dungeon worlds (M2, `director.mode === 'dungeon'`) keep the phase vocabulary: 'fighting' = an encounter
 * is active, 'intermission' = exploring (the same simmer). Stream F owns the M2 dungeon branch (SPEC §11.3).
 */
import type { DirectorState } from '../../sim/types';

export function combatIntensity(d: Pick<DirectorState, 'phase' | 'enemiesAlive'>): number {
  switch (d.phase) {
    case 'fighting': return Math.min(1, 0.45 + 0.07 * Math.max(0, d.enemiesAlive));
    case 'intro':
    case 'intermission': return 0.15;
    case 'victory':
    case 'defeat': return 0;
  }
}
