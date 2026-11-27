/**
 * Target marker for the shown target (see ui/hud/targetRule.ts): a slowly rotating ring lying on the
 * ground (iso squash) plus a small chevron over the head. Auto-targets get an ember-crimson ring and
 * a small still chevron; an explicitly selected target gets a brighter gold ring and a larger,
 * gently bobbing gold chevron.
 */
import { Container, Sprite, type Texture } from 'pixi.js';
import type { Camera } from '../camera';
import { CHAR_SCALE, ISO_RX, ISO_X, ISO_Y } from '../constants';

const scr = { x: 0, y: 0 };

export class TargetMarker {
  /** Lives in the scene's ground-marks layer. */
  readonly ground = new Container();
  /** Lives in the screen layer. */
  readonly chevron: Sprite;
  private readonly ring: Sprite;
  private readonly ringInner: Sprite;
  private shown = 0;
  private lastId = -1;

  constructor(ringTex: Texture, chevronTex: Texture) {
    this.ring = new Sprite(ringTex);
    this.ring.anchor.set(0.5);
    this.ring.blendMode = 'add';
    this.ringInner = new Sprite(ringTex);
    this.ringInner.anchor.set(0.5);
    this.ringInner.blendMode = 'add';
    this.ground.addChild(this.ring, this.ringInner);
    this.ground.visible = false;
    this.chevron = new Sprite(chevronTex);
    this.chevron.anchor.set(0.5, 1);
    this.chevron.visible = false;
  }

  /**
   * @param target interpolated world position, radius and visual height of the target, or null
   * @param explicit true when the player tapped this target
   */
  update(target: { id: number; x: number; y: number; z: number; radius: number; height: number } | null, explicit: boolean, clock: number, dt: number, cam: Camera): void {
    if (target && target.id !== this.lastId) { this.shown = 0; this.lastId = target.id; }
    this.shown = target ? Math.min(1, this.shown + dt * 8) : Math.max(0, this.shown - dt * 6);
    const vis = this.shown > 0.01 && target !== null;
    this.ground.visible = vis;
    this.chevron.visible = vis;
    if (!vis || !target) return;
    const ix = (target.x - target.y) * ISO_X, iy = (target.x + target.y) * ISO_Y;
    this.ground.position.set(ix, iy);
    this.ground.scale.set(1, 0.5);
    const d = (target.radius + 0.38) * 2 * ISO_RX / 128 * (1.15 - 0.15 * this.shown);
    const pulse = explicit ? 1 + 0.06 * Math.sin(clock * 6) : 1;
    this.ring.scale.set(d * pulse);
    this.ring.rotation = clock * 0.6;
    this.ring.tint = explicit ? 0xffc860 : 0xe2563a;
    this.ring.alpha = (explicit ? 0.95 : 0.8) * this.shown;
    this.ringInner.scale.set(d * 0.72);
    this.ringInner.rotation = -clock * 0.9;
    this.ringInner.tint = explicit ? 0xffe0a0 : 0xa8322a;
    this.ringInner.alpha = (explicit ? 0.5 : 0.32) * this.shown;
    cam.project(target.x, target.y, target.z + target.height * CHAR_SCALE + 0.4, scr);
    if (explicit) {
      this.chevron.position.set(Math.round(scr.x), Math.round(scr.y - 4 - Math.abs(Math.sin(clock * 4)) * 5));
      this.chevron.tint = 0xffc860;
      this.chevron.alpha = this.shown;
      this.chevron.scale.set(0.9);
    } else {
      this.chevron.position.set(Math.round(scr.x), Math.round(scr.y - 2));
      this.chevron.tint = 0xe8603e;
      this.chevron.alpha = 0.78 * this.shown;
      this.chevron.scale.set(0.6);
    }
  }

  destroy(): void { this.ground.destroy({ children: true }); this.chevron.destroy(); }
}
