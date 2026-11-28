/**
 * Pointer routing for the game layer. Every pointerId is tracked independently (with pointer capture),
 * so the joystick, an ability drag and a held attack work simultaneously.
 *
 *  - pointerdown: hit-test the controls (generous circles, nearest wins); otherwise the joystick zone
 *    spawns the joystick; otherwise the touch is a target-selection candidate.
 *  - attack: press edge + held while down. Abilities with aim 'none': press edge on down + held while
 *    down (channel). Aimable abilities: decided on release — tap = auto-target, drag = manual aim,
 *    back inside the inner circle = cancel — with an aim preview while dragging. Dodge / potion: down.
 *    Pause: released on (or near) the button.
 *  - M2 loot (SPEC §4.10, §7.7): a touch that becomes 'select' is hit-tested against ground loot in onDown
 *    (`host.hitLoot`); a veiled hit reports `buttonPressed('loot')` synchronously, inside the touch-down (the
 *    reveal haptic). A loot hit commits on release as a pickup (`acc.pickup(gid)`) instead of a target
 *    selection. Tap-through: while `host.tapThroughEnabled()` (outside an encounter), a joystick touch that
 *    lifts within TAP_THROUGH_MS having moved < TAP_THROUGH_MAX_PT is hit-tested the same way on release (never
 *    targeting). A mouse click on loot picks it up instead of attacking.
 *  - pointercancel / lostpointercapture release a control WITHOUT casting; blur, visibility and
 *    orientation changes call releaseAll().
 *  - Mouse pointers act on visible controls (desktop testing); anywhere else they are handed to the
 *    host as keyboard + mouse input.
 *
 * Callbacks to the host that can re-enter (haptics, pause, previews) run after the state is consistent.
 */
import type { Vec2 } from '../../core/math';
import { aimShapeFor, createAimPreview, fillAimPreview } from '../aim';
import { JOY_DEAD_ZONE, JOY_RADIUS, JOY_SATURATION, PAUSE_RELEASE_SLACK, TAP_THROUGH_MAX_PT, TAP_THROUGH_MS } from '../constants';
import type { IntentAccumulator } from '../intent';
import { cancelRadiusFor, classifyAbilityDrag, dragAimFraction, isSelectTap, type AbilityDragPhase } from '../math/gesture';
import { createJoystick, joystickBegin, joystickEnd, joystickMove, type JoystickConfig } from '../math/joystick';
import { hitTestControl, inRect, WITHOUT_BAG, type ControlLayout } from '../math/layout';
import { abilitySlotOf, type AimKind, type AimPreview, type ButtonKind, type ControlId } from '../types';
import type { TouchLayer } from './TouchLayer';

type Role = 'ignored' | 'joystick' | 'attack' | 'ability' | 'dodge' | 'potion' | 'pause' | 'bag' | 'select' | 'mouse';

interface Track {
  id: number;
  role: Role;
  control: ControlId | null;
  slot: number;
  /** Layer-local points. */
  startX: number;
  startY: number;
  x: number;
  y: number;
  /** Viewport points (camera space). */
  clientX: number;
  clientY: number;
  maxTravel: number;
  startT: number;
  phase: AbilityDragPhase;
  /** Last valid world aim direction of an ability drag. */
  wx: number;
  wy: number;
  hasDir: boolean;
  /** M2: ground item hit in onDown (select touches), -1 = none. */
  lootGid: number;
  /** The pointer is a mouse. */
  pointerMouse: boolean;
}

/** Services the controller needs from the input manager. */
export interface TouchHost {
  readonly acc: IntentAccumulator;
  slotAim(slot: number): AimKind;
  slotRange(slot: number): number;
  slotAbilityId(slot: number): string | null;
  /** True when the shell reported no ability in this slot. */
  slotEmpty(slot: number): boolean;
  screenDirToWorld(dx: number, dy: number): Vec2;
  /** Viewport point → world point, or null without a camera. */
  screenToWorld(clientX: number, clientY: number): Vec2 | null;
  playerAnchor(): Vec2;
  controlsVisible(): boolean;
  /** A touch or pen landed on the game layer. */
  touchActivity(): void;
  /** Primary mouse button pressed on the game surface outside the controls; true = track until release. */
  mouseDown(e: PointerEvent): boolean;
  mouseUp(): void;
  buttonPressed(kind: ButtonKind): void;
  pauseRequested(): void;
  preview(p: AimPreview | null): void;
  /**
   * M2 (SPEC §7.3): true while the bag control is shown (ControlsView.bag non-null). Absent or false = the
   * bag is hidden and NOT hit-testable (the lab: touches there behave exactly as in M1). Stream F wires it.
   */
  bagEnabled?(): boolean;
  /** M2: the bag control was tapped (released on or near it). Stream F opens the inventory. */
  bagRequested?(): void;
  /**
   * M2 (SPEC §4.10, §7.7): screen-space loot hit-test (`Renderer.hitLoot`), called in onDown for a touch that
   * becomes 'select'. A hit on a veiled item lets the host fire the 'loot' haptic inside the touch-down.
   */
  hitLoot?(clientX: number, clientY: number): { gid: number; veiled: boolean } | null;
  /** M2 (SPEC §4.10): tap-through is allowed now (outside an encounter). Absent = never. */
  tapThroughEnabled?(): boolean;
  /** M2: a loot pickup was committed from a touch ('label' tap or a joystick 'through' tap), for telemetry. */
  lootTapped?(how: 'label' | 'through' | 'mouse', gid: number): void;
}

const CONTROL_KIND: Record<ControlId, Role> = {
  attack: 'attack', ability0: 'ability', ability1: 'ability', ability2: 'ability', dodge: 'dodge', potion: 'potion', pause: 'pause',
  bag: 'bag',
};

export class TouchController {
  readonly joystick = createJoystick();
  readonly abilityHeld: [boolean, boolean, boolean] = [false, false, false];
  private readonly tracks = new Map<number, Track>();
  private readonly pool: Track[] = [];
  private readonly owners: Record<ControlId, number> = { attack: -1, ability0: -1, ability1: -1, ability2: -1, dodge: -1, potion: -1, pause: -1, bag: -1 };
  /** Hit-test filter: the bag only while the host shows it (M2). */
  private readonly hitFilter = (id: ControlId): boolean => WITHOUT_BAG(id) || this.host.bagEnabled?.() === true;
  private joystickPointer = -1;
  private layout: ControlLayout | null = null;
  private offsetX = 0;
  private offsetY = 0;
  private readonly joyCfg: JoystickConfig = { radius: JOY_RADIUS, deadZone: JOY_DEAD_ZONE, saturation: JOY_SATURATION, follow: true };
  private readonly aimPreview = createAimPreview();
  private previewOwner = -1;
  private releasing = false;
  private attached = false;

  constructor(
    private readonly el: HTMLElement,
    private readonly layer: TouchLayer,
    private readonly host: TouchHost,
    private readonly requestFrame: () => void,
  ) {}

  get attackHeld(): boolean { return this.owners.attack !== -1; }
  get previewActive(): boolean { return this.previewOwner !== -1; }

  /** New layout; (offsetX, offsetY) is the layer's top-left in viewport points. */
  setLayout(l: ControlLayout, offsetX: number, offsetY: number): void {
    this.layout = l;
    this.offsetX = offsetX;
    this.offsetY = offsetY;
    this.joyCfg.radius = l.joystick.radius;
  }

  attach(): void {
    if (this.attached) return;
    this.attached = true;
    const el = this.el;
    el.addEventListener('pointerdown', this.onDown);
    el.addEventListener('pointermove', this.onMove);
    el.addEventListener('pointerup', this.onUp);
    el.addEventListener('pointercancel', this.onCancel);
    el.addEventListener('lostpointercapture', this.onCancel);
    el.addEventListener('touchstart', this.preventTouch, { passive: false });
    el.addEventListener('touchmove', this.preventTouch, { passive: false });
    el.addEventListener('gesturestart', this.prevent);
    el.addEventListener('gesturechange', this.prevent);
    el.addEventListener('contextmenu', this.prevent);
    el.addEventListener('selectstart', this.prevent);
    el.addEventListener('dblclick', this.prevent);
  }

  detach(): void {
    if (!this.attached) return;
    this.attached = false;
    const el = this.el;
    el.removeEventListener('pointerdown', this.onDown);
    el.removeEventListener('pointermove', this.onMove);
    el.removeEventListener('pointerup', this.onUp);
    el.removeEventListener('pointercancel', this.onCancel);
    el.removeEventListener('lostpointercapture', this.onCancel);
    el.removeEventListener('touchstart', this.preventTouch);
    el.removeEventListener('touchmove', this.preventTouch);
    el.removeEventListener('gesturestart', this.prevent);
    el.removeEventListener('gesturechange', this.prevent);
    el.removeEventListener('contextmenu', this.prevent);
    el.removeEventListener('selectstart', this.prevent);
    el.removeEventListener('dblclick', this.prevent);
  }

  /** Release every tracked pointer without casting (blur, menus, orientation change). */
  releaseAll(): void {
    if (this.releasing) return;
    this.releasing = true;
    try {
      for (const t of this.tracks.values()) this.finish(t, false, 0);
    } finally {
      this.releasing = false;
    }
  }

  /** The player moved: keep an active preview anchored to them. */
  refreshPreviewOrigin(anchor: Vec2): void {
    if (this.previewOwner === -1) return;
    const o = this.aimPreview.origin;
    if (o.x === anchor.x && o.y === anchor.y) return;
    o.x = anchor.x;
    o.y = anchor.y;
    this.host.preview(this.aimPreview);
  }

  // ───────────────────────── event handlers ─────────────────────────

  private readonly prevent = (e: Event): void => { e.preventDefault(); };
  private readonly preventTouch = (e: TouchEvent): void => { if (e.cancelable) e.preventDefault(); };

  private readonly onDown = (e: PointerEvent): void => {
    const l = this.layout;
    if (!l || this.tracks.has(e.pointerId)) return;
    const x = e.clientX - this.offsetX, y = e.clientY - this.offsetY;
    const isMouse = e.pointerType === 'mouse';
    let control: ControlId | null = null;
    if (isMouse) {
      if (e.button !== 0) return;
      control = this.host.controlsVisible() ? hitTestControl(l, x, y, this.hitFilter) : null;
      if (!control) {
        // M2: a click on ground loot picks it up (on release, like a tap) instead of attacking.
        const loot = this.host.hitLoot?.(e.clientX, e.clientY) ?? null;
        if (loot) {
          const t = this.begin(e, x, y, 'select', null, -1);
          t.lootGid = loot.gid;
          if (loot.veiled) this.host.buttonPressed('loot');
          return;
        }
        if (this.host.mouseDown(e)) this.begin(e, x, y, 'mouse', null, -1);
        return;
      }
    } else {
      e.preventDefault();
      this.host.touchActivity();
      control = hitTestControl(l, x, y, this.hitFilter);
    }

    if (control) {
      const slot = abilitySlotOf(control);
      if (this.owners[control] !== -1 || (slot >= 0 && this.host.slotEmpty(slot))) {
        this.begin(e, x, y, 'ignored', null, -1);
        return;
      }
      const t = this.begin(e, x, y, CONTROL_KIND[control], control, slot);
      this.owners[control] = t.id;
      this.layer.setPressed(control, true);
      let kind: ButtonKind | null = null;
      switch (control) {
        case 'attack': this.host.acc.pressAttack(); kind = 'attack'; break;
        case 'dodge': this.host.acc.pressDodge(); kind = 'dodge'; break;
        case 'potion': this.host.acc.pressPotion(); kind = 'potion'; break;
        case 'pause': break;
        case 'bag': kind = 'bag'; break;
        default:
          if (this.host.slotAim(slot) === 'none') {
            this.host.acc.pressAbility(slot, null);
            this.abilityHeld[slot] = true;
          }
          kind = 'ability';
      }
      if (kind) this.host.buttonPressed(kind);
      return;
    }

    if (this.joystickPointer === -1 && inRect(l.joystick.zone, x, y)) {
      const t = this.begin(e, x, y, 'joystick', null, -1);
      this.joystickPointer = t.id;
      joystickBegin(this.joystick, x, y, l.joystick.baseBounds, this.joyCfg);
      this.requestFrame();
      return;
    }
    const inZone = inRect(l.joystick.zone, x, y);
    const t = this.begin(e, x, y, inZone ? 'ignored' : 'select', null, -1);
    if (inZone) return;
    // M2 (SPEC §4.10, §7.7): loot hit-test inside the touch-down; a veiled hit fires the reveal haptic now.
    const loot = this.host.hitLoot?.(e.clientX, e.clientY) ?? null;
    if (loot) {
      t.lootGid = loot.gid;
      if (loot.veiled) this.host.buttonPressed('loot');
    }
  };

  private readonly onMove = (e: PointerEvent): void => {
    const t = this.tracks.get(e.pointerId);
    if (!t) return;
    this.updatePosition(t, e);
    if (t.role === 'joystick' && this.layout) {
      joystickMove(this.joystick, t.x, t.y, this.layout.joystick.baseBounds, this.joyCfg);
      this.requestFrame();
    } else if (t.role === 'ability' && this.host.slotAim(t.slot) !== 'none') {
      this.updateAbilityDrag(t);
    }
  };

  private readonly onUp = (e: PointerEvent): void => {
    const t = this.tracks.get(e.pointerId);
    if (!t) return;
    this.updatePosition(t, e);
    this.finish(t, true, e.timeStamp);
  };

  private readonly onCancel = (e: PointerEvent): void => {
    const t = this.tracks.get(e.pointerId);
    if (t) this.finish(t, false, e.timeStamp);
  };

  // ───────────────────────── tracking ─────────────────────────

  private begin(e: PointerEvent, x: number, y: number, role: Role, control: ControlId | null, slot: number): Track {
    const t = this.pool.pop() ?? ({} as Track);
    t.id = e.pointerId;
    t.role = role;
    t.control = control;
    t.slot = slot;
    t.startX = t.x = x;
    t.startY = t.y = y;
    t.clientX = e.clientX;
    t.clientY = e.clientY;
    t.maxTravel = 0;
    t.startT = e.timeStamp;
    t.phase = 'tap';
    t.wx = 0;
    t.wy = 0;
    t.hasDir = false;
    t.lootGid = -1;
    t.pointerMouse = e.pointerType === 'mouse';
    this.tracks.set(t.id, t);
    try { this.el.setPointerCapture(t.id); } catch { /* pointer already gone: its up/cancel still arrives or never matters */ }
    return t;
  }

  private updatePosition(t: Track, e: PointerEvent): void {
    t.clientX = e.clientX;
    t.clientY = e.clientY;
    t.x = e.clientX - this.offsetX;
    t.y = e.clientY - this.offsetY;
    const travel = Math.hypot(t.x - t.startX, t.y - t.startY);
    if (travel > t.maxTravel) t.maxTravel = travel;
  }

  /** Recompute the drag phase and aim of an aimable ability; emits the preview once dragging. */
  private updateAbilityDrag(t: Track): void {
    const l = this.layout;
    if (!l) return;
    const c = l.abilities[t.slot];
    const dx = t.x - c.x, dy = t.y - c.y;
    t.phase = classifyAbilityDrag(t.maxTravel, dx, dy, cancelRadiusFor(c.r));
    const len = Math.hypot(dx, dy);
    if ((t.phase === 'aim' || !t.hasDir) && len > 1e-3) {
      const w = this.host.screenDirToWorld(dx, dy);
      t.wx = w.x; t.wy = w.y; t.hasDir = true;
    }
    if (t.phase === 'tap' || !t.hasDir) return;
    const aim = this.host.slotAim(t.slot);
    fillAimPreview(
      this.aimPreview, aimShapeFor(this.host.slotAbilityId(t.slot), aim), this.host.playerAnchor(),
      t.wx, t.wy, dragAimFraction(aim, len), this.host.slotRange(t.slot), t.phase === 'aim',
    );
    this.previewOwner = t.id;
    this.host.preview(this.aimPreview);
  }

  /**
   * End a pointer. `commit` = a real release (casts / selects / pauses); false = cancelled.
   * State is fully updated before any host callback runs (callbacks may call releaseAll()).
   */
  private finish(t: Track, commit: boolean, timeStamp: number): void {
    this.tracks.delete(t.id);
    if (t.control && this.owners[t.control] === t.id) {
      this.owners[t.control] = -1;
      this.layer.setPressed(t.control, false);
    }
    if (!commit) {
      try { if (this.el.hasPointerCapture(t.id)) this.el.releasePointerCapture(t.id); } catch { /* capture already gone */ }
    }

    let endPreview = false;
    let pause = false;
    let bag = false;
    let mouseUp = false;
    let lootTap: 'label' | 'through' | 'mouse' | null = null;
    let lootGid = -1;
    let throughVeiled = false;
    switch (t.role) {
      case 'joystick':
        if (this.joystickPointer === t.id) {
          this.joystickPointer = -1;
          joystickEnd(this.joystick);
          this.requestFrame();
        }
        // M2 tap-through (SPEC §4.10): a quick, still joystick touch outside an encounter is a loot tap.
        if (commit && t.maxTravel < TAP_THROUGH_MAX_PT && timeStamp - t.startT <= TAP_THROUGH_MS && this.host.tapThroughEnabled?.() === true) {
          const hit = this.host.hitLoot?.(t.clientX, t.clientY) ?? null;
          if (hit) {
            this.host.acc.pickup(hit.gid);
            lootTap = 'through';
            lootGid = hit.gid;
            throughVeiled = hit.veiled;
          }
        }
        break;
      case 'ability': {
        this.abilityHeld[t.slot] = false;
        const aim = this.host.slotAim(t.slot);
        if (this.previewOwner === t.id) { this.previewOwner = -1; endPreview = true; }
        if (commit && aim !== 'none' && this.layout) this.commitAbility(t, aim, this.layout);
        break;
      }
      case 'pause':
        if (commit && this.layout) {
          const p = this.layout.pause;
          pause = Math.hypot(t.x - p.x, t.y - p.y) <= p.hit * PAUSE_RELEASE_SLACK;
        }
        break;
      case 'bag':
        if (commit && this.layout) {
          const b = this.layout.bag;
          bag = Math.hypot(t.x - b.x, t.y - b.y) <= b.hit * PAUSE_RELEASE_SLACK;
        }
        break;
      case 'select':
        if (commit && isSelectTap(t.maxTravel, timeStamp - t.startT)) {
          if (t.lootGid >= 0) {
            // M2: a loot label tap is a pickup, never a target selection; the sim validates it.
            this.host.acc.pickup(t.lootGid);
            lootTap = t.pointerMouse ? 'mouse' : 'label';
            lootGid = t.lootGid;
          } else {
            const w = this.host.screenToWorld(t.clientX, t.clientY);
            if (w) this.host.acc.selectAt(w);
          }
        }
        break;
      case 'mouse':
        mouseUp = true;
        break;
      default:
        break;
    }
    this.pool.push(t);

    if (mouseUp) this.host.mouseUp();
    if (endPreview) this.host.preview(null);
    if (pause) {
      this.host.buttonPressed('pause');
      this.host.pauseRequested();
    }
    if (bag) this.host.bagRequested?.();
    if (lootTap) {
      // The reveal haptic of a tap-through fires on pointerup, still inside the gesture (SPEC §7.7).
      if (throughVeiled) this.host.buttonPressed('loot');
      this.host.lootTapped?.(lootTap, lootGid);
    }
  }

  private commitAbility(t: Track, aim: AimKind, l: ControlLayout): void {
    const c = l.abilities[t.slot];
    const dx = t.x - c.x, dy = t.y - c.y;
    const phase = classifyAbilityDrag(t.maxTravel, dx, dy, cancelRadiusFor(c.r));
    if (phase === 'tap') { this.host.acc.pressAbility(t.slot, null); return; }
    if (phase === 'cancel') return;
    const len = Math.hypot(dx, dy);
    const w = this.host.screenDirToWorld(dx, dy);
    const frac = dragAimFraction(aim, len);
    this.host.acc.pressAbility(t.slot, { x: w.x * frac, y: w.y * frac });
  }
}
