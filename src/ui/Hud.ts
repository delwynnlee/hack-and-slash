/**
 * The in-run HUD (DOM overlay inside #hud, pointer-events: none throughout).
 *
 * Layout, all at screen edges inside the safe areas and clear of the bottom thumb zones:
 *   top-left    level seal, tier, life bar (trail + barrier), Rage bar, player statuses, FPS
 *   top-centre  wave counter, then the announcement banner beneath it
 *   top-right   target frame, DPS meter (training dummy)
 *   full screen low-life vignette and hurt flash
 * The touch layer's pause button sits in the top corner on the button side, so that corner keeps a
 * 60 pt clearance (mirrored for left-handed layouts).
 *
 * Per frame: `update(world, dt)` reads the world and writes the DOM only where values changed;
 * `handleFx(events)` receives the frame's drained FxEvents (announcements, hits on the player and
 * the dummy). Neither allocates in steady state.
 */
import type { FxConsumer, Settings } from '../app/contracts';
import type { FxEvent, WorldLike } from '../sim/types';
import { Banner } from './hud/Banner';
import { DpsMeter, FpsCounter } from './hud/Readouts';
import { ClassSlot } from './hud/slots';
import { statusSpriteMarkup } from './hud/statusIcons';
import { TargetFrame } from './hud/TargetFrame';
import { Vignette } from './hud/Vignette';
import { VitalsPanel } from './hud/VitalsPanel';
import { WaveCounter } from './hud/WaveCounter';
import './hud/hud.css';

/** Player hits at or above this share of max life trigger the hurt flash at full strength. */
const HEAVY_HIT_FRAC = 0.2;

export class Hud implements FxConsumer {
  readonly el: HTMLElement;
  private readonly vitals: VitalsPanel;
  private readonly wave: WaveCounter;
  private readonly banner: Banner;
  private readonly target: TargetFrame;
  private readonly dps: DpsMeter;
  private readonly fps: FpsCounter;
  private readonly vignette: Vignette;
  private readonly hasPlayer: ClassSlot;
  private world: WorldLike | null = null;
  private clock = 0;
  private visible = true;
  private playerId = -1;

  constructor(root: HTMLElement, settings: Settings) {
    const doc = root.ownerDocument;
    const el = doc.createElement('div');
    el.className = 'hc-hud';
    el.innerHTML = statusSpriteMarkup();
    this.el = el;

    this.vignette = new Vignette(doc);
    this.vitals = new VitalsPanel(doc);
    this.wave = new WaveCounter(doc);
    this.banner = new Banner(doc);
    this.target = new TargetFrame(doc);
    this.dps = new DpsMeter(doc);
    this.fps = new FpsCounter(doc);
    el.append(this.vignette.el, this.vitals.el, this.wave.el, this.banner.el, this.target.el, this.dps.el, this.fps.el);
    this.hasPlayer = new ClassSlot(el, 'has-player');
    root.appendChild(el);
    this.setSettings(settings);
  }

  /** Read the world and refresh the HUD. Call once per rendered frame with the frame's real dt. */
  update(world: WorldLike, dt: number): void {
    this.world = world;
    const step = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0;
    this.clock += step;
    this.banner.update(step);
    this.fps.update(step);
    if (!this.visible) return;

    const player = world.player();
    this.hasPlayer.set(!!player);
    if (player) {
      if (player.id !== this.playerId) {
        this.playerId = player.id;
        this.vitals.reset();
      }
      this.vitals.update(player, step);
      this.vignette.update(this.vitals.lifeFrac, this.vitals.alive);
      this.target.update(player.player ? world.get(player.player.targetId) : undefined, step);
    } else {
      this.vignette.update(1, true);
      this.target.update(undefined, step);
    }
    this.wave.update(world.director);
    this.dps.update(world.director.dummyDps, this.clock, step);
  }

  handleFx(events: readonly FxEvent[]): void {
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (ev.type === 'announce') {
        this.banner.push(ev);
      } else if (ev.type === 'hit') {
        const w = this.world;
        if (!w || ev.amount <= 0) continue;
        if (ev.targetId === w.playerId) {
          const max = w.player()?.health?.max ?? 0;
          if (max > 0) this.vignette.flash(ev.amount / (max * HEAVY_HIT_FRAC), this.clock);
        } else {
          const t = w.get(ev.targetId);
          if (t && t.kind === 'dummy') this.dps.noteHit(this.clock);
        }
      }
    }
  }

  /** Latest measured frame rate (shown when settings.showFps). Cheap to call every frame. */
  setFps(fps: number): void {
    this.fps.setFps(fps);
  }

  setSettings(s: Settings): void {
    this.fps.setEnabled(s.showFps);
    this.vignette.setReducedFlashes(s.reducedFlashes);
    this.el.classList.toggle('hc-hud--lh', s.leftHanded);
    this.el.classList.toggle('hc-hud--calm', s.reducedFlashes);
  }

  /** Hidden HUDs skip all reads and writes (title, results). */
  setVisible(visible: boolean): void {
    if (visible === this.visible) return;
    this.visible = visible;
    this.el.classList.toggle('is-hidden', !visible);
  }

  get isVisible(): boolean { return this.visible; }

  /** Clear transient state between runs (trails, banners, target, DPS). */
  reset(): void {
    this.banner.clear();
    this.target.reset();
    this.dps.reset();
    this.vignette.reset();
    this.vitals.reset();
    this.wave.reset();
    this.playerId = -1;
  }

  destroy(): void {
    this.el.remove();
    this.world = null;
  }
}
