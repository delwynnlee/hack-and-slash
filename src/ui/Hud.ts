/**
 * The in-run HUD (DOM overlay inside #hud, pointer-events: none throughout).
 *
 * Layout, all at screen edges inside the safe areas and clear of the bottom thumb zones:
 *   top-left    level seal, tier, life bar (trail + barrier), Rage bar, player statuses, FPS
 *   top-centre  wave counter, then the announcement banner beneath it
 *   top-right   target frame, DPS meter (training dummy)
 *   full screen low-life vignette and hurt flash
 *   screen edge arrows toward off-screen enemies when ≤ 3 remain in the wave (needs setCamera),
 *               clear of the thumb controls and the top band (offscreen.ts, EdgeArrows)
 * The touch layer's pause button sits in the top corner on the button side, so that corner keeps a
 * 60 pt clearance (mirrored for left-handed layouts).
 *
 * Per frame: `update(world, dt)` reads the world and writes the DOM only where values changed;
 * `handleFx(events)` receives the frame's drained FxEvents (announcements, hits on the player and
 * the dummy). Neither allocates in steady state.
 *
 * M2 (SPEC §7.3), dungeon worlds only (`director.mode === 'dungeon'`; the lab is unchanged):
 *   top-centre  the room label ("Ashen Courtyard · 3/6", seal + "5 remain") replaces the wave counter;
 *               pickup toasts beneath it (≤ 3, 2.5 s, pointer-events none; FxEvents 'loot' / 'currency')
 *   top-left    a 3 pt XP bar under the bars; the level seal pulses on FxEvent 'level'
 *   top-right   with the bag control shown (`setBagShown`), the target frame and the arrows clear it too
 *   edge arrows after a clear also Rare+ ground loot of the room, in rarity colour
 *   "Not saved" seal under the room label while saves fail (`setSaveHealth`, SPEC §7.13)
 *
 * Inc 3 (SPEC §6.12 "Boss bar", §7.7; R14), dungeon worlds only:
 *   top-centre  while `director.dungeon.boss` is set the BossBar replaces the room label (`.hc-hud--boss`: the vitals'
 *               bars shrink, the target frame drops under the pause / bag row and hides while it would show the boss;
 *               geometry in hud/bossView.ts, checked by tests/ui-boss-bar.test.ts)
 *   banner      the reveal banner "<name>" / "Legendary · <base>" REVEAL_BANNER_DELAY_SEC after FxEvent 'loot' 'reveal'
 *               (the item looked up by uid through `setItemLookup`); during an encounter the small variant, faded out
 *               wherever it would cover 3 u around the hero
 */
import type { CameraView, FxConsumer, Settings } from '../app/contracts';
import { computeLayout, type ControlLayout } from '../input/math/layout';
import type { SaveHealth } from '../meta/types';
import { lootView } from '../sim/loot/runtime';
import type { ItemInstance } from '../sim/items/types';
import type { FxEvent, Rarity, WorldLike } from '../sim/types';
import { Banner } from './hud/Banner';
import { bannerCoversArea, bannerCoversBody, type BannerRect } from './hud/bannerDuck';
import { BossBar } from './hud/BossBar';
import { EdgeArrows } from './hud/EdgeArrows';
import { arrowsWanted, edgeFrame, isOffscreen, OFFSCREEN_MAX_REMAINING, placeArrows, type EdgeArrow, type EdgeFrame } from './hud/offscreen';
import { LootToasts } from './hud/LootToasts';
import { DpsMeter, FpsCounter } from './hud/Readouts';
import { REVEAL_BANNER_DELAY_SEC, REVEAL_CLEAR_UNITS, revealAnnouncement } from './hud/reveal';
import { RoomLabel } from './hud/RoomLabel';
import { ClassSlot } from './hud/slots';
import { statusSpriteMarkup } from './hud/statusIcons';
import { TargetFrame } from './hud/TargetFrame';
import { shownTarget } from './hud/targetRule';
import { Vignette } from './hud/Vignette';
import { VitalsPanel } from './hud/VitalsPanel';
import { WaveCounter } from './hud/WaveCounter';
import './hud/hud.css';

/** Player hits at or above this share of max life trigger the hurt flash at full strength. */
const HEAVY_HIT_FRAC = 0.2;
/**
 * Longest frame step the HUD advances by. Banner timing, the DPS clock and bar trails run on real
 * time even at low frame rates (a 4 fps frame must advance banners by 0.25 s, not 0.1 s); only
 * pauses longer than this (backgrounded tab) are clipped.
 */
export const HUD_MAX_STEP = 0.5;

const byDistance = (a: { d: number }, b: { d: number }): number => a.d - b.d;

/** Toast words of a picked-up item, looked up in the profile by uid (UiManager wires it). */
export type ToastLookup = (uid: string) => { name: string; mark: '' | '▲' | '▲▼' } | null;

/** Inc 3: the revealed item by uid (the reveal banner's name and base; UiManager wires it to the ProfileView). */
export type ItemLookup = (uid: string) => ItemInstance | null;

const LOOT_ARROW_RANK: Readonly<Record<Rarity, number>> = { common: 0, magic: 1, rare: 2, set: 2, legendary: 3, mythic: 4 };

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
  /** M2: dungeon worlds (room label instead of the wave counter; narrower vitals bars). */
  private readonly dungeonMode: ClassSlot;
  /** Inc 2: an Ossuary room (the wider room label "Ossuary · II · Floor 2 · 7/13" has its own budget, hud.css). */
  private readonly ossuaryMode: ClassSlot;
  private readonly edge: EdgeArrows;
  private readonly room: RoomLabel;
  private readonly toasts: LootToasts;
  private toastLookup: ToastLookup | null = null;
  /** Inc 3: the boss bar (replaces the room label while `dungeon.boss` is set) and its HUD mode class. */
  private readonly boss: BossBar;
  private readonly bossMode: ClassSlot;
  private itemLookup: ItemLookup | null = null;
  /** Reveal banners waiting for the ceremony's bloom (REVEAL_BANNER_DELAY_SEC). Rare: a plain array. */
  private readonly reveals: { uid: string; rarity: Rarity; left: number; small: boolean }[] = [];
  /** Off-screen Rare+ ground loot arrows: id (−gid) → rarity, rebuilt per frame (pooled map). */
  private readonly lootRarity = new Map<number, Rarity>();
  private readonly safeProbe: HTMLElement;
  private camera: Pick<CameraView, 'worldToScreen' | 'project'> | null = null;
  private frame: EdgeFrame | null = null;
  /** Same frame with the track below the banner band (used while a banner shows). */
  private frameBanner: EdgeFrame | null = null;
  private frameDirty = true;
  /** The touch layer's own layout (Game forwards InputManager.onLayout); null = compute one here. */
  private controlLayout: ControlLayout | null = null;
  /** M2 W0 (SPEC §2.4, §7.3): the bag control is on screen (see setBagShown). */
  private bagShown = false;
  private controlScale = 1;
  private leftHanded = false;
  private readonly arrows: EdgeArrow[] = [];
  /** Rectangle of the banner being shown (read once per banner) and which banner it belongs to. */
  private readonly bannerRect: BannerRect = { left: 0, top: 0, right: 0, bottom: 0 };
  private bannerRectOf = -1;
  /** Off-screen targets this frame (pooled records; `offCount` of them are live, sorted nearest first). */
  private readonly offTargets: { id: number; x: number; y: number; d: number }[] = [];
  private readonly offPool: { id: number; x: number; y: number; d: number }[] = [];
  private readonly scratchA = { x: 0, y: 0 };
  private readonly scratchB = { x: 0, y: 0 };
  private readonly scratchC = { x: 0, y: 0 };
  private edgeWorld: WorldLike | null = null;
  private readonly isElite = (id: number): boolean => (id < 0 ? false : !!this.edgeWorld?.get(id)?.vis.elite);
  private readonly rarityOf = (id: number): Rarity | null => (id < 0 ? this.lootRarity.get(id) ?? null : null);
  private readonly onResize = (): void => { this.frameDirty = true; };
  private world: WorldLike | null = null;
  private clock = 0;
  private visible = true;
  private fpsWanted = false;
  private fpsSuppressed = false;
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
    this.edge = new EdgeArrows(doc);
    this.room = new RoomLabel(doc);
    this.toasts = new LootToasts(doc);
    this.boss = new BossBar(doc);
    this.safeProbe = doc.createElement('div');
    this.safeProbe.className = 'hc-hud__safe';
    el.append(this.vignette.el, this.edge.el, this.vitals.el, this.wave.el, this.room.el, this.boss.el, this.banner.el, this.toasts.el, this.target.el, this.dps.el, this.fps.el, this.safeProbe);
    const win = doc.defaultView;
    win?.addEventListener('resize', this.onResize);
    win?.addEventListener('orientationchange', this.onResize);
    this.hasPlayer = new ClassSlot(el, 'has-player');
    this.dungeonMode = new ClassSlot(el, 'hc-hud--dungeon');
    this.ossuaryMode = new ClassSlot(el, 'hc-hud--ossuary');
    this.bossMode = new ClassSlot(el, 'hc-hud--boss');
    root.appendChild(el);
    this.setSettings(settings);
  }

  /** Read the world and refresh the HUD. Call once per rendered frame with the frame's real dt. */
  update(world: WorldLike, dt: number): void {
    this.world = world;
    const step = Number.isFinite(dt) && dt > 0 ? Math.min(dt, HUD_MAX_STEP) : 0;
    this.clock += step;
    if (this.reveals.length > 0) this.tickReveals(world, step);
    this.banner.update(step, world.director);
    this.fps.update(step);
    this.toasts.update(step);
    if (!this.visible) return;
    this.updateEdgeArrows(world);
    this.updateBannerDuck(world);

    // Inc 3: the boss bar first (the target frame hides while it would show the boss).
    this.boss.update(world, step);
    this.bossMode.set(this.boss.on);
    const player = world.player();
    this.hasPlayer.set(!!player);
    if (player) {
      if (player.id !== this.playerId) {
        this.playerId = player.id;
        this.vitals.reset();
      }
      this.vitals.update(player, step);
      this.vignette.update(this.vitals.lifeFrac, this.vitals.alive);
      // Hidden when the player or the target is dead, and for an auto-targeted training dummy; Inc 3: and for the boss
      // while the boss bar shows it.
      const t = shownTarget(world);
      this.target.update(t && t.id === this.boss.bossId ? undefined : t, step);
    } else {
      this.vignette.update(1, true);
      this.target.update(undefined, step);
    }
    this.wave.update(world.director);
    this.room.update(world.director);
    this.dungeonMode.set(world.director.mode === 'dungeon');
    this.ossuaryMode.set(world.director.mode === 'dungeon' && !!world.director.dungeon && world.director.dungeon.areaId !== 'courtyard');
    // The DPS meter lingers on the simulation clock, the same clock as the director's 5 s DPS window
    // (banners and bar trails stay on real time).
    this.dps.update(world.director.dummyDps, world.time, step);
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
          if (t && t.kind === 'dummy') this.dps.noteHit(w.time);
        }
      } else if (ev.type === 'loot') {
        if (ev.phase === 'reveal') {
          const d = this.world?.director;
          this.reveals.push({ uid: ev.uid, rarity: ev.rarity, left: REVEAL_BANNER_DELAY_SEC, small: !!d && d.mode === 'dungeon' && !!d.dungeon?.sealed });
        } else if (ev.phase === 'pickup') {
          const info = this.toastLookup?.(ev.uid) ?? null;
          this.toasts.queue.item(ev.rarity, info?.name ?? null, info?.mark ?? '');
        } else if (ev.phase === 'bagFull') this.toasts.queue.notice('Bag full');
      } else if (ev.type === 'currency') {
        if (ev.phase === 'pickup' || ev.phase === 'convert') this.toasts.queue.currencyGain(ev.id, ev.amount);
      } else if (ev.type === 'level') {
        if (!this.world || ev.entityId === this.world.playerId) this.vitals.pulseLevel();
      }
    }
  }

  /** M2: how pickup toasts name an item and mark an upgrade (the UiManager reads the ProfileView). */
  setToastLookup(fn: ToastLookup | null): void {
    this.toastLookup = fn;
  }

  /** Inc 3: how the reveal banner finds the revealed item by uid (the UiManager reads the ProfileView). */
  setItemLookup(fn: ItemLookup | null): void {
    this.itemLookup = fn;
  }

  /** M2 (SPEC §7.13): the "Not saved" seal on the HUD top band (under the room label, or the boss bar in a boss fight). */
  setSaveHealth(h: SaveHealth): void {
    this.room.setNotSaved(h === 'failing');
    this.boss.setNotSaved(h === 'failing');
  }

  /** Inc 3: the boss bar's text "name | life % | phase" ('' when hidden; tests, preview). */
  get bossText(): string { return this.boss.text; }

  /** Inc 3: the banner on screen, "text | sub" ('' when none; tests, preview). */
  get bannerText(): string { return this.banner.text; }

  /** Inc 3: push waiting reveal banners once the ceremony's bloom is over. */
  private tickReveals(world: WorldLike, step: number): void {
    for (let i = 0; i < this.reveals.length; i++) {
      const r = this.reveals[i];
      r.left -= step;
      if (r.left > 0) continue;
      this.reveals.splice(i--, 1);
      let item: ItemInstance | null = null;
      try { item = this.itemLookup?.(r.uid) ?? null; } catch { item = null; }
      // Still sealed when it shows? The encounter may have ended during the ceremony.
      const d = world.director;
      const small = r.small && d.mode === 'dungeon' && !!d.dungeon?.sealed;
      this.banner.push(revealAnnouncement(item, r.rarity, small));
    }
  }

  /** Visible toast texts (tests, preview). */
  get toastTexts(): string[] { return this.toasts.texts; }

  /** Room label text "label | sub" (tests, preview). */
  get roomText(): string { return this.room.text; }

  /**
   * Projection used by the off-screen enemy arrows (the renderer's CameraView). Without one the arrows
   * stay hidden.
   */
  setCamera(view: Pick<CameraView, 'worldToScreen' | 'project'> | null): void {
    this.camera = view;
    if (!view) this.edge.hide();
  }

  /**
   * The layout the touch controls actually use (same pure computeLayout, but with the controls
   * layer's measured safe-area insets), so the arrows avoid exactly what is on screen. Ignored when
   * its size does not match the HUD (then the HUD computes its own).
   */
  setControlLayout(layout: ControlLayout | null): void {
    this.controlLayout = layout;
    this.frameDirty = true;
  }

  /**
   * M2 (SPEC §2.4, §7.3): whether the bag control is on screen. `ControlLayout.bag` is always computed, so the
   * off-screen arrow track and the target frame's `--hud-clear-r` must avoid it ONLY while this is true. The
   * shell (F) calls it with `ControlsView.bag != null` whenever that changes; the lab never calls it, so its
   * arrows and target frame are unchanged. Shown: the arrow track avoids the bag (edgeFrame) and
   * `.hc-hud--bag` widens `--hud-clear-r` (left-handed `--hud-clear-l`) so the target frame clears pause + bag.
   */
  setBagShown(shown: boolean): void {
    if (shown === this.bagShown) return;
    this.bagShown = shown;
    this.el.classList.toggle('hc-hud--bag', shown);
    this.frameDirty = true;
  }

  /** M2: last value given to setBagShown (false in the lab). */
  get bagControlShown(): boolean { return this.bagShown; }

  /** Arrows toward off-screen enemies while the wave is down to its last few (D6). */
  private updateEdgeArrows(world: WorldLike): void {
    const cam = this.camera;
    const player = world.player();
    const foes = arrowsWanted(world.director);
    const d = world.director;
    // M2: after a clear (dungeon mode, nothing sealed), Rare+ ground loot of the room gets arrows too.
    const loot = !foes && d.mode === 'dungeon' && !!d.dungeon && !d.dungeon.sealed;
    if (!cam || !player || !player.alive || (!foes && !loot)) { this.edge.hide(); return; }
    const frame = this.edgeFrame(this.banner.on);
    if (!frame) { this.edge.hide(); return; }
    const offs = this.offTargets, pool = this.offPool;
    offs.length = 0;
    if (foes) {
      const ents = world.entities;
      for (let i = 0; i < ents.length; i++) {
        const e = ents[i];
        if (e.kind !== 'enemy' || !e.alive || e.remove || e.team === player.team) continue;
        const p = this.toScreen(cam, e.pos.x, e.pos.y, 0.9, this.scratchA);
        if (!isOffscreen(p, frame.width, frame.height)) continue;
        let r = pool[offs.length];
        if (!r) { r = { id: 0, x: 0, y: 0, d: 0 }; pool[offs.length] = r; }
        r.id = e.id; r.x = p.x; r.y = p.y; r.d = Math.hypot(e.pos.x - player.pos.x, e.pos.y - player.pos.y);
        offs.push(r);
      }
    } else {
      // Only when it holds entries: Map.clear() allocates a new table even on an empty map (V8; JSC once it has
      // ever held one), and this branch runs every frame of an intermission (fix round 2, UI-4).
      if (this.lootRarity.size > 0) this.lootRarity.clear();
      const view = lootView(world);
      const ground = view ? view.ground : null;
      const roomId = d.dungeon ? d.dungeon.roomId : -1;
      if (ground) for (let i = 0; i < ground.length; i++) {
        const g = ground[i];
        if (g.state !== 'ground' || g.hidden || g.roomId !== roomId || LOOT_ARROW_RANK[g.item.rarity] < LOOT_ARROW_RANK.rare) continue;
        const p = this.toScreen(cam, g.pos.x, g.pos.y, 0.3, this.scratchA);
        if (!isOffscreen(p, frame.width, frame.height)) continue;
        let r = pool[offs.length];
        if (!r) { r = { id: 0, x: 0, y: 0, d: 0 }; pool[offs.length] = r; }
        r.id = -g.gid; r.x = p.x; r.y = p.y; r.d = Math.hypot(g.pos.x - player.pos.x, g.pos.y - player.pos.y);
        this.lootRarity.set(r.id, g.item.rarity);
        offs.push(r);
      }
    }
    if (offs.length === 0) { this.edge.hide(); return; }
    offs.sort(byDistance);
    if (offs.length > OFFSCREEN_MAX_REMAINING) offs.length = OFFSCREEN_MAX_REMAINING;
    const from = this.toScreen(cam, player.pos.x, player.pos.y, 0.9, this.scratchB);
    placeArrows(frame, from, offs, this.arrows);
    this.edgeWorld = world;
    this.edge.update(this.arrows, this.isElite, this.rarityOf);
  }

  /** Allocation-free projection when the camera offers it (the renderer does). */
  private toScreen(cam: Pick<CameraView, 'worldToScreen' | 'project'>, x: number, y: number, z: number, out: { x: number; y: number }): { x: number; y: number } {
    if (cam.project) return cam.project(x, y, z, out);
    const p = cam.worldToScreen({ x, y }, z);
    out.x = p.x; out.y = p.y;
    return out;
  }

  /**
   * Fade the banner back while the Revenant's body stands under it (bannerDuck.ts). Inc 3: the small in-encounter reveal
   * banner fades out wherever it would cover REVEAL_CLEAR_UNITS (3 u) around the hero (SPEC §7.7).
   */
  private updateBannerDuck(world: WorldLike): void {
    const cam = this.camera, player = world.player();
    if (!this.banner.on || !cam || !player) { this.banner.setDucked(false); return; }
    if (this.bannerRectOf !== this.banner.shown) {
      // Once per banner (its size depends on the text); the enter slide is 6 pt, ignored.
      const b = this.banner.el.getBoundingClientRect();
      this.bannerRect.left = b.left; this.bannerRect.top = b.top; this.bannerRect.right = b.right; this.bannerRect.bottom = b.bottom;
      this.bannerRectOf = this.banner.shown;
    }
    if (this.banner.small) {
      const c = this.toScreen(cam, player.pos.x, player.pos.y, 1.1, this.scratchA);
      const ex = this.toScreen(cam, player.pos.x + REVEAL_CLEAR_UNITS, player.pos.y, 1.1, this.scratchB);
      const ey = this.toScreen(cam, player.pos.x, player.pos.y + REVEAL_CLEAR_UNITS, 1.1, this.scratchC);
      const r = Math.max(Math.hypot(ex.x - c.x, ex.y - c.y), Math.hypot(ey.x - c.x, ey.y - c.y));
      this.banner.setDucked(bannerCoversArea(this.bannerRect, c, r));
      return;
    }
    // Feet and head top (the camera's body box is 2.2 u tall).
    const head = this.toScreen(cam, player.pos.x, player.pos.y, 2.2, this.scratchA);
    const feet = this.toScreen(cam, player.pos.x, player.pos.y, 0, this.scratchB);
    this.banner.setDucked(bannerCoversBody(this.bannerRect, head, feet));
  }

  /** Track and control zones for the current viewport (recomputed after a resize or settings change). */
  private edgeFrame(banner = false): EdgeFrame | null {
    if (!this.frameDirty && this.frame && this.frameBanner) return banner ? this.frameBanner : this.frame;
    const w = this.el.clientWidth, h = this.el.clientHeight;
    if (!(w > 1 && h > 1)) return null;
    const view = this.el.ownerDocument.defaultView;
    const cs = view ? view.getComputedStyle(this.safeProbe) : null;
    const safe = {
      top: cs ? parseFloat(cs.paddingTop) || 0 : 0,
      right: cs ? parseFloat(cs.paddingRight) || 0 : 0,
      bottom: cs ? parseFloat(cs.paddingBottom) || 0 : 0,
      left: cs ? parseFloat(cs.paddingLeft) || 0 : 0,
    };
    // The touch layer's own layout when it matches this viewport, else the same pure computation
    // (read-only), so arrows avoid the real controls.
    const l = this.controlLayout;
    const layout = l && Math.abs(l.width - w) < 1 && Math.abs(l.height - h) < 1 ? l
      : computeLayout({ width: w, height: h, safe, controlScale: this.controlScale, leftHanded: this.leftHanded });
    this.frame = edgeFrame(w, h, safe, layout, false, this.bagShown);
    this.frameBanner = edgeFrame(w, h, safe, layout, true, this.bagShown);
    this.frameDirty = false;
    return banner ? this.frameBanner : this.frame;
  }

  /** Latest measured frame rate (shown when settings.showFps). Cheap to call every frame. */
  setFps(fps: number): void {
    this.fps.setFps(fps);
  }

  /**
   * Hide the small fps readout while the shell's perf overlay (which shows the same and more) is
   * open, so "Show performance stats" never shows two frame-rate readouts.
   */
  setFpsSuppressed(suppressed: boolean): void {
    this.fpsSuppressed = suppressed;
    this.fps.setEnabled(this.fpsWanted && !suppressed);
  }

  setSettings(s: Settings): void {
    this.fpsWanted = s.showFps;
    this.fps.setEnabled(s.showFps && !this.fpsSuppressed);
    this.vignette.setReducedFlashes(s.reducedFlashes);
    this.el.classList.toggle('hc-hud--lh', s.leftHanded);
    this.el.classList.toggle('hc-hud--calm', s.reducedFlashes);
    if (s.leftHanded !== this.leftHanded || s.controlScale !== this.controlScale) {
      this.leftHanded = s.leftHanded;
      this.controlScale = s.controlScale;
      this.frameDirty = true;
    }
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
    this.toasts.clear();
    this.room.reset();
    this.boss.reset();
    this.bossMode.set(false);
    this.reveals.length = 0;
    this.edge.hide();
    this.frameDirty = true;
    this.target.reset();
    this.dps.reset();
    this.vignette.reset();
    this.vitals.reset();
    this.wave.reset();
    this.playerId = -1;
  }

  destroy(): void {
    const win = this.el.ownerDocument.defaultView;
    win?.removeEventListener('resize', this.onResize);
    win?.removeEventListener('orientationchange', this.onResize);
    this.el.remove();
    this.world = null;
  }
}
