/**
 * Enemy health bar (screen space, constant size in points): dark frame, crimson fill, a pale "chip"
 * that drains after the fill to show the last hit, a white barrier overlay and an optional elite name
 * plate. Shown only while recently damaged (fades out after 3 s); elites always show their name.
 */
import { BitmapText, Container, Sprite, Texture } from 'pixi.js';
import { FONT_LABEL } from '../fx/fonts';

const W = 34;
const W_ELITE = 46;
const H = 4;

function bar(color: number): Sprite {
  const s = new Sprite(Texture.WHITE);
  s.tint = color;
  return s;
}

export class HealthBar {
  readonly root = new Container();
  private readonly frame = bar(0x0b0707);
  private readonly back = bar(0x2a0d0d);
  private readonly chip = bar(0xe8c9a8);
  private readonly fill = bar(0xb3202a);
  private readonly shine = bar(0xffffff);
  private readonly barrier = bar(0xf2f2f2);
  private label: BitmapText | null = null;
  private chipFrac = 1;
  private lastFrac = 1;
  private chipHold = 0;
  private width = W;

  constructor() {
    this.shine.alpha = 0.22;
    this.root.addChild(this.frame, this.back, this.chip, this.fill, this.shine, this.barrier);
    this.root.visible = false;
  }

  setElite(name: string | null, color: number): void {
    this.width = name ? W_ELITE : W;
    this.frame.tint = name ? 0x6b5320 : 0x0b0707;
    if (name) {
      if (!this.label) {
        this.label = new BitmapText({ text: name, style: { fontFamily: FONT_LABEL, fontSize: 11 } });
        this.label.anchor.set(0.5, 1);
        this.root.addChild(this.label);
      }
      this.label.text = name;
      this.label.tint = color;
    } else if (this.label) {
      this.label.destroy();
      this.label = null;
    }
    this.layout();
  }

  private layout(): void {
    const w = this.width;
    this.frame.position.set(-w / 2 - 1, -H - 1);
    this.frame.setSize(w + 2, H + 2);
    this.back.position.set(-w / 2, -H);
    this.back.setSize(w, H);
    if (this.label) this.label.position.set(0, -H - 3);
  }

  /**
   * @param frac life fraction, @param barrier barrier as a fraction of max life,
   * @param showBar 0..1 bar opacity, @param showLabel 0..1 name-plate opacity
   */
  update(frac: number, barrier: number, showBar: number, showLabel: number, dt: number): void {
    const vis = showBar > 0.01 || (this.label !== null && showLabel > 0.01);
    this.root.visible = vis;
    if (!vis) { this.chipFrac = frac; this.lastFrac = frac; return; }
    if (frac < this.lastFrac - 1e-4) this.chipHold = 0.35;
    this.lastFrac = frac;
    if (this.chipHold > 0) this.chipHold -= dt;
    else this.chipFrac += (frac - this.chipFrac) * Math.min(1, dt * 5);
    if (this.chipFrac < frac) this.chipFrac = frac;
    const w = this.width;
    const f = Math.max(0, Math.min(1, frac));
    for (const s of [this.frame, this.back, this.chip, this.fill, this.shine, this.barrier]) s.alpha = s === this.shine ? 0.22 * showBar : showBar;
    this.chip.position.set(-w / 2, -H);
    this.chip.setSize(Math.max(0, w * this.chipFrac), H);
    this.fill.position.set(-w / 2, -H);
    this.fill.setSize(Math.max(0, w * f), H);
    this.shine.position.set(-w / 2, -H);
    this.shine.setSize(Math.max(0, w * f), 1.2);
    const b = Math.max(0, Math.min(1, barrier));
    this.barrier.visible = b > 0.001;
    if (this.barrier.visible) {
      this.barrier.position.set(-w / 2, -H);
      this.barrier.setSize(w * b, 1.5);
    }
    if (this.label) this.label.alpha = showLabel;
  }

  destroy(): void { this.root.destroy({ children: true }); }
}
