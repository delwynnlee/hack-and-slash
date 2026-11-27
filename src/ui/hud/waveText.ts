/**
 * Wording of the top-centre wave counter for each director phase (pure; tests/ui-hud.test.ts).
 *
 * Assumption about DirectorState: `wave` is the wave being fought (0 before the first one) and only
 * advances when a wave starts, so during the intro and intermissions the upcoming wave is wave + 1.
 */
import type { DirectorState } from '../../sim/types';
import { plural } from '../format';

export interface WaveView {
  /** Wave number shown (0 = none). */
  wave: number;
  total: number;
  /** Lead word(s) before the number, e.g. "Wave" / "Final wave"; empty when `headline` is used. */
  label: string;
  /** Replaces "label n / total" when set (a defeat before the first wave). */
  headline: string;
  sub: string;
  tone: 'fight' | 'countdown' | 'victory' | 'defeat';
}

type DirectorFields = Pick<DirectorState, 'phase' | 'wave' | 'totalWaves' | 'countdown' | 'enemiesAlive' | 'enemiesRemainingInWave'>;

export function waveView(d: DirectorFields, out?: WaveView): WaveView {
  const v: WaveView = out ?? { wave: 0, total: 0, label: '', headline: '', sub: '', tone: 'fight' };
  const total = Math.max(1, d.totalWaves);
  v.total = total;
  v.headline = '';
  switch (d.phase) {
    case 'intro':
    case 'intermission': {
      const next = Math.min(total, Math.max(1, d.wave + 1));
      v.wave = next;
      v.label = next === total ? 'Final wave' : 'Wave';
      const secs = Math.max(0, Math.ceil(d.countdown));
      v.sub = secs > 0 ? `Begins in ${secs}` : 'Begins';
      v.tone = 'countdown';
      break;
    }
    case 'fighting': {
      const wave = Math.min(total, Math.max(1, d.wave));
      v.wave = wave;
      v.label = wave === total ? 'Final wave' : 'Wave';
      const left = Math.max(0, d.enemiesRemainingInWave > 0 ? d.enemiesRemainingInWave : d.enemiesAlive);
      v.sub = left > 0 ? `${plural(left, 'foe')} remain${left === 1 ? 's' : ''}` : 'The last falls';
      v.tone = 'fight';
      break;
    }
    // The centre banner announces victory / defeat in words, so the counter keeps the count instead
    // of repeating the banner ("Wave 10 / 10 · All waves cleared").
    case 'victory':
      v.wave = total;
      v.label = 'Wave';
      v.sub = 'All waves cleared';
      v.tone = 'victory';
      break;
    case 'defeat':
      v.wave = Math.max(0, d.wave);
      v.label = d.wave > 0 ? 'Wave' : '';
      v.headline = d.wave > 0 ? '' : 'Fallen';
      v.sub = d.wave > 0 ? 'Fallen' : 'Before the first wave';
      v.tone = 'defeat';
      break;
  }
  return v;
}
