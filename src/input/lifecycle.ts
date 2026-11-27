/**
 * Window / document lifecycle hooks of the input layer: focus loss, page hidden, orientation and size
 * changes, gamepad (dis)connection. Keeps the platform quirks in one place; returns a disposer.
 *
 * iOS notes: 'orientationchange' fires before the new size is known, so the handler both releases
 * touches (the fingers are re-planted after rotating) and relayouts again when 'resize' / the
 * ResizeObserver report the final size. Safe-area insets also change on rotation and are re-read there.
 */
export interface LifecycleHandlers {
  /** Focus lost or page hidden: release every control and key. */
  release(): void;
  /** Device rotated: release touches and relayout. */
  orientation(): void;
  /** Viewport or layer size changed: relayout. */
  resize(): void;
  gamepadConnected(): void;
  gamepadDisconnected(): void;
}

export function watchLifecycle(win: Window, doc: Document, observed: Element, h: LifecycleHandlers): () => void {
  const onBlur = (): void => h.release();
  const onVisibility = (): void => { if (doc.hidden) h.release(); };
  const onResize = (): void => h.resize();
  const onOrientation = (): void => h.orientation();
  const onPadOn = (): void => h.gamepadConnected();
  const onPadOff = (): void => h.gamepadDisconnected();
  const orientation = win.screen?.orientation;

  win.addEventListener('blur', onBlur);
  doc.addEventListener('visibilitychange', onVisibility);
  win.addEventListener('resize', onResize);
  win.addEventListener('orientationchange', onOrientation);
  orientation?.addEventListener?.('change', onOrientation);
  win.addEventListener('gamepadconnected', onPadOn);
  win.addEventListener('gamepaddisconnected', onPadOff);
  const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(onResize) : null;
  ro?.observe(observed);

  return () => {
    win.removeEventListener('blur', onBlur);
    doc.removeEventListener('visibilitychange', onVisibility);
    win.removeEventListener('resize', onResize);
    win.removeEventListener('orientationchange', onOrientation);
    orientation?.removeEventListener?.('change', onOrientation);
    win.removeEventListener('gamepadconnected', onPadOn);
    win.removeEventListener('gamepaddisconnected', onPadOff);
    ro?.disconnect();
  };
}
