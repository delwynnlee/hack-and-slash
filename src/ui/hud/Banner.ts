/**
 * Announcement banner (top-centre, under the wave counter): wave starts, elites, victory / defeat; M2 room / floor /
 * level / secret banners; Inc 3 the boss banners (style 'boss') and the reveal banner (style 'loot', `tone` = rarity,
 * `small` during an encounter).
 * Brief and high on the screen so it never covers the centre of combat. Timing lives in
 * AnnounceQueue; the element only switches classes, and CSS transitions do the motion.
 * A countdown subtitle ("Wave 2 in 4 seconds") ticks from the director's live countdown and drops
 * the number once the count is over, so it never contradicts the wave counter (bannerText.ts).
 */
import { AnnounceQueue, type Announcement } from './announceQueue';
import { countdownStem, liveKey, liveSub, type CountdownSource } from './bannerText';

export class Banner {
  readonly el: HTMLElement;
  private readonly textEl: HTMLElement;
  private readonly sub: HTMLElement;
  private readonly queue = new AnnounceQueue();
  /** Raw subtitle of the visible banner when it is a countdown template, else null. */
  private liveTemplate: string | null = null;
  /** liveKey of the subtitle on screen (the countdown text is rebuilt only when the second changes). */
  private liveKeyShown = NaN;
  private shownSub = '';
  private onFlag = false;
  private duckedFlag = false;
  private smallFlag = false;
  /** Incremented each time a banner is shown (callers cache its rectangle per banner). */
  shown = 0;

  constructor(doc: Document) {
    const el = doc.createElement('div');
    el.className = 'hc-banner';
    el.setAttribute('role', 'status');
    el.setAttribute('aria-live', 'polite');
    el.innerHTML = `<div class="hc-banner__text"></div><div class="hc-banner__rule" aria-hidden="true"><span></span></div><div class="hc-banner__sub"></div>`;
    this.el = el;
    this.textEl = el.querySelector('.hc-banner__text') as HTMLElement;
    this.sub = el.querySelector('.hc-banner__sub') as HTMLElement;
  }

  push(a: Announcement): void {
    this.queue.push(a);
  }

  /** @param director live countdown source (optional; without it countdown numbers are dropped) */
  update(dt: number, director?: CountdownSource | null): void {
    const change = this.queue.update(dt);
    if (!change) {
      if (this.liveTemplate !== null) {
        const key = liveKey(director);
        if (key !== this.liveKeyShown) {
          this.liveKeyShown = key;
          this.writeSub(liveSub(this.liveTemplate, director));
        }
      }
      return;
    }
    if (change.kind === 'hide') {
      this.onFlag = false;
      this.el.classList.remove('is-on');
      return;
    }
    const a = change.item;
    this.textEl.textContent = a.text;
    this.liveTemplate = countdownStem(a.sub) !== null ? (a.sub as string) : null;
    this.liveKeyShown = liveKey(director);
    this.writeSub(this.liveTemplate !== null ? liveSub(this.liveTemplate, director) : a.sub ?? '');
    // The previous banner finished leaving (AnnounceQueue waits LEAVE_SEC), so the element's computed
    // style is already the hidden state and adding is-on runs the enter transition without a reflow.
    this.el.className = `hc-banner hc-banner--${a.style}${a.sub ? '' : ' no-sub'}${a.small ? ' is-small' : ''} is-on${this.duckedFlag ? ' is-ducked' : ''}`;
    // Inc 3: the reveal banner's rarity (colour and accent; hud.css `.hc-banner[data-r]`).
    if (a.tone) this.el.dataset.r = a.tone;
    else delete this.el.dataset.r;
    this.smallFlag = !!a.small;
    this.onFlag = true;
    this.shown++;
  }

  /** True while a banner is shown (entering or holding). */
  get on(): boolean { return this.onFlag; }

  /** Inc 3: the banner on screen is the small in-encounter variant (the reveal banner during an encounter). */
  get small(): boolean { return this.onFlag && this.smallFlag; }

  /** The banner on screen as "text | sub" (tests, preview), '' when none. */
  get text(): string { return this.onFlag ? `${this.textEl.textContent ?? ''} | ${this.shownSub}` : ''; }

  /**
   * Fade the banner back while the Revenant stands under it (the camera may frame the feet as high as
   * 0.30 H near the north walls, which puts the head inside the banner band).
   */
  setDucked(ducked: boolean): void {
    if (ducked === this.duckedFlag) return;
    this.duckedFlag = ducked;
    this.el.classList.toggle('is-ducked', ducked);
  }

  private writeSub(text: string): void {
    if (text === this.shownSub) return;
    this.shownSub = text;
    this.sub.textContent = text;
  }

  clear(): void {
    this.liveTemplate = null;
    this.queue.clear();
    this.onFlag = false;
    this.setDucked(false);
    this.el.classList.remove('is-on');
  }
}
