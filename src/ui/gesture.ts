/**
 * First-gesture detection for audio unlock.
 *
 * WebAudio may only start inside a handler of an event that grants "user activation". WebKit and Blink
 * follow the HTML rule: keydown (not Escape), mousedown / pointerdown from a MOUSE, and pointerup /
 * touchend / click from touch and pen. A touch pointerdown does NOT activate, so calling
 * AudioContext.resume() there silently fails on iPhone. The detector therefore listens to all of those
 * events (capture phase, on the window) and fires its callback once, on the first that activates.
 */

/** True when an event of this kind grants user activation (HTML "activation triggering input event"). */
export function isActivationEvent(type: string, pointerType?: string, key?: string): boolean {
  switch (type) {
    case 'keydown':
      return key !== 'Escape';
    case 'mousedown':
      return true;
    case 'pointerdown':
      return pointerType === 'mouse';
    case 'pointerup':
      return pointerType !== 'mouse';
    case 'touchend':
    case 'click':
      return true;
    default:
      return false;
  }
}

const EVENTS = ['keydown', 'pointerdown', 'pointerup', 'touchend', 'click', 'mousedown'] as const;

export class FirstGesture {
  private fired = false;
  private readonly handler = (e: Event): void => {
    // Script-dispatched events (e.g. a gamepad "A" calling button.click()) never grant activation.
    if (this.fired || !e.isTrusted) return;
    const pointerType = (e as PointerEvent).pointerType;
    const key = (e as KeyboardEvent).key;
    if (!isActivationEvent(e.type, pointerType, key)) return;
    this.fired = true;
    this.dispose();
    this.callback();
  };

  constructor(private readonly win: Window, private readonly callback: () => void) {
    for (const type of EVENTS) win.addEventListener(type, this.handler, { capture: true, passive: true });
  }

  get hasFired(): boolean { return this.fired; }

  dispose(): void {
    for (const type of EVENTS) this.win.removeEventListener(type, this.handler, { capture: true });
  }
}
