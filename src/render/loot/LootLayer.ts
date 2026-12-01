/**
 * LootLayer — ground loot presentation (SPEC §7.6, §7.7 render part). Owner: stream D.
 *
 * Reads the sim's read-only `LootView` (ground items + currency piles) each frame and draws:
 *  - ground (under bodies): a small item-category pip per item, currency piles;
 *  - glow (additive, after the light map): Magic ground-ring pulse, Rare / Legendary / Mythic beams with their
 *    caps (double notch, flame crest, broken halo + crimson rim), base glows, Common / Magic glints;
 *  - labels (screen space, constant size): plate + 10 pt frame shape + BitmapText in the rarity colour, placed
 *    by labels.ts (≤ 12 + "+N", nudges, compact Rare+ while sealed, 30 % in control hulls / HUD band);
 *  - flights (screen space): gathered items fly to the bag control in 0.6 s, walked-over / tapped items
 *    lift toward the hero; the item's icon when the injected ItemIconProvider has it, else its pip.
 * Up to MAX_LOOT_LIGHTS loot lights (nearest to the hero). `reducedFlashes` removes pulses and blooms.
 * Inc 3 (SPEC §7.6–7.7): a veiled Legendary / Mythic beam carries rising motes (ember / pale void with crimson sparks)
 * and a flickering crest; its landing throws a taller burst; FxEvent 'reveal' plays the reveal ceremony in the taken
 * item's place (render/loot/reveal.ts: beam collapse → 4 u bloom → the label unveils the real name), ≤ 2 at once,
 * pooled. The Mythic beam and broken halo are the PROCEDURAL fallback of PLAN §4.9 cut item 2 (no authored Mythic art).
 * Everything is pooled: no allocation per frame once the pools are warm (≤ 24 items, ≤ 12 labels).
 * Hidden (filtered) items are not drawn at all. The sim never waits for any of it.
 */
import { BitmapFontManager, BitmapText, Container, Sprite, Texture, TextStyle } from 'pixi.js';
import type { ItemIconProvider, ScreenPoint } from '../../app/contracts';
import type { CurrencyId } from '../../sim/items/types';
import type { GroundCurrency, GroundItem, LootView } from '../../sim/loot/types';
import type { FxEvent, Rarity, Vec2 } from '../../sim/types';
import { pipKey, PLATE_CAP_W, PLATE_TEX_H, SHAPE_TEX } from '../art/loot';
import type { Camera } from '../camera';
import { HUD_BAND_BOTTOM } from '../camera';
import { ISO_X, ISO_Y, ISO_Z } from '../constants';
import type { Emitters } from '../fx/Emitters';
import { fontCharset } from '../fx/charset';
import { FONT_LABEL } from '../fx/fonts';
import { iconRequestOf } from '../icons/iconRequest';
import { VEILED_TITLE } from '../../content/items/names';
import type { LightBuffer } from '../lighting/Lighting';
import type { TextureBank } from '../paint/bank';
import {
  circleHitDist2, LABEL_FADED_ALPHA, LABEL_PT, labelHitDist2, labelMode, labelText, makeSlot, placeLabels, plateHeight, plateWidth,
  PLATE_PAD_L, pointInZones, RELAYOUT_MOVE_PT, setLabelFontMetrics, SHAPE_GAP, SHAPE_PT, sortSlots, tappable, textWidth,
  type LabelMode, type LabelSize, type LabelSlot, type LabelZones, type PlaceResult, type ZoneCircle,
} from './labels';
import { IconTextureCache } from './iconCache';
import { REVEAL_BLOOM_U, revealLook } from './reveal';
import { GATHER_FLIGHT_SEC, LANDING_SEC, MAX_LOOT_LIGHTS, RARITY_STYLE, shapeKey, type RarityStyle } from './style';

/** Ground cap of a chamber world (SPEC §4.8); pools grow past it if the sim ever exceeds it. */
const POOL_HINT = 24;
const LABEL_POOL = 13;
const FLIGHT_POOL = 24;
/** Beam widths (points) of the core and the halo. */
const BEAM_W = 10, BEAM_W_BIG = 12, HALO_W = 30, HALO_W_BIG = 36;
const BEAM_GROW_SEC = 0.22;
/** Walk / tap pickup lift toward the hero. */
const LIFT_SEC = 0.32;
/** Common glint every GLINT_EVERY ± jitter seconds, lasting GLINT_SEC. */
const GLINT_EVERY = 2.8, GLINT_SEC = 0.28;
const ICON_TEX_CAP = 16;
/** Ground pips are drawn at this scale of their 30 pt texture (the icon inside fills ~2/3 of it). */
const PIP_SCALE = 1.55;

/** Everything LootLayer needs for one frame (filled by the Renderer; reused). */
export interface LootFrame {
  view: LootView | null;
  /** Interpolated sim time (landing arcs) and the renderer's real clock (pulses). */
  simTime: number;
  clock: number;
  dt: number;
  cam: Camera;
  hero: Vec2 | null;
  /** An encounter is active (SPEC §7.6 label rule, §4.10 tap rule). */
  sealed: boolean;
  /** Current room (null = any). */
  roomId: number | null;
  labelSize: LabelSize;
  reducedFlashes: boolean;
  lights: LightBuffer;
  /** Bag control centre in screen points while it is shown, else null. */
  bag: ScreenPoint | null;
}

interface ItemView {
  gid: number;
  g: GroundItem | null;
  style: RarityStyle;
  rarity: Rarity;
  pip: Sprite;
  /** Additive silhouette of the pip (a faint rim of light so the item reads in the dark). */
  pipGlow: Sprite;
  ring: Sprite;
  beam: Sprite;
  halo: Sprite;
  cap: Sprite;
  capRim: Sprite;
  base: Sprite;
  glint: Sprite;
  landedAt: number;
  phase: number;
  bounce: number;
  /** Current iso-plane ground point and screen point. */
  ix: number;
  iy: number;
  z: number;
  sx: number;
  sy: number;
  /** Squared distance to the hero (light selection). */
  hd2: number;
  landed: boolean;
  /** Inc 3: seconds to the next veiled-beam mote. */
  moteT: number;
  label: string;
  labelMode: LabelMode | null;
  labelW: number;
  slot: LabelSlot;
  stamp: number;
}

interface PileView { gid: number; c: GroundCurrency | null; pile: Sprite; glow: Sprite; stamp: number; phase: number }

interface LabelView {
  root: Container; l: Sprite; m: Sprite; r: Sprite; shape: Sprite; text: BitmapText; str: string; pt: number; gid: number;
  /** What the plate geometry was last built for (rebuilt only when one changes: no per-frame work). */
  rarity: Rarity | null | undefined; w: number; h: number;
}

/** Inc 3: one reveal ceremony (pooled). */
interface Ceremony {
  active: boolean; t: number; x: number; y: number; rarity: Rarity; style: RarityStyle; bloomFired: boolean;
  beam: Sprite; halo: Sprite; cap: Sprite; capRim: Sprite; bloom: Sprite;
  veiled: LabelView; label: LabelView; name: string;
}
const CEREMONY_POOL = 2;

interface Flight {
  active: boolean; sprite: Sprite; trail: Sprite; t: number; dur: number;
  x0: number; y0: number; x1: number; y1: number; toBag: boolean; color: number; s0: number; s1: number;
}

const DUMMY: GroundItem = { gid: -1, item: null as never, pos: { x: 0, y: 0 }, from: { x: 0, y: 0 }, landAt: 0, roomId: 0, hidden: true, state: 'taken' };

export class LootLayer {
  /** Under bodies (scene, after decals). */
  readonly ground = new Container();
  /** Additive, after the light map (emissive). */
  readonly glow = new Container();
  /** Screen space (readouts). */
  readonly labels = new Container();
  /** Screen space, above the labels. */
  readonly flights = new Container();

  private readonly views: ItemView[] = [];
  private readonly freeViews: ItemView[] = [];
  private readonly piles: PileView[] = [];
  private readonly freePiles: PileView[] = [];
  private readonly labelViews: LabelView[] = [];
  private readonly badge: LabelView;
  private readonly flightPool: Flight[] = [];
  private readonly slots: LabelSlot[] = [];
  private readonly place: PlaceResult = { placed: 0, overflow: 0, badgeX: 0, badgeY: 0 };
  private readonly zones: { circles: ZoneCircle[]; hudBottom: number; width: number; height: number } = { circles: [], hudBottom: HUD_BAND_BOTTOM, width: 1, height: 1 };
  private readonly tmp: ScreenPoint = { x: 0, y: 0 };
  private readonly lightPick: ItemView[] = [];
  /** LRU icon textures of the flights; never destroys one an active flight still draws (iconCache.ts). */
  private readonly iconTex = new IconTextureCache<Texture>(ICON_TEX_CAP, (t) => this.flightUses(t));
  private icons: ItemIconProvider | null = null;

  private lastView: LootView | null = null;
  private badgeN = 0;
  private badgeText = '';
  private lastVersion = -1;
  private stamp = 0;
  private nSlots = 0;
  private layoutDirty = true;
  private layoutCamX = Number.NaN;
  private layoutCamY = Number.NaN;
  private layoutZoom = 0;
  private layoutSealed = false;
  private layoutSize: LabelSize = 'standard';
  private layoutZonesRef: unknown = null;
  private landedCount = 0;
  private readonly ceremonies: Ceremony[] = [];
  /** Diagnostics (tests, report): labels drawn and the "+N" count of the latest layout; reveal ceremonies playing. */
  stats = { items: 0, labels: 0, overflow: 0, lights: 0, flights: 0, ceremonies: 0 };
  /** Latest frame state used by hit-testing. */
  private hitSealed = false;
  private hitRoom: number | null = null;
  private hitHero: Vec2 | null = null;

  constructor(private readonly bank: TextureBank, private readonly emit: Emitters | null = null) {
    calibrateLabelFont();
    for (let i = 0; i < LABEL_POOL; i++) this.labelViews.push(this.makeLabel());
    this.badge = this.labelViews.pop() as LabelView;
    for (let i = 0; i < FLIGHT_POOL; i++) this.flightPool.push(this.makeFlight());
    for (let i = 0; i < POOL_HINT; i++) this.freeViews.push(this.makeView());
    for (let i = 0; i < CEREMONY_POOL; i++) this.ceremonies.push(this.makeCeremony());
  }

  /** The ItemIconProvider whose bitmaps the gather flights show (null = pips only). */
  setItemIcons(p: ItemIconProvider | null): void {
    this.icons = p;
    this.clearIconTextures();
  }

  // ───────────────────────────── per frame ─────────────────────────────

  update(f: LootFrame): void {
    const v = f.view;
    this.hitSealed = f.sealed;
    this.hitRoom = f.roomId;
    this.hitHero = f.hero;
    if (v !== this.lastView || (v && v.version !== this.lastVersion)) {
      this.sync(v);
      this.lastView = v;
      this.lastVersion = v ? v.version : -1;
      this.layoutDirty = true;
    }
    const cam = f.cam;
    let landed = 0;
    for (const iv of this.views) { this.updateItem(iv, f); if (iv.landed) landed++; }
    for (const pv of this.piles) this.updatePile(pv, f);
    if (landed !== this.landedCount) { this.landedCount = landed; this.layoutDirty = true; }
    this.pushLights(f);
    // Label layout: only when the view, the encounter state, the size, the zones or the camera (> 4 pt) changed.
    const zref = cam.controlZones;
    if (this.layoutDirty || f.sealed !== this.layoutSealed || f.labelSize !== this.layoutSize || zref !== this.layoutZonesRef
      || Math.abs(cam.offsetX - this.layoutCamX) > RELAYOUT_MOVE_PT || Math.abs(cam.offsetY - this.layoutCamY) > RELAYOUT_MOVE_PT
      || cam.zoom !== this.layoutZoom || this.zones.width !== cam.viewW || this.zones.height !== cam.viewH) {
      this.layout(f);
    }
    this.drawLabels(f);
    this.updateFlights(f);
    this.updateCeremonies(f);
    this.stats.items = this.views.length;
  }

  private sync(v: LootView | null): void {
    const s = ++this.stamp;
    if (v) {
      for (const g of v.ground) {
        if (g.hidden || g.state === 'taken') continue;
        let iv = this.findView(g.gid);
        if (!iv) iv = this.acquireView(g);
        iv.g = g;
        iv.stamp = s;
      }
      for (const c of v.currency) {
        let pv = this.findPile(c.gid);
        if (!pv) pv = this.acquirePile(c);
        pv.c = c;
        pv.stamp = s;
      }
    }
    for (let i = this.views.length - 1; i >= 0; i--) if (this.views[i].stamp !== s) this.releaseView(i);
    for (let i = this.piles.length - 1; i >= 0; i--) if (this.piles[i].stamp !== s) this.releasePile(i);
  }

  private findView(gid: number): ItemView | null {
    for (const iv of this.views) if (iv.gid === gid) return iv;
    return null;
  }

  private findPile(gid: number): PileView | null {
    for (const pv of this.piles) if (pv.gid === gid) return pv;
    return null;
  }

  private updateItem(iv: ItemView, f: LootFrame): void {
    const g = iv.g ?? DUMMY;
    const st = iv.style;
    // Landing arc from the corpse / chest to the landing spot over LANDING_SEC.
    const k = g.landAt > f.simTime ? 1 - (g.landAt - f.simTime) / LANDING_SEC : 1;
    const t = Math.max(0, Math.min(1, k));
    const x = g.from.x + (g.pos.x - g.from.x) * t, y = g.from.y + (g.pos.y - g.from.y) * t;
    let z = Math.sin(Math.PI * t) * 0.9;
    if (t >= 1 && !iv.landed) { iv.landed = true; iv.landedAt = f.clock; }
    if (iv.bounce > 0) { iv.bounce = Math.max(0, iv.bounce - f.dt); z += Math.abs(Math.sin(iv.bounce * 18)) * 0.18 * (iv.bounce / 0.5); }
    iv.ix = (x - y) * ISO_X;
    iv.iy = (x + y) * ISO_Y;
    iv.z = z;
    f.cam.project(x, y, 0, this.tmp);
    iv.sx = this.tmp.x; iv.sy = this.tmp.y;
    const gathering = g.state === 'gathering';
    iv.pip.position.set(iv.ix, iv.iy - z * ISO_Z);
    iv.pip.rotation = t < 1 ? (1 - t) * 4 + iv.phase : iv.phase * 0.15;
    iv.pip.alpha = gathering ? 0.85 + 0.15 * Math.sin(f.clock * 14) : 1;
    iv.pipGlow.position.copyFrom(iv.pip.position);
    iv.pipGlow.rotation = iv.pip.rotation;
    iv.pipGlow.alpha = (gathering ? 0.55 : 0.32) + (f.reducedFlashes ? 0 : 0.08 * Math.sin(f.clock * 2.2 + iv.phase * 4));
    const since = iv.landed ? f.clock - iv.landedAt : 0;
    iv.hd2 = f.hero ? (g.pos.x - f.hero.x) * (g.pos.x - f.hero.x) + (g.pos.y - f.hero.y) * (g.pos.y - f.hero.y) : 0;
    // Magic: the ground ring pulse.
    if (st.ground === 'ring') {
      iv.ring.visible = iv.landed;
      if (iv.landed) {
        const ph = f.reducedFlashes ? 0.35 : ((f.clock + iv.phase) % st.pulseSec) / st.pulseSec;
        const r = st.ringU * (0.75 + 0.45 * ph);
        iv.ring.position.set(iv.ix, iv.iy);
        iv.ring.scale.set((r * 2 * ISO_X * Math.SQRT2) / 128 * 1.1, (r * 2 * ISO_Y * Math.SQRT2) / 128 * 1.1);
        iv.ring.alpha = f.reducedFlashes ? 0.55 : 0.85 * (1 - ph) + 0.1;
      }
    }
    // Rare+: beam, halo, cap, base glow.
    if (st.ground === 'beam') {
      const on = iv.landed;
      iv.beam.visible = iv.halo.visible = iv.base.visible = on;
      iv.cap.visible = on && iv.cap.texture !== Texture.EMPTY;
      iv.capRim.visible = on && st.rim !== null;
      if (on) {
        const grow = Math.min(1, since / BEAM_GROW_SEC);
        const e = 1 - (1 - grow) * (1 - grow);
        const big = st.beamU > 2;
        const h = st.beamU * ISO_Z * e;
        const p = f.reducedFlashes || st.pulseSec <= 0 ? 0.5 : 0.5 + 0.5 * Math.sin(((f.clock + iv.phase) / st.pulseSec) * Math.PI * 2);
        const a = st.pulseSec > 0 ? 0.7 + 0.3 * p : 0.9;
        iv.beam.position.set(iv.ix, iv.iy);
        iv.beam.scale.set((big ? BEAM_W_BIG : BEAM_W) / 14, h / 128);
        iv.beam.alpha = a;
        iv.halo.position.set(iv.ix, iv.iy);
        iv.halo.scale.set((big ? HALO_W_BIG : HALO_W) / 44, (h * 0.92) / 128);
        iv.halo.alpha = 0.55 * a;
        iv.base.position.set(iv.ix, iv.iy);
        iv.base.scale.set(big ? 0.9 : 0.6, (big ? 0.9 : 0.6) * 0.5);
        iv.base.alpha = 0.55 * a;
        const capY = iv.iy - h;
        iv.cap.position.set(iv.ix, capY);
        iv.cap.alpha = e * (0.8 + 0.2 * p);
        iv.cap.scale.set(big ? 1.15 : 0.9);
        if (st.rim !== null) { iv.capRim.position.set(iv.ix, capY); iv.capRim.alpha = e * 0.75; iv.capRim.scale.set(1.2); }
        if (g.item.veiled) this.veiledBeam(iv, f, h, x, y, grow);
      }
    }
    // Glints: Common twinkle every ~3 s; Magic softer; Rare+ none (the beam carries it).
    if (st.ground !== 'beam' && iv.landed) {
      const cycle = (f.clock + iv.phase * 3) % GLINT_EVERY;
      const on = cycle < GLINT_SEC;
      iv.glint.visible = on || since < GLINT_SEC * 1.5;
      if (iv.glint.visible) {
        const q = since < GLINT_SEC * 1.5 ? since / (GLINT_SEC * 1.5) : cycle / GLINT_SEC;
        const s = Math.sin(Math.PI * q) * (st.ground === 'ring' ? 0.8 : 0.65);
        iv.glint.position.set(iv.ix + 3, iv.iy - 4);
        iv.glint.scale.set(s);
        iv.glint.rotation = q * 0.8;
        iv.glint.alpha = f.reducedFlashes ? 0.6 : 1;
      }
    } else iv.glint.visible = false;
    // Gathering: a few rising motes.
    if (gathering && this.emit && Math.sin(f.clock * 20 + iv.gid) > 0.97) this.emit.motes(x, y, 0.1, 1, st.color, 0.25, 1.2);
  }

  /**
   * Inc 3 veiled beam (SPEC §7.6): the Legendary's flame crest flickers and ember motes rise along it; the Mythic's broken
   * halo breathes and pale-void motes with crimson sparks drift up (procedural fallback, PLAN §4.9 cut 2). A landing
   * overshoots the beam once. `reducedFlashes` keeps the crest still.
   */
  private veiledBeam(iv: ItemView, f: LootFrame, h: number, x: number, y: number, grow: number): void {
    const st = iv.style;
    const mythic = st.shape === 'halo';
    if (grow < 1) {
      const over = 1 + 0.35 * Math.sin(Math.PI * grow);
      iv.beam.scale.y *= over;
      iv.halo.scale.y *= over;
    }
    if (!f.reducedFlashes) {
      const fl = Math.sin(f.clock * 13 + iv.phase * 5) * 0.5 + Math.sin(f.clock * 29 + iv.phase) * 0.5;
      if (mythic) iv.capRim.scale.set(1.2 + 0.08 * Math.sin(f.clock * 2.4 + iv.phase));
      else iv.cap.scale.set(1.15 * (1 + 0.05 * fl), 1.15 * (1 + 0.12 * fl));
    }
    const em = this.emit;
    if (!em) return;
    iv.moteT -= f.dt;
    if (iv.moteT > 0) return;
    iv.moteT = mythic ? 0.22 : 0.16;
    const z = (h / ISO_Z) * (0.2 + 0.6 * ((iv.phase * 7 + f.clock * 1.7) % 1));
    if (mythic) {
      em.motes(x, y, z, 1, st.color, 0.18, 0.9);
      if (((f.clock * 3 + iv.phase) % 1) < 0.35) em.sparks(x, y, z, 0, 0, 1, st.rim ?? st.color, 1.2);
    } else em.embers(x, y, z, 1, 0.12, st.color, 1.4);
  }

  private updatePile(pv: PileView, f: LootFrame): void {
    const c = pv.c;
    if (!c) return;
    const k = c.landAt > f.simTime ? 1 - (c.landAt - f.simTime) / LANDING_SEC : 1;
    const t = Math.max(0, Math.min(1, k));
    const x = c.from.x + (c.pos.x - c.from.x) * t, y = c.from.y + (c.pos.y - c.from.y) * t;
    const z = Math.sin(Math.PI * t) * 0.7;
    const ix = (x - y) * ISO_X, iy = (x + y) * ISO_Y;
    pv.pile.position.set(ix, iy - z * ISO_Z);
    const s = Math.min(1.25, 0.75 + Math.log10(Math.max(1, c.amount)) * 0.35);
    pv.pile.scale.set(s);
    pv.glow.visible = c.id === 'embers' && t >= 1;
    if (pv.glow.visible) {
      pv.glow.position.set(ix, iy - 2);
      pv.glow.alpha = f.reducedFlashes ? 0.4 : 0.35 + 0.15 * Math.sin(f.clock * 3 + pv.phase);
    }
  }

  private pushLights(f: LootFrame): void {
    // The MAX_LOOT_LIGHTS nearest Rare+ items (insertion into a fixed list; no allocation).
    const pick = this.lightPick;
    pick.length = 0;
    for (const iv of this.views) {
      if (!iv.landed || iv.style.lightU <= 0) continue;
      if (pick.length < MAX_LOOT_LIGHTS) pick.push(iv);
      else {
        let worst = 0;
        for (let i = 1; i < pick.length; i++) if (pick[i].hd2 > pick[worst].hd2) worst = i;
        if (iv.hd2 < pick[worst].hd2) pick[worst] = iv;
      }
    }
    for (const iv of pick) {
      const st = iv.style;
      const p = f.reducedFlashes || st.pulseSec <= 0 ? 1 : 0.85 + 0.15 * Math.sin(((f.clock + iv.phase) / st.pulseSec) * Math.PI * 2);
      f.lights.push(iv.ix, iv.iy, st.lightU, st.color, 0.55 * p);
    }
    this.stats.lights = pick.length;
  }

  // ───────────────────────────── labels ─────────────────────────────

  private layout(f: LootFrame): void {
    const cam = f.cam;
    const fz = cam.controlZones;
    const z = this.zones;
    z.circles.length = 0;
    const fits = fz && Math.abs(fz.width - cam.viewW) < 1 && Math.abs(fz.height - cam.viewH) < 1;
    if (fz && fits) for (const c of fz.circles) z.circles.push(c);
    z.hudBottom = fz && fits ? fz.hudBottom : HUD_BAND_BOTTOM;
    z.width = cam.viewW;
    z.height = cam.viewH;
    const pt = LABEL_PT[f.labelSize];
    const h = plateHeight(pt);
    let n = 0;
    const hx = f.hero ? f.hero.x : 0, hy = f.hero ? f.hero.y : 0;
    for (const iv of this.views) {
      const g = iv.g;
      iv.slot.placed = false;
      if (!g || !iv.landed || g.state !== 'ground') continue;
      if (f.roomId !== null && g.roomId !== f.roomId) continue;
      const mode = labelMode(iv.rarity, f.sealed);
      if (mode === null) continue;
      if (mode !== iv.labelMode || f.labelSize !== this.layoutSize || iv.label === '') {
        iv.labelMode = mode;
        iv.label = labelText(g.item, mode, f.labelSize);
        iv.labelW = plateWidth(textWidth(iv.label, pt));
      }
      const s = iv.slot;
      s.gid = iv.gid;
      s.rank = iv.style.rank;
      s.dist2 = (g.pos.x - hx) * (g.pos.x - hx) + (g.pos.y - hy) * (g.pos.y - hy);
      s.sx = iv.sx; s.sy = iv.sy;
      s.w = iv.labelW; s.h = h;
      if (n >= this.slots.length) this.slots.push(s); else this.slots[n] = s;
      n++;
    }
    this.nSlots = n;
    sortSlots(this.slots, n);
    placeLabels(this.slots, n, z as LabelZones, this.place);
    this.layoutDirty = false;
    this.layoutCamX = cam.offsetX;
    this.layoutCamY = cam.offsetY;
    this.layoutZoom = cam.zoom;
    this.layoutSealed = f.sealed;
    this.layoutSize = f.labelSize;
    this.layoutZonesRef = cam.controlZones;
    this.stats.labels = this.place.placed;
    this.stats.overflow = this.place.overflow;
  }

  private drawLabels(f: LootFrame): void {
    const pt = LABEL_PT[f.labelSize];
    let used = 0;
    for (let i = 0; i < this.nSlots && used < this.labelViews.length; i++) {
      const s = this.slots[i];
      if (!s.placed) continue;
      const iv = this.viewOf(s.gid);
      // Gathering (set when its GATHER_HOLD_SEC hold ends, with a version bump): no label. A held item is 'ground'.
      if (!iv || !iv.g || iv.g.state !== 'ground') continue;
      // Follow the item between layouts (the camera moved < 4 pt): keep the placed offsets.
      s.sx = iv.sx; s.sy = iv.sy;
      const lv = this.labelViews[used++];
      this.fillLabel(lv, iv.label, iv.rarity, pt, s.w, s.h);
      lv.gid = s.gid;
      lv.root.visible = true;
      lv.root.position.set(Math.round(s.sx + s.dx), Math.round(s.sy + s.dy));
      const fadeIn = Math.min(1, (f.clock - iv.landedAt) / 0.2);
      lv.root.alpha = (s.faded ? LABEL_FADED_ALPHA : 1) * fadeIn;
    }
    for (let i = used; i < this.labelViews.length; i++) this.labelViews[i].root.visible = false;
    const b = this.badge;
    if (this.place.overflow > 0) {
      if (this.badgeN !== this.place.overflow) { this.badgeN = this.place.overflow; this.badgeText = `+${this.badgeN}`; }
      const text = this.badgeText;
      const w = plateWidth(textWidth(text, pt)) - SHAPE_PT - SHAPE_GAP;
      this.fillLabel(b, text, null, pt, w, plateHeight(pt));
      b.root.visible = true;
      b.root.position.set(Math.round(this.place.badgeX - w / 2), Math.round(this.place.badgeY - plateHeight(pt)));
      b.root.alpha = pointInZones(this.place.badgeX, this.place.badgeY, this.zones as LabelZones) ? LABEL_FADED_ALPHA : 0.9;
    } else b.root.visible = false;
  }

  private viewOf(gid: number): ItemView | null { return this.findView(gid); }

  private fillLabel(lv: LabelView, str: string, rarity: Rarity | null, pt: number, w: number, h: number): void {
    if (lv.str === str && lv.pt === pt && lv.rarity === rarity && lv.w === w && lv.h === h) return;
    const col = rarity ? RARITY_STYLE[rarity].color : 0xd8d0c0;
    if (lv.str !== str || lv.pt !== pt) {
      lv.text.text = str;
      lv.text.style.fontSize = pt;
      lv.str = str;
      lv.pt = pt;
    }
    lv.rarity = rarity; lv.w = w; lv.h = h;
    lv.text.tint = col;
    const k = h / PLATE_TEX_H;
    const cap = PLATE_CAP_W * k;
    // The plate fits the drawn text (the estimate only decided the truncation).
    const tw = lv.text.width;
    const shapeW = rarity ? SHAPE_PT + SHAPE_GAP : 0;
    const width = Math.max(cap * 2 + 4, Math.min(w + 8, PLATE_PAD_L + shapeW + tw + 6));
    lv.l.scale.set(k);
    lv.r.scale.set(k);
    lv.l.position.set(0, 0);
    lv.m.position.set(cap, 0);
    lv.m.scale.set(Math.max(0, width - cap * 2) / 4, k);
    lv.r.position.set(width - cap, 0);
    lv.shape.visible = rarity !== null;
    if (rarity) {
      lv.shape.texture = this.bank.tex(shapeKey(RARITY_STYLE[rarity].shape));
      lv.shape.scale.set(SHAPE_PT / SHAPE_TEX);
      lv.shape.position.set(PLATE_PAD_L, (h - SHAPE_PT) / 2);
    }
    lv.text.position.set(PLATE_PAD_L + shapeW, Math.round((h - pt * 1.18) / 2));
  }

  // ───────────────────────────── hit-testing (SPEC §4.10) ─────────────────────────────

  /**
   * The ground item under the screen point (points, relative to the canvas), or null: a placed, unfaded label
   * rect inflated to ≥ 44 pt, else the 56 pt circle around the item; while sealed only items ≤ 3 u from the
   * hero, otherwise any item of the current room; never hidden, landing or gathering items.
   */
  hit(x: number, y: number): { gid: number; veiled: boolean } | null {
    let best: ItemView | null = null, bestD = Infinity, bestLabel = false;
    const hero = this.hitHero;
    for (const iv of this.views) {
      const g = iv.g;
      if (!g || !iv.landed || g.state !== 'ground' || g.hidden) continue;
      const d2h = hero ? (g.pos.x - hero.x) * (g.pos.x - hero.x) + (g.pos.y - hero.y) * (g.pos.y - hero.y) : 0;
      if (!tappable(this.hitSealed, d2h, this.hitRoom === null || g.roomId === this.hitRoom)) continue;
      const s = iv.slot;
      if (s.placed && !s.faded) {
        const d = labelHitDist2(x, y, s.sx + s.dx, s.sy + s.dy, s.w, s.h);
        if (d >= 0 && (!bestLabel || d < bestD)) { best = iv; bestD = d; bestLabel = true; continue; }
      }
      if (bestLabel) continue;
      if (pointInZones(iv.sx, iv.sy, this.zones as LabelZones)) continue;
      const d = circleHitDist2(x, y, iv.sx, iv.sy - 4);
      if (d >= 0 && d < bestD) { best = iv; bestD = d; }
    }
    return best && best.g ? { gid: best.gid, veiled: best.g.item.veiled } : null;
  }

  /** The label rect drawn for a gid (screen points), or null (tests, smoke). */
  labelRect(gid: number): { x: number; y: number; w: number; h: number; faded: boolean } | null {
    const iv = this.findView(gid);
    if (!iv || !iv.slot.placed) return null;
    const s = iv.slot;
    return { x: s.sx + s.dx, y: s.sy + s.dy, w: s.w, h: s.h, faded: s.faded };
  }

  /** Screen point of a ground item (smoke drives taps with it), or null. */
  screenPoint(gid: number): ScreenPoint | null {
    const iv = this.findView(gid);
    return iv ? { x: iv.sx, y: iv.sy } : null;
  }

  // ───────────────────────────── FX ─────────────────────────────

  handleFx(events: readonly FxEvent[], cam: Camera, bag: ScreenPoint | null, hero: ScreenPoint | null, reducedFlashes: boolean): void {
    for (const ev of events) {
      if (ev.type === 'loot') this.lootFx(ev, cam, bag, hero, reducedFlashes);
      else if (ev.type === 'currency') this.currencyFx(ev);
    }
  }

  private lootFx(ev: Extract<FxEvent, { type: 'loot' }>, cam: Camera, bag: ScreenPoint | null, hero: ScreenPoint | null, reducedFlashes: boolean): void {
    const st = RARITY_STYLE[ev.rarity];
    const em = this.emit;
    switch (ev.phase) {
      case 'drop':
        if (em && st.ground === 'beam') em.sparks(ev.pos.x, ev.pos.y, 0.4, 0, -1, 6, st.color, 4);
        break;
      case 'land':
        if (em) {
          em.dust(ev.pos.x, ev.pos.y, 3, 0.25, 0x8a7c6c);
          if (st.ground === 'beam') {
            em.shockwave(ev.pos.x, ev.pos.y, st.beamU > 2 ? 1.4 : 0.9, st.color, 0.5, true, false);
            if (!reducedFlashes) em.flash(ev.pos.x, ev.pos.y, 0.3, st.beamU > 2 ? 2 : 1.3, st.color, 0.25, 0.6);
            if (ev.veiled) {
              // Inc 3: a veiled relic lands with a column of motes (and the Mythic's crimson rim ring).
              em.motes(ev.pos.x, ev.pos.y, 0.3, 14, st.color, 0.35, 2.6);
              if (st.rim !== null) em.shockwave(ev.pos.x, ev.pos.y, 1.8, st.rim, 0.6, true, false);
            }
          }
        }
        break;
      case 'gather':
        if (em) em.motes(ev.pos.x, ev.pos.y, 0.1, 3, st.color, 0.3, 1.4);
        break;
      case 'pickup': {
        const iv = this.findView(ev.gid);
        cam.project(ev.pos.x, ev.pos.y, 0.15, this.tmp);
        const toBag = ev.method === 'gather' && bag !== null;
        const end = toBag ? bag : hero;
        if (end) this.launch(iv, ev.uid, this.tmp.x, this.tmp.y, end.x, end.y - (toBag ? 0 : 30), toBag, st.color, ev.method === 'gather' ? GATHER_FLIGHT_SEC : LIFT_SEC);
        if (em) em.motes(ev.pos.x, ev.pos.y, 0.2, 4, st.color, 0.3, 1.6);
        break;
      }
      case 'bagFull': {
        const iv = this.findView(ev.gid);
        if (iv) iv.bounce = 0.5;
        if (em) em.shockwave(ev.pos.x, ev.pos.y, 0.6, 0xc42a2a, 0.4, true, false);
        break;
      }
      case 'reveal':
        // Inc 3: the ceremony (beam collapse → bloom → the label unveils) plays in the taken item's place; the bloom is
        // capped by reducedFlashes inside revealLook.
        this.startCeremony(ev);
        if (em) em.motes(ev.pos.x, ev.pos.y, 1.2, 8, st.color, 0.3, -0.8);
        break;
    }
  }

  // ───────────────────────────── reveal ceremony (Inc 3) ─────────────────────────────

  private startCeremony(ev: Extract<FxEvent, { type: 'loot' }>): void {
    let c = this.ceremonies.find((q) => !q.active);
    if (!c) c = this.ceremonies.reduce((a, b) => (a.t >= b.t ? a : b));
    const st = RARITY_STYLE[ev.rarity];
    const iv = this.findView(ev.gid);
    // The ground item already holds the revealed instance (sim/loot/pickup.ts replaces it before the FX).
    c.name = iv && iv.g ? labelText(iv.g.item, 'full', this.layoutSize) : '';
    c.active = true; c.t = 0; c.x = ev.pos.x; c.y = ev.pos.y; c.rarity = ev.rarity; c.style = st; c.bloomFired = false;
    c.beam.tint = st.color;
    c.halo.tint = st.rim ?? st.color;
    c.cap.texture = this.bank.tex(st.shape === 'halo' ? 'fx.loot.cap.halo' : st.shape === 'flame' ? 'fx.loot.cap.flame' : 'fx.loot.cap.notch2');
    c.cap.anchor.copyFrom(c.cap.texture.defaultAnchor ?? { x: 0.5, y: 0.5 });
    c.cap.tint = st.color;
    c.capRim.tint = st.rim ?? st.color;
    c.bloom.tint = st.color;
  }

  private updateCeremonies(f: LootFrame): void {
    let n = 0;
    const pt = LABEL_PT[f.labelSize];
    const h = plateHeight(pt);
    for (const c of this.ceremonies) {
      if (!c.active) continue;
      c.t += f.dt;
      const L = revealLook(c.t, f.reducedFlashes);
      if (L.done) { this.endCeremony(c); continue; }
      n++;
      const st = c.style;
      const ix = (c.x - c.y) * ISO_X, iy = (c.x + c.y) * ISO_Y;
      const big = st.beamU > 2;
      const bh = st.beamU * ISO_Z * L.beamK;
      const beamOn = L.beamK > 0.01;
      c.beam.visible = c.halo.visible = c.cap.visible = beamOn;
      c.capRim.visible = beamOn && st.rim !== null;
      if (beamOn) {
        c.beam.position.set(ix, iy); c.beam.scale.set(((big ? BEAM_W_BIG : BEAM_W) / 14) * L.beamW, bh / 128); c.beam.alpha = 0.95;
        c.halo.position.set(ix, iy); c.halo.scale.set(((big ? HALO_W_BIG : HALO_W) / 44) * L.beamW, (bh * 0.92) / 128); c.halo.alpha = 0.6;
        c.cap.position.set(ix, iy - bh); c.cap.scale.set(1.15 * L.beamW); c.cap.alpha = L.beamK;
        if (st.rim !== null) { c.capRim.position.set(ix, iy - bh); c.capRim.scale.set(1.2 * L.beamW); c.capRim.alpha = 0.75 * L.beamK; }
      }
      c.bloom.visible = L.bloomA > 0.005;
      if (c.bloom.visible) {
        const d = (L.bloomR * 2 * ISO_X * Math.SQRT2) / 64;
        c.bloom.position.set(ix, iy - 10);
        c.bloom.scale.set(d, d * 0.5);
        c.bloom.alpha = L.bloomA;
        f.lights.push(ix, iy, REVEAL_BLOOM_U * 0.8, st.color, L.bloomA);
      }
      if (!c.bloomFired && L.bloomA > 0 && this.emit) {
        c.bloomFired = true;
        this.emit.shockwave(c.x, c.y, REVEAL_BLOOM_U, st.color, 0.45, true, false);
        this.emit.motes(c.x, c.y, 0.3, 24, st.color, 1.2, 2.2);
      }
      f.cam.project(c.x, c.y, 0, this.tmp);
      const sx = this.tmp.x, sy = this.tmp.y;
      this.placeCeremonyLabel(c.veiled, VEILED_TITLE, null, pt, h, sx, sy, 0, L.veiledA);
      this.placeCeremonyLabel(c.label, c.name, c.rarity, pt, h, sx, sy, L.labelRise, c.name ? L.labelA : 0);
    }
    this.stats.ceremonies = n;
  }

  private placeCeremonyLabel(lv: LabelView, text: string, rarity: Rarity | null, pt: number, h: number, sx: number, sy: number, rise: number, a: number): void {
    lv.root.visible = a > 0.01 && text !== '';
    if (!lv.root.visible) return;
    const w = plateWidth(textWidth(text, pt));
    this.fillLabel(lv, text, rarity, pt, w, h);
    lv.root.position.set(Math.round(sx - w / 2), Math.round(sy - 18 - h - rise));
    lv.root.alpha = a;
  }

  private endCeremony(c: Ceremony): void {
    c.active = false;
    c.beam.visible = false; c.halo.visible = false; c.cap.visible = false; c.capRim.visible = false; c.bloom.visible = false;
    c.veiled.root.visible = false;
    c.label.root.visible = false;
  }

  private makeCeremony(): Ceremony {
    const sp = (key: string, ax: number, ay: number): Sprite => {
      const s = new Sprite(this.bank.tex(key));
      s.anchor.set(ax, ay);
      s.blendMode = 'add';
      s.visible = false;
      return s;
    };
    const c: Ceremony = {
      active: false, t: 0, x: 0, y: 0, rarity: 'legendary', style: RARITY_STYLE.legendary, bloomFired: false,
      beam: sp('fx.loot.beam', 0.5, 1), halo: sp('fx.loot.beamHalo', 0.5, 1), cap: sp('fx.loot.cap.flame', 0.5, 0.9),
      capRim: sp('fx.loot.cap.haloRim', 0.5, 0.5), bloom: sp('fx.glow', 0.5, 0.5),
      veiled: this.makeLabel(), label: this.makeLabel(), name: '',
    };
    this.glow.addChild(c.bloom, c.halo, c.beam, c.cap, c.capRim);
    return c;
  }

  private currencyFx(ev: Extract<FxEvent, { type: 'currency' }>): void {
    const em = this.emit;
    if (!em) return;
    const col = currencyColor(ev.id);
    if (ev.phase === 'pickup') em.motes(ev.pos.x, ev.pos.y, 0.15, 6, col, 0.35, 1.8);
    else if (ev.phase === 'drop') em.dust(ev.pos.x, ev.pos.y, 2, 0.2, 0x6a625c);
    else em.smoke(ev.pos.x, ev.pos.y, 0.2, 3, 0.3, 0x5c5450, 0.4);
  }

  private launch(iv: ItemView | null, _uid: string, x0: number, y0: number, x1: number, y1: number, toBag: boolean, color: number, dur: number): void {
    const fl = this.flightPool.find((q) => !q.active);
    if (!fl) return;
    let tex: Texture | null = null;
    if (iv && iv.g) tex = this.iconTexture(iv.g);
    const pip = iv && iv.g ? this.bank.tex(pipKey(iconRequestOf(iv.g.item).category)) : this.bank.tex('fx.loot.glint');
    fl.sprite.texture = tex ?? pip;
    // Icons are 120 px (40 pt at DPR 3) → fly at ~36 pt; pips (30 pt textures) at 1.5×.
    const base = tex ? 36 / Math.max(1, tex.width) : 1.5;
    fl.s0 = base;
    fl.s1 = base * (toBag ? 0.6 : 0.8);
    fl.active = true;
    fl.t = 0;
    fl.dur = dur;
    fl.x0 = x0; fl.y0 = y0; fl.x1 = x1; fl.y1 = y1;
    fl.toBag = toBag;
    fl.color = color;
    fl.sprite.visible = true;
    fl.trail.visible = true;
    fl.trail.tint = color;
  }

  private updateFlights(f: LootFrame): void {
    let n = 0;
    for (const fl of this.flightPool) {
      if (!fl.active) continue;
      fl.t += f.dt;
      const u = Math.min(1, fl.t / fl.dur);
      const e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
      const arc = fl.toBag ? -Math.sin(Math.PI * e) * 46 : -Math.sin(Math.PI * Math.min(1, u * 1.2)) * 18;
      const x = fl.x0 + (fl.x1 - fl.x0) * e, y = fl.y0 + (fl.y1 - fl.y0) * e + arc;
      fl.sprite.position.set(x, y);
      fl.sprite.scale.set(fl.s0 + (fl.s1 - fl.s0) * e);
      fl.sprite.alpha = fl.toBag ? (u < 0.9 ? 1 : (1 - u) * 10) : 1 - u * u;
      fl.trail.position.set(x, y);
      fl.trail.scale.set(0.75 + 0.5 * Math.sin(u * Math.PI));
      fl.trail.alpha = 0.9 * (1 - u * 0.4);
      if (u >= 1) { fl.active = false; fl.sprite.visible = false; fl.trail.visible = false; fl.sprite.texture = Texture.EMPTY; }
      else n++;
    }
    this.stats.flights = n;
    if (this.iconTex.retiredCount > 0) this.iconTex.sweep();
  }

  /** True while an active flight draws `t`. */
  private flightUses(t: Texture): boolean {
    for (const fl of this.flightPool) if (fl.active && fl.sprite.texture === t) return true;
    return false;
  }

  private iconTexture(g: GroundItem): Texture | null {
    const p = this.icons;
    if (!p) return null;
    const req = iconRequestOf(g.item);
    const key = p.keyOf(req);
    const hit = this.iconTex.get(key);
    if (hit) return hit;
    const src = p.icon(req);
    if (!src) { p.warm([req], 'now'); return null; }
    try {
      const tex = Texture.from(src as HTMLCanvasElement, true);
      this.iconTex.put(key, tex);
      return tex;
    } catch {
      return null;
    }
  }

  /** Drop the cached icons; one still drawn by a flight is destroyed only after it lands (iconCache.ts). */
  private clearIconTextures(): void {
    this.iconTex.clear();
  }

  // ───────────────────────────── pools ─────────────────────────────

  private makeView(): ItemView {
    const sp = (add: boolean): Sprite => { const s = new Sprite(Texture.EMPTY); if (add) s.blendMode = 'add'; s.visible = false; return s; };
    return {
      gid: -1, g: null, style: RARITY_STYLE.common, rarity: 'common',
      pip: sp(false), pipGlow: sp(true), ring: sp(true), beam: sp(true), halo: sp(true), cap: sp(true), capRim: sp(true), base: sp(true), glint: sp(true),
      landedAt: 0, phase: 0, bounce: 0, ix: 0, iy: 0, z: 0, sx: 0, sy: 0, hd2: 0, landed: false, moteT: 0, label: '', labelMode: null, labelW: 0, slot: makeSlot(), stamp: 0,
    };
  }

  private acquireView(g: GroundItem): ItemView {
    const iv = this.freeViews.pop() ?? this.makeView();
    const st = RARITY_STYLE[g.item.rarity];
    iv.gid = g.gid; iv.g = g; iv.style = st; iv.rarity = g.item.rarity;
    iv.landed = false; iv.landedAt = 0; iv.bounce = 0; iv.moteT = 0; iv.label = ''; iv.labelMode = null; iv.labelW = 0;
    iv.phase = ((g.gid * 2.399963) % 1) * 3;
    const t = (k: string): Texture => this.bank.tex(k);
    const pk = pipKey(iconRequestOf(g.item).category);
    iv.pip.texture = t(pk);
    iv.pip.anchor.copyFrom(iv.pip.texture.defaultAnchor ?? { x: 0.5, y: 0.62 });
    iv.pip.scale.set(PIP_SCALE);
    iv.pip.visible = true;
    iv.pipGlow.texture = this.bank.entry(pk)?.silhouette ?? Texture.EMPTY;
    iv.pipGlow.anchor.copyFrom(iv.pip.anchor);
    iv.pipGlow.scale.set(PIP_SCALE * 1.06);
    iv.pipGlow.tint = st.ground === 'pip' ? 0xfff0d0 : st.color;
    iv.pipGlow.visible = true;
    iv.ring.texture = t('fx.ring'); iv.ring.anchor.set(0.5); iv.ring.tint = st.color; iv.ring.visible = false;
    iv.beam.texture = t('fx.loot.beam'); iv.beam.anchor.set(0.5, 1); iv.beam.tint = st.color; iv.beam.visible = false;
    iv.halo.texture = t('fx.loot.beamHalo'); iv.halo.anchor.set(0.5, 1); iv.halo.tint = st.rim ?? st.color; iv.halo.visible = false;
    iv.base.texture = t('fx.glow'); iv.base.anchor.set(0.5); iv.base.tint = st.color; iv.base.visible = false;
    const capKey = st.shape === 'notch2' || st.shape === 'chain' ? 'fx.loot.cap.notch2' : st.shape === 'flame' ? 'fx.loot.cap.flame' : st.shape === 'halo' ? 'fx.loot.cap.halo' : '';
    iv.cap.texture = capKey ? t(capKey) : Texture.EMPTY;
    iv.cap.anchor.copyFrom(iv.cap.texture.defaultAnchor ?? { x: 0.5, y: 0.5 });
    iv.cap.tint = st.color; iv.cap.visible = false;
    iv.capRim.texture = t('fx.loot.cap.haloRim'); iv.capRim.anchor.set(0.5); iv.capRim.tint = st.rim ?? st.color; iv.capRim.visible = false;
    iv.glint.texture = t('fx.loot.glint'); iv.glint.anchor.set(0.5); iv.glint.tint = st.ground === 'ring' ? st.color : 0xfff4dc; iv.glint.visible = false;
    this.ground.addChild(iv.pip);
    this.glow.addChild(iv.pipGlow, iv.ring, iv.halo, iv.beam, iv.base, iv.cap, iv.capRim, iv.glint);
    this.views.push(iv);
    return iv;
  }

  private releaseView(i: number): void {
    const iv = this.views[i];
    this.views.splice(i, 1);
    for (const s of [iv.pip, iv.pipGlow, iv.ring, iv.beam, iv.halo, iv.cap, iv.capRim, iv.base, iv.glint]) { s.visible = false; s.parent?.removeChild(s); }
    iv.g = null;
    iv.gid = -1;
    iv.slot.placed = false;
    this.freeViews.push(iv);
  }

  private acquirePile(c: GroundCurrency): PileView {
    const pv = this.freePiles.pop() ?? { gid: -1, c: null, pile: new Sprite(Texture.EMPTY), glow: new Sprite(Texture.EMPTY), stamp: 0, phase: 0 };
    pv.gid = c.gid; pv.c = c; pv.phase = (c.gid * 1.7) % 6.28;
    pv.pile.texture = this.bank.tex(c.id === 'embers' ? 'fx.loot.pile.embers' : 'fx.loot.pile.ash');
    pv.pile.anchor.copyFrom(pv.pile.texture.defaultAnchor ?? { x: 0.5, y: 0.65 });
    pv.pile.visible = true;
    pv.glow.texture = this.bank.tex('fx.glow');
    pv.glow.anchor.set(0.5);
    pv.glow.blendMode = 'add';
    pv.glow.tint = 0xff7a2a;
    pv.glow.scale.set(0.5, 0.3);
    pv.glow.visible = false;
    this.ground.addChild(pv.pile);
    this.glow.addChild(pv.glow);
    this.piles.push(pv);
    return pv;
  }

  private releasePile(i: number): void {
    const pv = this.piles[i];
    this.piles.splice(i, 1);
    pv.pile.parent?.removeChild(pv.pile);
    pv.glow.parent?.removeChild(pv.glow);
    pv.c = null;
    this.freePiles.push(pv);
  }

  private makeLabel(): LabelView {
    const root = new Container();
    const l = new Sprite(this.bank.tex('fx.loot.plate.l'));
    const m = new Sprite(this.bank.tex('fx.loot.plate.m'));
    const r = new Sprite(this.bank.tex('fx.loot.plate.r'));
    for (const s of [l, m, r]) s.anchor.set(0, 0);
    const shape = new Sprite(Texture.EMPTY);
    const text = new BitmapText({ text: '', style: { fontFamily: FONT_LABEL, fontSize: LABEL_PT.standard } });
    root.addChild(l, m, r, shape, text);
    root.visible = false;
    this.labels.addChild(root);
    return { root, l, m, r, shape, text, str: '', pt: LABEL_PT.standard, gid: -1, rarity: undefined, w: -1, h: -1 };
  }

  private makeFlight(): Flight {
    const sprite = new Sprite(Texture.EMPTY);
    sprite.anchor.set(0.5);
    sprite.visible = false;
    const trail = new Sprite(this.bank.tex('fx.glow'));
    trail.anchor.set(0.5);
    trail.blendMode = 'add';
    trail.scale.set(0.5);
    trail.visible = false;
    this.flights.addChild(trail, sprite);
    return { active: false, sprite, trail, t: 0, dur: 0.6, x0: 0, y0: 0, x1: 0, y1: 0, toBag: false, color: 0xffffff, s0: 1, s1: 1 };
  }

  /** Drop every view (a new world). */
  clear(): void {
    for (let i = this.views.length - 1; i >= 0; i--) this.releaseView(i);
    for (let i = this.piles.length - 1; i >= 0; i--) this.releasePile(i);
    for (const lv of this.labelViews) lv.root.visible = false;
    this.badge.root.visible = false;
    for (const fl of this.flightPool) { fl.active = false; fl.sprite.visible = false; fl.trail.visible = false; fl.sprite.texture = Texture.EMPTY; }
    for (const c of this.ceremonies) this.endCeremony(c);
    this.stats.ceremonies = 0;
    this.iconTex.sweep();
    this.lastView = null;
    this.lastVersion = -1;
    this.nSlots = 0;
    this.landedCount = 0;
    this.layoutDirty = true;
    this.place.placed = 0;
    this.place.overflow = 0;
  }

  destroy(): void {
    this.clear();
    this.iconTex.destroyAll();
    for (const iv of this.freeViews) for (const s of [iv.pip, iv.pipGlow, iv.ring, iv.beam, iv.halo, iv.cap, iv.capRim, iv.base, iv.glint]) s.destroy();
    for (const pv of this.freePiles) { pv.pile.destroy(); pv.glow.destroy(); }
    this.ground.destroy({ children: true });
    this.glow.destroy({ children: true });
    this.labels.destroy({ children: true });
    this.flights.destroy({ children: true });
  }
}

/**
 * Measure the installed FONT_LABEL's advances (em, letter spacing included: half the width difference of a
 * character repeated 4 and 2 times) so truncation fits the real font of this device; on failure the static
 * table of labels.ts stays.
 */
function calibrateLabelFont(): void {
  try {
    const style = new TextStyle({ fontFamily: FONT_LABEL, fontSize: 100 });
    const w = (t: string): number => { const m = BitmapFontManager.measureText(t, style, false); return m.width * m.scale; };
    const table: Record<string, number> = {};
    for (const c of fontCharset()) {
      const em = (w(c.repeat(4)) - w(c.repeat(2))) / 2 / 100;
      if (!(em > 0.05 && em < 2)) return;
      table[c] = em;
    }
    setLabelFontMetrics(table);
  } catch {
    setLabelFontMetrics(null);
  }
}

function currencyColor(id: CurrencyId): number {
  return id === 'embers' ? 0xff7a2a : id === 'tears' ? 0xc8d8ff : 0xcfc4a8;
}
