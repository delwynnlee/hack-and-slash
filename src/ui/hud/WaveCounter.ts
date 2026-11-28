/**
 * Top-centre wave counter ("Wave 3 / 10", "4 foes remain", countdowns, victory / defeat). Text is
 * rebuilt only when one of the director fields it depends on changes.
 */
import type { DirectorState } from '../../sim/types';
import { waveView, type WaveView } from './waveText';

export class WaveCounter {
  readonly el: HTMLElement;
  private readonly label: HTMLElement;
  private readonly num: HTMLElement;
  private readonly total: HTMLElement;
  private readonly headline: HTMLElement;
  private readonly sub: HTMLElement;
  private readonly view: WaveView = { wave: 0, total: 0, label: '', headline: '', sub: '', tone: 'fight' };
  private key = '';
  private kPhase = '';
  private kWave = -1;
  private kTotal = -1;
  private kCount = -1;
  private kLeft = -1;
  /** Hidden for dungeon / courtyard worlds (M2: the room label replaces the wave counter, SPEC §7.3). */
  private dungeon = false;

  constructor(doc: Document) {
    const el = doc.createElement('div');
    el.className = 'hc-wave';
    el.innerHTML = `
<div class="hc-wave__title"><span class="hc-wave__label"></span> <b class="hc-wave__num"></b><span class="hc-wave__of"> / <span class="hc-wave__total"></span></span><span class="hc-wave__headline"></span></div>
<div class="hc-wave__rule" aria-hidden="true"></div>
<div class="hc-wave__sub"></div>`;
    this.el = el;
    this.label = el.querySelector('.hc-wave__label') as HTMLElement;
    this.num = el.querySelector('.hc-wave__num') as HTMLElement;
    this.total = el.querySelector('.hc-wave__total') as HTMLElement;
    this.headline = el.querySelector('.hc-wave__headline') as HTMLElement;
    this.sub = el.querySelector('.hc-wave__sub') as HTMLElement;
  }

  update(d: DirectorState): void {
    const dungeon = d.mode === 'dungeon';
    if (dungeon !== this.dungeon) {
      this.dungeon = dungeon;
      this.el.hidden = dungeon;
    }
    if (dungeon) return;
    const left = d.enemiesRemainingInWave > 0 ? d.enemiesRemainingInWave : d.enemiesAlive;
    const count = Math.ceil(d.countdown);
    if (d.phase === this.kPhase && d.wave === this.kWave && d.totalWaves === this.kTotal && count === this.kCount && left === this.kLeft) return;
    this.kPhase = d.phase;
    this.kWave = d.wave;
    this.kTotal = d.totalWaves;
    this.kCount = count;
    this.kLeft = left;

    const v = waveView(d, this.view);
    const key = `${v.tone}|${v.label}|${v.wave}|${v.total}|${v.headline}|${v.sub}`;
    if (key === this.key) return;
    this.key = key;
    this.el.dataset.tone = v.tone;
    this.label.textContent = v.label;
    this.num.textContent = v.headline ? '' : String(v.wave);
    this.total.textContent = String(v.total);
    this.headline.textContent = v.headline;
    this.el.classList.toggle('has-headline', v.headline !== '');
    this.sub.textContent = v.sub;
  }

  reset(): void {
    this.kPhase = '';
    this.key = '';
  }
}
