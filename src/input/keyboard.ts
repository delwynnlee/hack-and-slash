/**
 * Keyboard + mouse source (desktop, secondary scheme).
 *
 * Bindings use KeyboardEvent.code (physical keys) so WASD stays under the left hand on AZERTY/QWERTZ:
 * WASD / arrows move (screen-relative), Q/E/R or 1/2/3 abilities, Space dodge, F potion, Esc/P pause;
 * M2 (SPEC §4.10, lead ruling r2.1): G picks up the nearest item (E stays Reaping Gale), I opens the inventory
 * (only while the shell shows the bag control; a no-op in the lab).
 * Left mouse button handling lives in the touch controller's pointer routing (one listener set on the
 * game layer); this module tracks the mouse position for aiming and the held keys.
 *
 * Handled keys are preventDefault-ed only while the game layer is enabled and focus is not in an
 * editable field, so menus, text inputs and browser shortcuts keep working.
 */
export type KeyAction = 'up' | 'down' | 'left' | 'right' | 'ability0' | 'ability1' | 'ability2' | 'dodge' | 'potion' | 'pause' | 'pickup' | 'inventory';

export const KEY_BINDINGS: Readonly<Record<string, KeyAction>> = {
  KeyW: 'up', ArrowUp: 'up',
  KeyS: 'down', ArrowDown: 'down',
  KeyA: 'left', ArrowLeft: 'left',
  KeyD: 'right', ArrowRight: 'right',
  KeyQ: 'ability0', Digit1: 'ability0', Numpad1: 'ability0',
  KeyE: 'ability1', Digit2: 'ability1', Numpad2: 'ability1',
  KeyR: 'ability2', Digit3: 'ability2', Numpad3: 'ability2',
  Space: 'dodge',
  KeyF: 'potion',
  Escape: 'pause', KeyP: 'pause',
  KeyG: 'pickup',
  KeyI: 'inventory',
};

export function actionForKey(code: string): KeyAction | null {
  return Object.prototype.hasOwnProperty.call(KEY_BINDINGS, code) ? KEY_BINDINGS[code] : null;
}

export interface KeyHeld {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
  ability: [boolean, boolean, boolean];
}

export function createKeyHeld(): KeyHeld {
  return { up: false, down: false, left: false, right: false, ability: [false, false, false] };
}

/** Screen-space movement (+y down) from held direction keys: unit length, or zero. Opposites cancel. */
export function keyMoveVector(h: KeyHeld, out: { x: number; y: number }): { x: number; y: number } {
  const x = (h.right ? 1 : 0) - (h.left ? 1 : 0);
  const y = (h.down ? 1 : 0) - (h.up ? 1 : 0);
  if (x !== 0 && y !== 0) { out.x = x * Math.SQRT1_2; out.y = y * Math.SQRT1_2; } else { out.x = x; out.y = y; }
  return out;
}

/** Press-type actions (edge-triggered). */
export type KeyPress = 'ability0' | 'ability1' | 'ability2' | 'dodge' | 'potion' | 'pause' | 'pickup' | 'inventory';

export interface KeyboardMouseHooks {
  /** Whether gameplay input is accepted right now (menus closed). */
  isEnabled(): boolean;
  /** Any bound key was pressed (switches the scheme to keyboard + mouse). */
  onActivity(): void;
  /** Edge-triggered press of a bound action (auto-repeat ignored). */
  onPress(action: KeyPress): void;
}

function isEditable(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  if (t.isContentEditable) return true;
  const tag = t.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

export class KeyboardMouse {
  readonly held: KeyHeld = createKeyHeld();
  /** Last mouse position in viewport points. */
  mouseX = 0;
  mouseY = 0;
  hasMouse = false;
  /** Left mouse button held on the game layer (set by the pointer router). */
  lmbHeld = false;

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (!this.hooks.isEnabled() || e.ctrlKey || e.metaKey || e.altKey || isEditable(e.target)) return;
    const action = actionForKey(e.code);
    if (!action) return;
    e.preventDefault();
    this.hooks.onActivity();
    switch (action) {
      case 'up': case 'down': case 'left': case 'right':
        this.held[action] = true;
        return;
      case 'ability0': case 'ability1': case 'ability2': {
        const slot = action === 'ability0' ? 0 : action === 'ability1' ? 1 : 2;
        const wasHeld = this.held.ability[slot];
        this.held.ability[slot] = true;
        if (!wasHeld && !e.repeat) this.hooks.onPress(action);
        return;
      }
      default:
        if (!e.repeat) this.hooks.onPress(action);
    }
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    const action = actionForKey(e.code);
    if (!action) return;
    switch (action) {
      case 'up': case 'down': case 'left': case 'right':
        this.held[action] = false;
        break;
      case 'ability0': this.held.ability[0] = false; break;
      case 'ability1': this.held.ability[1] = false; break;
      case 'ability2': this.held.ability[2] = false; break;
      default: break;
    }
  };

  private readonly onPointerMove = (e: PointerEvent): void => {
    if (e.pointerType !== 'mouse') return;
    this.mouseX = e.clientX;
    this.mouseY = e.clientY;
    this.hasMouse = true;
  };

  constructor(private readonly target: Window, private readonly hooks: KeyboardMouseHooks) {
    target.addEventListener('keydown', this.onKeyDown);
    target.addEventListener('keyup', this.onKeyUp);
    target.addEventListener('pointermove', this.onPointerMove, { passive: true });
    target.addEventListener('pointerdown', this.onPointerMove, { passive: true });
  }

  /** Forget every held key and button (focus lost, menus opened). */
  releaseAll(): void {
    this.held.up = this.held.down = this.held.left = this.held.right = false;
    this.held.ability[0] = this.held.ability[1] = this.held.ability[2] = false;
    this.lmbHeld = false;
  }

  destroy(): void {
    this.target.removeEventListener('keydown', this.onKeyDown);
    this.target.removeEventListener('keyup', this.onKeyUp);
    this.target.removeEventListener('pointermove', this.onPointerMove);
    this.target.removeEventListener('pointerdown', this.onPointerMove);
  }
}
