/**
 * InputManager — turns touch controls (primary), keyboard + mouse and gamepads into one world-space
 * InputIntent per rendered frame, and drives the on-screen controls' visuals.
 *
 * Wiring (app shell):
 *   const input = new InputManager(gameRoot, settings);
 *   input.setCamera(camera);  input.onPause = openPauseMenu;  input.onButton = haptics.click;
 *   input.onAimPreview = renderer.setAimPreview;
 *   each frame: input.setPlayerAnchor(player.pos); input.setPlayerScreenPos(camera.worldToScreen(player.pos));
 *               const intent = input.sample();  …step the sim…;  input.updateControls(controlsView);
 *   menus: input.setEnabled(false) / (true).
 *
 * `sample()` returns a fresh intent; edge fields (attackPressed, abilityPressed, dodgePressed,
 * potionPressed, selectAt) are true/non-null for exactly one sample() after the press. If the shell
 * runs several sim steps for one sample it should clear those edges after the first step.
 *
 * Gameplay input surfaces only on the layer created inside `root` (touch-action: none etc. apply there
 * only); keyboard listeners live on the window and ignore editable fields and modified keys.
 */
import type { CameraView, ControlsView, ScreenPoint, Settings } from '../app/contracts';
import type { Vec2 } from '../core/math';
import { emptyIntent, type InputIntent } from '../sim/types';
import { screenDirToWorld } from './aim';
import { GamepadReader } from './gamepad';
import { composeIntent, IntentAccumulator, type ContinuousInput } from './intent';
import { KeyboardMouse, keyMoveVector, type KeyPress } from './keyboard';
import { watchLifecycle } from './lifecycle';
import { distanceAimFraction } from './math/gesture';
import { computeLayout, type ControlLayout } from './math/layout';
import { ControlsPresenter } from './touch/controlsPresenter';
import { TouchController, type TouchHost } from './touch/TouchController';
import { TouchLayer } from './touch/TouchLayer';
import type { AimKind, AimPreview, ButtonKind, InputScheme } from './types';

export type { AimPreview, ButtonKind, InputScheme } from './types';

const ORIGIN: Vec2 = { x: 0, y: 0 };

function initialScheme(win: Window): InputScheme {
  const coarse = typeof win.matchMedia === 'function' && win.matchMedia('(pointer: coarse)').matches;
  return coarse || (win.navigator.maxTouchPoints ?? 0) > 0 ? 'touch' : 'kbm';
}

export class InputManager {
  /** Aim preview while dragging an aimable ability (null when the drag ends). The object is reused. */
  onAimPreview: ((p: AimPreview | null) => void) | null = null;
  /** Pause requested (pause button, Esc / P, gamepad Start). */
  onPause: (() => void) | null = null;
  /** An on-screen control was pressed (click haptics / UI sound). */
  onButton: ((kind: ButtonKind) => void) | null = null;
  /**
   * The touch-control layout changed (resize, orientation, control size, handedness). The renderer's
   * camera keeps the Revenant clear of these zones and the HUD's edge arrows avoid them.
   */
  onLayout: ((layout: ControlLayout) => void) | null = null;
  /**
   * M2 (SPEC §7.3, §7.4): open the inventory — the bag control's tap (on release), keyboard I or gamepad Back.
   * Only while the bag control is shown (ControlsView.bag non-null); never in the lab.
   */
  onBag: (() => void) | null = null;
  /**
   * M2 (SPEC §4.10): screen-space loot hit-test (the shell wires `Renderer.hitLoot`). Called inside the
   * touch-down of a select touch, so a veiled hit's 'loot' haptic plays inside the gesture.
   */
  lootHitTest: ((clientX: number, clientY: number) => { gid: number; veiled: boolean } | null) | null = null;
  /** M2: tap-through is allowed now (the shell: a loot world outside an encounter). */
  tapThroughAllowed: (() => boolean) | null = null;
  /** M2: a loot pickup tap was committed (telemetry: pickups by method). */
  onLootTap: ((how: 'label' | 'through' | 'mouse', gid: number) => void) | null = null;

  private readonly win: Window;
  private readonly doc: Document;
  private readonly layer: TouchLayer;
  private readonly touch: TouchController;
  private readonly kbm: KeyboardMouse;
  private readonly pad = new GamepadReader();
  private readonly presenter: ControlsPresenter;
  private readonly acc = new IntentAccumulator();
  private camera: CameraView | null = null;
  private settings: Settings;
  private layout: ControlLayout | null = null;
  private enabledFlag = true;
  private schemeValue: InputScheme;
  private padConnected = false;
  /** pollDevices() already read the pads since the last sample() (and what it found). */
  private padPolled = false;
  private padPolledActive = false;
  private readonly anchor: Vec2 = { x: 0, y: 0 };
  private hasAnchor = false;
  private readonly playerScreen: ScreenPoint = { x: 0, y: 0 };
  private hasPlayerScreen = false;
  private frameRequested = false;
  private readonly unwatch: () => void;
  private destroyed = false;
  private readonly moveScratch = { x: 0, y: 0 };
  private readonly pointScratch: ScreenPoint = { x: 0, y: 0 };
  private readonly continuous: ContinuousInput & { abilityHeld: [boolean, boolean, boolean]; slotAim: [AimKind, AimKind, AimKind] } = {
    moveX: 0, moveY: 0, aim: null, attackHeld: false, abilityHeld: [false, false, false], slotAim: ['none', 'none', 'none'],
  };

  constructor(root: HTMLElement, settings: Settings) {
    this.doc = root.ownerDocument;
    this.win = this.doc.defaultView ?? window;
    this.settings = settings;
    this.schemeValue = initialScheme(this.win);
    this.layer = new TouchLayer(root);
    this.presenter = new ControlsPresenter({
      attack: this.layer.attack, abilities: this.layer.abilities, dodge: this.layer.dodge, potion: this.layer.potion, bag: this.layer.bag,
    });
    this.touch = new TouchController(this.layer.el, this.layer, this.touchHost, this.requestFrame);
    this.kbm = new KeyboardMouse(this.win, {
      isEnabled: () => this.enabledFlag,
      onActivity: () => this.setScheme('kbm'),
      onPress: this.onKeyPress,
    });
    this.touch.attach();
    this.unwatch = watchLifecycle(this.win, this.doc, this.layer.el, {
      release: () => this.releaseEverything(),
      orientation: () => { this.touch.releaseAll(); this.relayout(); },
      resize: () => this.relayout(),
      gamepadConnected: () => {
        if (!this.padConnected) this.pad.reset();
        this.padConnected = true;
      },
      gamepadDisconnected: () => { this.padConnected = this.anyPadConnected(); },
    });
    this.applySettings(settings);
    this.layer.setVisible(this.schemeValue === 'touch');
  }

  // ───────────────────────── public API ─────────────────────────

  setCamera(cam: CameraView): void { this.camera = cam; }

  /** The touch-control layout currently applied (viewport points of the controls layer), or null before the first layout. */
  get controlLayout(): ControlLayout | null { return this.layout; }

  /** Player position on screen (viewport points) — mouse aim is measured from here. */
  setPlayerScreenPos(p: ScreenPoint): void {
    this.playerScreen.x = p.x;
    this.playerScreen.y = p.y;
    this.hasPlayerScreen = true;
  }

  /** Player world position — origin of aim previews and of mouse location aiming. */
  setPlayerAnchor(worldPos: Vec2): void {
    this.anchor.x = worldPos.x;
    this.anchor.y = worldPos.y;
    this.hasAnchor = true;
    this.touch.refreshPreviewOrigin(this.anchor);
  }

  /** The device family used last. */
  get scheme(): InputScheme { return this.schemeValue; }
  /** M2: the bag control is shown (and hit-testable). */
  get bagShown(): boolean { return this.presenter.bagShown; }
  /** M2: the bag control's view (badge text, smoke tests). */
  get bagButton(): { readonly el: HTMLElement; readonly bagBadgeText: string; readonly isShown: boolean } { return this.layer.bag; }
  get enabled(): boolean { return this.enabledFlag; }
  /** The game layer element (for z-ordering by the shell). */
  get element(): HTMLElement { return this.layer.el; }

  /**
   * Read devices that raise no events (gamepads) and buffer their button edges. The shell calls this
   * once per rendered frame, before the simulation steps: frames that run no step (hit-stop, 120 Hz)
   * still poll, so a quick tap (down and up within a hit-stop) is not lost. Touch, keyboard and mouse
   * buffer their edges from events and need no polling.
   */
  pollDevices(): void {
    if (!this.enabledFlag || this.destroyed) return;
    this.padPolledActive = this.padPoll();
    this.padPolled = true;
  }

  sample(): InputIntent {
    if (!this.enabledFlag || this.destroyed) {
      this.padPolled = false;
      this.acc.clear();
      return emptyIntent();
    }
    const c = this.continuous;
    c.moveX = 0; c.moveY = 0; c.aim = null;
    const snap = this.presenter.snapshot;
    for (let i = 0; i < 3; i++) c.slotAim[i] = this.presenter.hasView ? snap.slots[i].aim : 'none';

    // Touch joystick (screen-relative → world).
    const js = this.touch.joystick;
    if (js.active && js.mag > 0) {
      const w = screenDirToWorld(this.camera, js.dirX, js.dirY);
      c.moveX += w.x * js.mag;
      c.moveY += w.y * js.mag;
    }
    // Keyboard.
    const km = keyMoveVector(this.kbm.held, this.moveScratch);
    if (km.x !== 0 || km.y !== 0) {
      const w = screenDirToWorld(this.camera, km.x, km.y);
      c.moveX += w.x;
      c.moveY += w.y;
    }
    // Gamepad (polled only once one has announced itself).
    let padAttack = false;
    const padActive = this.padPolled ? this.padPolledActive : this.padPoll();
    this.padPolled = false;
    // Start may have opened the pause menu from inside padPoll (onPause → setEnabled(false)).
    if (!this.enabledFlag) return emptyIntent();
    if (padActive) {
      const f = this.pad.frame;
      if (f.moveX !== 0 || f.moveY !== 0) {
        const m = Math.hypot(f.moveX, f.moveY);
        const w = screenDirToWorld(this.camera, f.moveX, f.moveY);
        c.moveX += w.x * m;
        c.moveY += w.y * m;
      }
      if (f.aimMag > 0) c.aim = screenDirToWorld(this.camera, f.aimX, f.aimY);
      padAttack = f.attackHeld;
    }
    // Mouse aim (keyboard + mouse scheme only, so touch play keeps auto-targeting).
    if (!c.aim && this.schemeValue === 'kbm' && this.kbm.hasMouse) c.aim = this.mouseAimDir();

    c.attackHeld = this.touch.attackHeld || this.kbm.lmbHeld || padAttack;
    const pf = this.pad.frame;
    for (let i = 0; i < 3; i++) {
      c.abilityHeld[i] = this.touch.abilityHeld[i] || this.kbm.held.ability[i] || (padActive && pf.abilityHeld[i]);
    }
    return composeIntent(this.acc, c);
  }

  updateControls(view: ControlsView): void {
    if (this.destroyed) return;
    this.presenter.update(view, this.now(), this.layer.controlsVisible);
  }

  applySettings(s: Settings): void {
    this.settings = s;
    this.layer.setOpacity(s.controlOpacity);
    this.layer.setReducedMotion(s.reducedFlashes);
    this.relayout();
  }

  /** false while menus are open: everything is released and the game layer is hidden. */
  setEnabled(enabled: boolean): void {
    if (enabled === this.enabledFlag) return;
    this.enabledFlag = enabled;
    if (!enabled) this.releaseEverything();
    else this.pad.reset();
    this.layer.setEnabled(enabled);
    if (enabled) {
      this.relayout();
      this.presenter.refresh(this.now());
    }
  }

  destroy(): void {
    if (this.destroyed) return;
    this.releaseEverything();
    this.destroyed = true;
    this.touch.detach();
    this.kbm.destroy();
    this.unwatch();
    this.layer.destroy();
    this.onAimPreview = this.onPause = this.onButton = null;
    this.onLayout = null;
    this.onBag = null;
    this.lootHitTest = null;
    this.tapThroughAllowed = null;
    this.onLootTap = null;
  }

  // ───────────────────────── internals ─────────────────────────

  private now(): number { return this.win.performance?.now() ?? Date.now(); }

  private setScheme(s: InputScheme): void {
    if (s === this.schemeValue) return;
    this.schemeValue = s;
    const show = s === 'touch';
    this.layer.setVisible(show);
    if (show) this.presenter.refresh(this.now());
  }

  private releaseEverything(): void {
    this.touch.releaseAll();
    this.kbm.releaseAll();
    this.acc.clear();
    this.requestFrame();
  }

  private relayout(): void {
    if (this.destroyed) return;
    const el = this.layer.el;
    const rect = el.getBoundingClientRect();
    if (rect.width < 1 || rect.height < 1) return;
    this.layout = computeLayout({
      width: rect.width,
      height: rect.height,
      safe: this.layer.readInsets(),
      controlScale: this.settings.controlScale,
      leftHanded: this.settings.leftHanded,
    });
    this.touch.setLayout(this.layout, rect.left, rect.top);
    this.layer.applyLayout(this.layout);
    this.onLayout?.(this.layout);
    this.requestFrame();
  }

  /** Poll gamepads; returns true when at least one is connected. Handles pause and scheme switches. */
  private padPoll(): boolean {
    if (!this.padConnected) return false;
    const nav = this.win.navigator;
    const pads = typeof nav.getGamepads === 'function' ? nav.getGamepads() : null;
    const f = this.pad.read(pads);
    if (!f.connected) return false;
    if (f.activity) this.setScheme('gamepad');
    if (f.attackPressed) this.acc.pressAttack();
    for (let i = 0; i < 3; i++) {
      if (!f.abilityPressed[i] || this.slotEmpty(i)) continue;
      this.acc.pressAbility(i, f.aimMag > 0 ? this.stickAbilityAim(i, f.aimX, f.aimY, f.aimMag) : null);
    }
    if (f.dodgePressed) this.acc.pressDodge();
    if (f.potionPressed) this.acc.pressPotion();
    if (f.pickupPressed) this.acc.pickupNearest();
    if (f.pausePressed) this.onPause?.();
    else if (f.bagPressed && this.presenter.bagShown) this.onBag?.();
    return true;
  }

  private stickAbilityAim(slot: number, sx: number, sy: number, mag: number): Vec2 | null {
    const aim = this.slotAim(slot);
    if (aim === 'none') return null;
    const w = screenDirToWorld(this.camera, sx, sy);
    const frac = aim === 'location' ? mag : 1;
    return { x: w.x * frac, y: w.y * frac };
  }

  private mouseAimDir(): Vec2 | null {
    const origin = this.playerScreenPoint();
    const dx = this.kbm.mouseX - origin.x, dy = this.kbm.mouseY - origin.y;
    if (dx * dx + dy * dy < 4) return null;
    return screenDirToWorld(this.camera, dx, dy);
  }

  /** Player on screen: as reported, else projected from the anchor, else the layer centre. */
  private playerScreenPoint(): ScreenPoint {
    if (this.hasPlayerScreen) return this.playerScreen;
    if (this.camera && this.hasAnchor) return this.camera.worldToScreen(this.anchor);
    const l = this.layout;
    this.pointScratch.x = l ? l.width / 2 : 0;
    this.pointScratch.y = l ? l.height / 2 : 0;
    return this.pointScratch;
  }

  /** World aim for a keyboard ability press: toward the mouse, location fraction = distance / range. */
  private mouseAbilityAim(slot: number): Vec2 | null {
    const aim = this.slotAim(slot);
    if (aim === 'none' || !this.kbm.hasMouse) return null;
    const dir = this.mouseAimDir();
    if (!dir) return null;
    let frac = 1;
    if (aim === 'location' && this.camera) {
      this.pointScratch.x = this.kbm.mouseX;
      this.pointScratch.y = this.kbm.mouseY;
      const target = this.camera.screenToWorld(this.pointScratch);
      const from = this.hasAnchor ? this.anchor : this.camera.screenToWorld(this.playerScreenPoint());
      frac = distanceAimFraction(Math.hypot(target.x - from.x, target.y - from.y), this.slotRange(slot));
      if (frac <= 0) return null;
    }
    return { x: dir.x * frac, y: dir.y * frac };
  }

  private slotAim(slot: number): AimKind { return this.presenter.hasView ? this.presenter.snapshot.slots[slot].aim : 'none'; }
  private slotRange(slot: number): number { return this.presenter.snapshot.slots[slot].range; }
  private slotEmpty(slot: number): boolean { return this.presenter.hasView && this.presenter.snapshot.slots[slot].abilityId === null; }

  private emitButton(kind: ButtonKind): void { this.onButton?.(kind); }

  private readonly onKeyPress = (action: KeyPress): void => {
    switch (action) {
      case 'ability0': case 'ability1': case 'ability2': {
        const slot = action === 'ability0' ? 0 : action === 'ability1' ? 1 : 2;
        if (!this.slotEmpty(slot)) this.acc.pressAbility(slot, this.mouseAbilityAim(slot));
        break;
      }
      case 'dodge': this.acc.pressDodge(); break;
      case 'potion': this.acc.pressPotion(); break;
      case 'pause': this.onPause?.(); break;
      case 'pickup': this.acc.pickupNearest(); break;
      case 'inventory': if (this.presenter.bagShown) this.onBag?.(); break;
    }
  };

  private readonly requestFrame = (): void => {
    if (this.frameRequested || this.destroyed) return;
    this.frameRequested = true;
    this.win.requestAnimationFrame(this.flushFrame);
  };

  private readonly flushFrame = (): void => {
    this.frameRequested = false;
    if (this.destroyed) return;
    const js = this.touch.joystick;
    this.layer.joystick.update(js.active, js.baseX, js.baseY, js.knobDX, js.knobDY);
  };

  private anyPadConnected(): boolean {
    const nav = this.win.navigator;
    const pads = typeof nav.getGamepads === 'function' ? nav.getGamepads() : null;
    if (pads) for (let i = 0; i < pads.length; i++) if (pads[i]?.connected) return true;
    return false;
  }

  /** Services for the touch controller. */
  private readonly touchHost: TouchHost = {
    acc: this.acc,
    slotAim: (slot) => this.slotAim(slot),
    slotRange: (slot) => this.slotRange(slot),
    slotAbilityId: (slot) => this.presenter.snapshot.slots[slot].abilityId,
    slotEmpty: (slot) => this.slotEmpty(slot),
    screenDirToWorld: (dx, dy) => screenDirToWorld(this.camera, dx, dy),
    screenToWorld: (x, y) => {
      if (!this.camera) return null;
      this.pointScratch.x = x;
      this.pointScratch.y = y;
      return this.camera.screenToWorld(this.pointScratch);
    },
    playerAnchor: () => (this.hasAnchor ? this.anchor : this.camera ? this.camera.screenToWorld(this.playerScreenPoint()) : ORIGIN),
    controlsVisible: () => this.layer.controlsVisible,
    touchActivity: () => this.setScheme('touch'),
    mouseDown: (e) => {
      this.setScheme('kbm');
      this.kbm.mouseX = e.clientX;
      this.kbm.mouseY = e.clientY;
      this.kbm.hasMouse = true;
      this.kbm.lmbHeld = true;
      this.acc.pressAttack();
      const sel = this.touchHost.screenToWorld(e.clientX, e.clientY);
      if (sel) this.acc.selectAt(sel);
      return true;
    },
    mouseUp: () => { this.kbm.lmbHeld = false; },
    buttonPressed: (kind) => this.emitButton(kind),
    pauseRequested: () => this.onPause?.(),
    preview: (p) => this.onAimPreview?.(p),
    // M2 (SPEC §4.10, §7.3)
    bagEnabled: () => this.presenter.bagShown,
    bagRequested: () => this.onBag?.(),
    hitLoot: (x, y) => (this.lootHitTest ? this.lootHitTest(x, y) : null),
    tapThroughEnabled: () => this.tapThroughAllowed?.() === true,
    lootTapped: (how, gid) => this.onLootTap?.(how, gid),
  };
}

