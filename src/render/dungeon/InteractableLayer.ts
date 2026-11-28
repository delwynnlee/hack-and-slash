/**
 * InteractableLayer — urn and chest views (SPEC §6.8 / §6.11 Inc 1; doors, trapdoors, fonts and stairs land in
 * Inc 2). Owner: stream D.
 *
 * Reads `interactables(w)` (B's live, read-only views) each frame:
 *  - urn: 'idle' = the whole ossuary urn; 'open' = its shards (FX `interact` urn/open: bone-clay shards, dust,
 *    a small flash, a short warm light);
 *  - chest (the Courtyard Reliquary): 'locked' = shut, chained, unlit; 'idle' = unlocked and beckoning (an ember
 *    seam glow, a gold light, a slow ground pulse and rising motes, so the player walks to it); 'open' = lid
 *    thrown back, the inner glow fading (FX `interact` chest/open: gold sparks, a ring, motes, a light flash).
 *  - 'hidden' is not drawn; other kinds are ignored until Inc 2.
 * Sprites live in the depth-sorted layer (zIndex x + y like props); glows are additive. Pooled per id.
 */
import { Container, Sprite, Texture } from 'pixi.js';
import type { InteractableView } from '../../sim/dungeon/types';
import type { FxEvent } from '../../sim/types';
import { ISO_X, ISO_Y } from '../constants';
import type { Emitters } from '../fx/Emitters';
import type { LightBuffer } from '../lighting/Lighting';
import type { TextureBank } from '../paint/bank';

const CHEST_LIGHT = { radius: 2.4, color: 0xffc860, intensity: 0.55 } as const;
const OPEN_LIGHT_SEC = 1.6;
const GOLD = 0xf0c060;
/** The opening urn is drawn a little larger than its painted 0.9 u so it reads as the run's first reward. */
const URN_SCALE = 1.3;

interface View {
  id: number;
  kind: InteractableView['kind'];
  state: InteractableView['state'] | '';
  body: Sprite;
  chains: Sprite;
  seam: Sprite;
  ring: Sprite;
  openedAt: number;
  moteT: number;
  stamp: number;
}

export class InteractableLayer {
  /** Additive glows (emissive container). */
  readonly glow = new Container();
  private readonly views: View[] = [];
  private readonly free: View[] = [];
  private stamp = 0;

  constructor(private readonly bank: TextureBank, private readonly sorted: Container, private readonly emit: Emitters | null = null) {}

  update(list: readonly InteractableView[], clock: number, dt: number, lights: LightBuffer, reducedFlashes: boolean): void {
    const s = ++this.stamp;
    for (const it of list) {
      if (it.kind !== 'urn' && it.kind !== 'chest') continue;
      if (it.state === 'hidden') continue;
      let v = this.find(it.id);
      if (!v) v = this.acquire(it);
      v.stamp = s;
      this.apply(v, it, clock, dt, lights, reducedFlashes);
    }
    for (let i = this.views.length - 1; i >= 0; i--) if (this.views[i].stamp !== s) this.release(i);
  }

  private find(id: number): View | null {
    for (const v of this.views) if (v.id === id) return v;
    return null;
  }

  private apply(v: View, it: InteractableView, clock: number, dt: number, lights: LightBuffer, reducedFlashes: boolean): void {
    const ix = (it.pos.x - it.pos.y) * ISO_X, iy = (it.pos.x + it.pos.y) * ISO_Y;
    if (v.state !== it.state) {
      if (it.state === 'open' || it.state === 'used') v.openedAt = clock;
      v.state = it.state;
      const tex = it.kind === 'urn'
        ? this.bank.tex(it.state === 'open' || it.state === 'used' ? 'prop.urn.broken' : 'prop.urn.whole')
        : this.bank.tex(it.state === 'open' || it.state === 'used' ? 'prop.chest.open' : 'prop.chest.closed');
      v.body.texture = tex;
      v.body.anchor.copyFrom(tex.defaultAnchor ?? { x: 0.5, y: 1 });
    }
    v.body.position.set(ix, iy);
    v.body.scale.set(it.kind === 'urn' ? URN_SCALE : 1);
    v.body.zIndex = it.pos.x + it.pos.y;
    const opened = it.state === 'open' || it.state === 'used';
    if (it.kind === 'chest') {
      v.chains.visible = it.state === 'locked';
      v.chains.position.set(ix, iy);
      v.chains.zIndex = it.pos.x + it.pos.y + 0.01;
      const ready = it.state === 'idle';
      const pulse = reducedFlashes ? 0.5 : 0.5 + 0.5 * Math.sin(clock * 2.6);
      v.seam.visible = ready || opened;
      v.ring.visible = ready;
      if (ready) {
        v.seam.position.set(ix, iy - 20);
        v.seam.alpha = 0.45 + 0.25 * pulse;
        v.seam.scale.set(0.9, 0.45);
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
        lights.push(ix, iy, CHEST_LIGHT.radius * (1 + k), CHEST_LIGHT.color, CHEST_LIGHT.intensity * (0.35 + 0.8 * k));
      }
    } else {
      v.chains.visible = false;
      v.ring.visible = false;
      v.seam.visible = false;
      if (opened) {
        const k = Math.max(0, 1 - (clock - v.openedAt) / 0.8);
        if (k > 0) lights.push(ix, iy, 2.2, 0xffb070, 0.5 * k);
      }
    }
  }

  handleFx(events: readonly FxEvent[], reducedFlashes: boolean): void {
    const em = this.emit;
    if (!em) return;
    for (const ev of events) {
      if (ev.type !== 'interact' || ev.phase !== 'open') continue;
      const { x, y } = ev.pos;
      if (ev.kind === 'urn') {
        em.debris(x, y, 10, 'bone', 3.5, 0.5);
        em.dust(x, y, 8, 0.6, 0x8a7c6c);
        em.motes(x, y, 0.5, 8, 0xffd08a, 0.5, 1.4);
        if (!reducedFlashes) em.flash(x, y, 0.6, 1.6, 0xffc070, 0.22, 0.6);
      } else if (ev.kind === 'chest') {
        em.sparks(x, y, 0.5, 0, -1, 14, GOLD, 5);
        em.shockwave(x, y, 1.8, GOLD, 0.6, true, false);
        em.motes(x, y, 0.4, 22, GOLD, 0.9, 2.2);
        em.dust(x, y, 6, 0.8, 0x8a7c6c);
        if (!reducedFlashes) em.flash(x, y, 0.7, 2.6, 0xffd890, 0.3, 0.8);
      }
    }
  }

  private acquire(it: InteractableView): View {
    const v = this.free.pop() ?? {
      id: -1, kind: it.kind, state: '' as const, body: new Sprite(Texture.EMPTY), chains: new Sprite(this.bank.tex('prop.chest.chains')),
      seam: new Sprite(this.bank.tex('fx.glow')), ring: new Sprite(this.bank.tex('fx.ring')), openedAt: 0, moteT: 0, stamp: 0,
    };
    v.id = it.id; v.kind = it.kind; v.state = ''; v.openedAt = -Infinity; v.moteT = 0;
    v.chains.anchor.copyFrom(v.chains.texture.defaultAnchor ?? { x: 0.5, y: 1 });
    v.seam.anchor.set(0.5); v.seam.blendMode = 'add'; v.seam.tint = 0xffa040;
    v.ring.anchor.set(0.5); v.ring.blendMode = 'add'; v.ring.tint = GOLD;
    v.chains.visible = v.seam.visible = v.ring.visible = false;
    this.sorted.addChild(v.body, v.chains);
    this.glow.addChild(v.seam, v.ring);
    this.views.push(v);
    return v;
  }

  private release(i: number): void {
    const v = this.views[i];
    this.views.splice(i, 1);
    v.body.parent?.removeChild(v.body);
    v.chains.parent?.removeChild(v.chains);
    v.seam.parent?.removeChild(v.seam);
    v.ring.parent?.removeChild(v.ring);
    this.free.push(v);
  }

  /** Number of drawn interactables (diagnostics). */
  get count(): number { return this.views.length; }

  clear(): void {
    for (let i = this.views.length - 1; i >= 0; i--) this.release(i);
  }

  destroy(): void {
    this.clear();
    for (const v of this.free) { v.body.destroy(); v.chains.destroy(); v.seam.destroy(); v.ring.destroy(); }
    this.free.length = 0;
    this.glow.destroy({ children: true });
  }
}
