/**
 * InteractableLayer — the views of every interactable kind (SPEC §6.8, §6.9, §6.11, §11.2). Owner: stream D.
 *
 * Reads `interactables(w)` (B's live, read-only views) each frame. A view is identified by `(kind, id, roomId)` (Inc 2
 * ruling R2): a floor world lists each door once PER SIDE under the same edge id, so the pool is keyed by all three
 * (a numeric key, no per-frame allocation). Per kind:
 *  - door: the bone portcullis (`oss.door.<axis>.<full|short>.<down|up>`; 'locked' = down, 'open' = raised), the axis
 *    from its `edge`, full height on the back edges ('n', 'w'), low on the camera side; FX seal / open drop bone dust.
 *    The door marker of the room beyond (`to`, its RoomInstance.marker) floats over it on this room's side;
 *  - chest: 'locked' = shut and chained; 'idle' = beckoning (ember seam glow, gold light, ground pulse, motes);
 *    'open' = lid thrown back, the glow fading (FX open: gold sparks, ring, motes, flash). The Ossuary's bone coffer
 *    (`oss.chest.*`) in an Ossuary world (`ossuary`, set per world by the Renderer), else Inc 1's Courtyard Reliquary;
 *  - urn: 'idle' = whole; 'open' = shards (FX open: bone shards, dust, a small flash);
 *  - trapdoor: 'hidden' = the ash drift with ember motes every 2 s while `tell` (R10); 'idle' = the revealed hatch with
 *    ember light in its seams; 'used' = open over its shaft (FX reveal: ash burst, embers, flash);
 *  - ladder: rising into a pale shaft of light (a cool light from above); stairs: the ember-lit stairwell (flat);
 *  - font: 'idle' = glowing crimson ichor (light, slow motes), 'used' = dry (FX use: a crimson burst);
 *  - gate: the sealed Vigil gate with a pulsing ember seal; tablet: not drawn until Inc 4.
 * Flat views (trapdoor, stairs) sit in `ground` (under every body); the rest in the depth-sorted layer (zIndex x + y like
 * props); glows are additive. With a view rect (floor view) items outside it are hidden, skip their lights and leave the
 * depth-sorted layer (QA Q15: the sort holds only what the camera view meets, as MapView.activateView does for walls and
 * props; a floor lists ≈ 60 such sprites, both sides of every door); they re-enter it when the view meets their box. The
 * `extra` sprite (chest chains, door marker) is in the sorted layer only for the kinds that draw one.
 */
import { Container, Sprite, Texture } from 'pixi.js';
import type { InteractableView } from '../../sim/dungeon/types';
import type { FxEvent, InteractKind } from '../../sim/types';
import { ISO_X, ISO_Y, ISO_Z } from '../constants';
import type { Emitters } from '../fx/Emitters';
import type { LightBuffer } from '../lighting/Lighting';
import type { ViewRect } from '../map/MapView';
import { boxMeets } from '../map/sparsePlan';
import type { TextureBank } from '../paint/bank';
import { DOOR_FULL_H, DOOR_SHORT_H } from './ossuaryInteractables';

const CHEST_LIGHT = { radius: 2.4, color: 0xffc860, intensity: 0.55 } as const;
const OPEN_LIGHT_SEC = 1.6;
const GOLD = 0xf0c060;
const ICHOR = 0xd8302a;
const EMBER = 0xff7a2a;
/** The opening urn is drawn a little larger than its painted 0.9 u so it reads as the run's first reward. */
const URN_SCALE = 1.3;
/** The hidden trapdoor's tell: ember motes every 2 s (SPEC §6.9). */
export const TELL_MOTE_SEC = 2;

/** An interactable's sprite box around its feet (iso points): the floor view draws and sorts it while the view meets it. */
export const INTERACT_BOX = { half: 120, up: 160, down: 60 } as const;

/** The view is drawn (`update`): no tablet before Inc 4, a hidden item only as the trapdoor's ash drift. */
function drawn(it: Pick<InteractableView, 'kind' | 'state'>): boolean {
  return it.kind !== 'tablet' && (it.state !== 'hidden' || it.kind === 'trapdoor');
}
const isFlat = (kind: InteractKind): boolean => kind === 'trapdoor' || kind === 'stairs';
const hasExtra = (kind: InteractKind): boolean => kind === 'chest' || kind === 'door';

/**
 * Sprites a view puts in the depth-sorted layer while the view rect meets its INTERACT_BOX (SPEC §6.10 sorted-layer
 * budget): its body unless flat (trapdoor, stairs: `ground`) and its extra (chest chains, door marker). 0: not drawn.
 */
export function sortedSprites(it: Pick<InteractableView, 'kind' | 'state'>): number {
  return drawn(it) ? (isFlat(it.kind) ? 0 : 1) + (hasExtra(it.kind) ? 1 : 0) : 0;
}

const KINDS: readonly InteractKind[] = ['door', 'chest', 'urn', 'trapdoor', 'ladder', 'stairs', 'font', 'tablet', 'gate'];

/** Pool key of `(kind, id, roomId)` (R2): numeric, so the per-frame lookup allocates nothing. */
export function viewKey(kind: InteractKind, id: number, roomId: number): number {
  return ((KINDS.indexOf(kind) * 4096 + (roomId + 1)) * 1048576) + id;
}

/** Portcullis texture key of a door view (axis from the edge; full on the back edges). */
export function doorKey(edge: InteractableView['edge'], state: InteractableView['state']): string {
  const axis = edge === 'e' || edge === 'w' ? 'y' : 'x';
  const full = edge !== 'e' && edge !== 's';
  return `oss.door.${axis}.${full ? 'full' : 'short'}.${state === 'locked' ? 'down' : 'up'}`;
}

/** Inward step of a door on `edge` (into its own room). */
const INWARD: Record<NonNullable<InteractableView['edge']>, [number, number]> = { n: [0, 1], s: [0, -1], e: [-1, 0], w: [1, 0] };

interface View {
  key: number;
  kind: InteractKind;
  state: InteractableView['state'] | '';
  body: Sprite;
  /** Chest chains / door marker. */
  extra: Sprite;
  seam: Sprite;
  ring: Sprite;
  openedAt: number;
  moteT: number;
  stamp: number;
  flat: boolean;
}

export class InteractableLayer {
  /** Additive glows (emissive container). */
  readonly glow = new Container();
  /** Flat views (trapdoor, stairs) under every body (the renderer's ground layer). */
  readonly ground = new Container();
  private readonly views = new Map<number, View>();
  private readonly free: View[] = [];
  private stamp = 0;
  /** RoomInstance.marker of a room id (the door marker shown for the room beyond a door); set per world. */
  markerOf: (roomId: number) => string = () => 'unknown';
  /** The world is an Ossuary map (theme 'ossuary'): chests draw the bone coffer; set per world. */
  ossuary = false;

  constructor(private readonly bank: TextureBank, private readonly sorted: Container, private readonly emit: Emitters | null = null) {}

  update(list: readonly InteractableView[], clock: number, dt: number, lights: LightBuffer, reducedFlashes: boolean, view: ViewRect | null = null): void {
    const s = ++this.stamp;
    for (const it of list) {
      if (!drawn(it)) continue;
      const key = viewKey(it.kind, it.id, it.roomId);
      let v = this.views.get(key);
      if (!v) v = this.acquire(it, key);
      v.stamp = s;
      const ix = (it.pos.x - it.pos.y) * ISO_X, iy = (it.pos.x + it.pos.y) * ISO_Y;
      const vis = !view || boxMeets(ix, iy, INTERACT_BOX, view);
      this.setVisible(v, vis);
      if (vis) this.apply(v, it, ix, iy, clock, dt, lights, reducedFlashes);
    }
    this.views.forEach(this.sweep);
  }

  /** Release views not listed this frame (bound once: no per-frame closure). */
  private readonly sweep = (v: View, k: number): void => { if (v.stamp !== this.stamp) this.release(k, v); };

  /** The pooled view of `(kind, id, roomId)` (tests, diagnostics). */
  viewOf(kind: InteractKind, id: number, roomId: number): { texture: string; visible: boolean; extra: string | null } | null {
    const v = this.views.get(viewKey(kind, id, roomId));
    if (!v) return null;
    return { texture: v.body.texture.label ?? '', visible: v.body.visible, extra: v.extra.visible ? v.extra.texture.label ?? '' : null };
  }

  private setVisible(v: View, vis: boolean): void {
    v.body.visible = vis;
    if (!vis) { v.extra.visible = false; v.seam.visible = false; v.ring.visible = false; }
    // In the sorted layer only while the view meets the item (Q15); flat bodies stay in `ground` (not sorted).
    if (!v.flat) this.place(v.body, vis);
    this.place(v.extra, vis && hasExtra(v.kind));
  }

  /** Put `s` in / take it out of the depth-sorted layer (only on a change: no per-frame re-sort). */
  private place(s: Sprite, on: boolean): void {
    if (on && s.parent !== this.sorted) this.sorted.addChild(s);
    else if (!on && s.parent === this.sorted) this.sorted.removeChild(s);
  }

  /** Sprites this layer has in the depth-sorted layer now (SPEC §6.10 sorted-layer budget; tests, diagnostics). */
  get sortedCount(): number {
    let n = 0;
    for (const v of this.views.values()) n += (v.body.parent === this.sorted ? 1 : 0) + (v.extra.parent === this.sorted ? 1 : 0);
    return n;
  }

  private texture(it: InteractableView): string {
    const opened = it.state === 'open' || it.state === 'used';
    switch (it.kind) {
      case 'urn': return opened ? 'prop.urn.broken' : 'prop.urn.whole';
      case 'chest': return `${this.ossuary ? 'oss' : 'prop'}.chest.${opened ? 'open' : 'closed'}`;
      case 'door': return doorKey(it.edge, it.state);
      case 'trapdoor': return it.state === 'hidden' ? 'oss.trapdoor.drift' : it.state === 'used' ? 'oss.trapdoor.open' : 'oss.trapdoor.shut';
      case 'ladder': return 'oss.ladder';
      case 'stairs': return 'oss.stairs';
      case 'font': return it.state === 'used' ? 'oss.font.dry' : 'oss.font.full';
      case 'gate': return 'oss.gate';
      default: return '';
    }
  }

  private apply(v: View, it: InteractableView, ix: number, iy: number, clock: number, dt: number, lights: LightBuffer, reducedFlashes: boolean): void {
    if (v.state !== it.state) {
      if (v.state !== '' && (it.state === 'open' || it.state === 'used' || it.state === 'idle')) v.openedAt = clock;
      else if (v.state === '' && (it.state === 'open' || it.state === 'used')) v.openedAt = -Infinity;
      v.state = it.state;
      const tex = this.bank.tex(this.texture(it));
      v.body.texture = tex;
      v.body.anchor.copyFrom(tex.defaultAnchor ?? { x: 0.5, y: 1 });
    }
    v.body.position.set(ix, iy);
    v.body.scale.set(it.kind === 'urn' ? URN_SCALE : 1);
    v.body.zIndex = it.pos.x + it.pos.y;
    const opened = it.state === 'open' || it.state === 'used';
    const pulse = reducedFlashes ? 0.5 : 0.5 + 0.5 * Math.sin(clock * 2.6);
    v.extra.visible = false;
    v.ring.visible = false;
    v.seam.visible = false;
    switch (it.kind) {
      case 'chest': {
        v.extra.visible = it.state === 'locked';
        v.extra.position.set(ix, iy);
        v.extra.zIndex = it.pos.x + it.pos.y + 0.01;
        const ready = it.state === 'idle';
        v.seam.visible = ready || opened;
        v.ring.visible = ready;
        if (ready) {
          v.seam.position.set(ix, iy - 20);
          v.seam.alpha = 0.45 + 0.25 * pulse;
          v.seam.scale.set(0.9, 0.45);
          v.seam.tint = 0xffa040;
          const ph = reducedFlashes ? 0.4 : (clock % 1.8) / 1.8;
          v.ring.position.set(ix, iy);
          v.ring.scale.set((0.9 + 0.7 * ph) * 0.55, (0.9 + 0.7 * ph) * 0.275);
          v.ring.alpha = reducedFlashes ? 0.35 : 0.6 * (1 - ph);
          lights.push(ix, iy, CHEST_LIGHT.radius, CHEST_LIGHT.color, CHEST_LIGHT.intensity * (0.8 + 0.2 * pulse));
          v.moteT -= dt;
          if (this.emit && v.moteT <= 0) { v.moteT = 0.35; this.emit.motes(it.pos.x, it.pos.y, 0.5, 1, GOLD, 0.4, 1.1); }
        } else if (opened) {
          const k = Math.max(0, 1 - (clock - v.openedAt) / OPEN_LIGHT_SEC);
          v.seam.position.set(ix, iy - 18);
          v.seam.alpha = 0.25 + 0.5 * k;
          v.seam.scale.set(0.8, 0.5);
          v.seam.tint = 0xffa040;
          lights.push(ix, iy, CHEST_LIGHT.radius * (1 + k), CHEST_LIGHT.color, CHEST_LIGHT.intensity * (0.35 + 0.8 * k));
        }
        break;
      }
      case 'urn': {
        if (opened) {
          const k = Math.max(0, 1 - (clock - v.openedAt) / 0.8);
          if (k > 0) lights.push(ix, iy, 2.2, 0xffb070, 0.5 * k);
        }
        break;
      }
      case 'door': {
        const edge = it.edge ?? 'n';
        const full = edge === 'n' || edge === 'w';
        if (it.to !== undefined) {
          const mk = this.markerOf(it.to);
          const tex = this.bank.tex(`oss.marker.${mk}`);
          if (v.extra.texture !== tex) { v.extra.texture = tex; v.extra.anchor.set(0.5); }
          const [dx, dy] = INWARD[edge];
          const mx = it.pos.x + dx * 0.35, my = it.pos.y + dy * 0.35;
          const z = (full ? DOOR_FULL_H + 0.55 : DOOR_SHORT_H + 0.75) * ISO_Z;
          v.extra.position.set((mx - my) * ISO_X, (mx + my) * ISO_Y - z);
          v.extra.zIndex = it.pos.x + it.pos.y + 0.6;
          v.extra.alpha = it.state === 'locked' ? 0.6 : 0.92;
          v.extra.scale.set(full ? 1 : 0.85);
          v.extra.visible = true;
        }
        if (it.state === 'locked') lights.push(ix, iy - 20, 1.4, 0xff6a3a, 0.18 + 0.08 * pulse);
        break;
      }
      case 'trapdoor': {
        if (it.state === 'hidden') {
          if (it.tell && this.emit) {
            v.moteT -= dt;
            if (v.moteT <= 0) { v.moteT = TELL_MOTE_SEC; this.emit.embers(it.pos.x, it.pos.y, 0.05, 3, 0.35, EMBER, 1.1); }
          }
        } else if (it.state === 'idle') {
          lights.push(ix, iy, 1.6, EMBER, 0.32 + 0.1 * pulse);
          const k = Math.max(0, 1 - (clock - v.openedAt) / 1.2);
          if (k > 0) lights.push(ix, iy, 3.4, 0xffb070, 0.7 * k);
        }
        break;
      }
      case 'ladder': lights.push(ix, iy - 2.2 * ISO_Z, 3.2, 0xb8c8e8, 0.55); break;
      case 'stairs': lights.push(ix, iy, 2.4, EMBER, 0.38 + 0.08 * pulse); break;
      case 'font': {
        if (it.state === 'idle') {
          v.seam.visible = true;
          v.seam.position.set(ix, iy - 29);
          v.seam.scale.set(0.75, 0.32);
          v.seam.tint = ICHOR;
          v.seam.alpha = 0.5 + 0.2 * pulse;
          lights.push(ix, iy - 20, 2.8, 0xe04030, 0.6 + 0.15 * pulse);
          v.moteT -= dt;
          if (this.emit && v.moteT <= 0) { v.moteT = 0.6; this.emit.motes(it.pos.x, it.pos.y, 0.95, 1, ICHOR, 0.3, 0.8); }
        } else {
          const k = Math.max(0, 1 - (clock - v.openedAt) / OPEN_LIGHT_SEC);
          if (k > 0) lights.push(ix, iy - 20, 3.2, 0xff5040, 0.8 * k);
        }
        break;
      }
      case 'gate': {
        v.seam.visible = true;
        v.seam.position.set(ix, iy - 45);
        v.seam.scale.set(0.9, 0.9);
        v.seam.tint = EMBER;
        v.seam.alpha = 0.35 + 0.25 * pulse;
        lights.push(ix, iy - 40, 4, EMBER, 0.55 + 0.2 * pulse);
        break;
      }
      default: break;
    }
  }

  handleFx(events: readonly FxEvent[], reducedFlashes: boolean): void {
    const em = this.emit;
    if (!em) return;
    for (const ev of events) {
      if (ev.type !== 'interact') continue;
      const { x, y } = ev.pos;
      if (ev.kind === 'urn' && ev.phase === 'open') {
        em.debris(x, y, 10, 'bone', 3.5, 0.5);
        em.dust(x, y, 8, 0.6, 0x8a7c6c);
        em.motes(x, y, 0.5, 8, 0xffd08a, 0.5, 1.4);
        if (!reducedFlashes) em.flash(x, y, 0.6, 1.6, 0xffc070, 0.22, 0.6);
      } else if (ev.kind === 'chest' && ev.phase === 'open') {
        em.sparks(x, y, 0.5, 0, -1, 14, GOLD, 5);
        em.shockwave(x, y, 1.8, GOLD, 0.6, true, false);
        em.motes(x, y, 0.4, 22, GOLD, 0.9, 2.2);
        em.dust(x, y, 6, 0.8, 0x8a7c6c);
        if (!reducedFlashes) em.flash(x, y, 0.7, 2.6, 0xffd890, 0.3, 0.8);
      } else if (ev.kind === 'door' && (ev.phase === 'seal' || ev.phase === 'open')) {
        em.dust(x, y, ev.phase === 'seal' ? 10 : 6, 1, 0x8a7c6c);
        if (ev.phase === 'seal') em.debris(x, y, 6, 'bone', 3, 0.6);
      } else if (ev.kind === 'trapdoor' && ev.phase === 'reveal') {
        em.dust(x, y, 14, 0.9, 0xa89c8c);
        em.embers(x, y, 0.1, 12, 0.5, EMBER, 2);
        em.shockwave(x, y, 1.4, 0xffb070, 0.5, true, false);
        if (!reducedFlashes) em.flash(x, y, 0.2, 1.8, 0xffa050, 0.25, 0.7);
      } else if (ev.kind === 'font' && ev.phase === 'use') {
        em.motes(x, y, 0.9, 18, ICHOR, 0.6, 1.6);
        em.shockwave(x, y, 1.2, ICHOR, 0.5, true, false);
        if (!reducedFlashes) em.flash(x, y, 0.9, 1.6, 0xff6050, 0.25, 0.7);
      }
    }
  }

  private acquire(it: InteractableView, key: number): View {
    const v = this.free.pop() ?? {
      key, kind: it.kind, state: '' as const, body: new Sprite(Texture.EMPTY), extra: new Sprite(Texture.EMPTY),
      seam: new Sprite(this.bank.tex('fx.glow')), ring: new Sprite(this.bank.tex('fx.ring')), openedAt: 0, moteT: 0, stamp: 0, flat: false,
    };
    v.key = key; v.kind = it.kind; v.state = ''; v.openedAt = -Infinity; v.moteT = it.kind === 'trapdoor' ? 0.4 : 0;
    v.flat = isFlat(it.kind);
    if (it.kind === 'chest') { v.extra.texture = this.bank.tex('prop.chest.chains'); v.extra.anchor.copyFrom(v.extra.texture.defaultAnchor ?? { x: 0.5, y: 1 }); }
    else v.extra.texture = Texture.EMPTY;
    v.seam.anchor.set(0.5); v.seam.blendMode = 'add'; v.seam.tint = 0xffa040;
    v.ring.anchor.set(0.5); v.ring.blendMode = 'add'; v.ring.tint = GOLD;
    v.extra.visible = v.seam.visible = v.ring.visible = false;
    v.body.visible = true;
    // The sorted layer: `update` places body and extra right after (setVisible, by the view rect).
    if (v.flat) this.ground.addChild(v.body);
    this.glow.addChild(v.seam, v.ring);
    this.views.set(key, v);
    return v;
  }

  private release(key: number, v: View): void {
    this.views.delete(key);
    v.body.parent?.removeChild(v.body);
    v.extra.parent?.removeChild(v.extra);
    v.seam.parent?.removeChild(v.seam);
    v.ring.parent?.removeChild(v.ring);
    this.free.push(v);
  }

  /** Number of drawn interactables (diagnostics). */
  get count(): number { return this.views.size; }

  clear(): void {
    for (const [k, v] of [...this.views]) this.release(k, v);
  }

  destroy(): void {
    this.clear();
    for (const v of this.free) { v.body.destroy(); v.extra.destroy(); v.seam.destroy(); v.ring.destroy(); }
    this.free.length = 0;
    this.glow.destroy({ children: true });
    this.ground.destroy({ children: true });
  }
}
