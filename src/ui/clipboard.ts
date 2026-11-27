/**
 * Copy text to the clipboard from a tap.
 *
 * Call copyText() synchronously inside the click handler: iOS Safari (and the Home-Screen app) only
 * allows navigator.clipboard.writeText during a user gesture, so nothing may be awaited before it.
 * Where the async Clipboard API is missing (insecure context, old WebKit) the legacy path selects a
 * hidden textarea and runs execCommand('copy'), still inside the gesture. The promise resolves false
 * when neither worked; the caller then shows the text in a selectable box (ReportScreen) instead.
 */

export function copyText(text: string, win: Window = window): Promise<boolean> {
  const clip = win.navigator?.clipboard;
  if (clip && typeof clip.writeText === 'function' && win.isSecureContext !== false) {
    try {
      return clip.writeText(text).then(() => true, () => legacyCopy(text, win));
    } catch {
      return Promise.resolve(legacyCopy(text, win));
    }
  }
  return Promise.resolve(legacyCopy(text, win));
}

/** execCommand('copy') through an off-screen textarea; false when the browser refused. */
export function legacyCopy(text: string, win: Window = window): boolean {
  const doc = win.document;
  if (!doc?.body || typeof doc.execCommand !== 'function') return false;
  const ta = doc.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0;-webkit-user-select:text;user-select:text';
  doc.body.appendChild(ta);
  const prev = doc.activeElement as HTMLElement | null;
  let ok = false;
  try {
    ta.focus({ preventScroll: true });
    ta.select();
    ta.setSelectionRange(0, text.length);
    ok = doc.execCommand('copy');
  } catch {
    ok = false;
  }
  ta.remove();
  prev?.focus?.({ preventScroll: true });
  return ok;
}

/**
 * Briefly replace a button's label (e.g. "Copied") and restore it. Repeated calls restart the timer;
 * the label shown before the first call is the one restored.
 */
export function flashLabel(btn: HTMLButtonElement, text: string, ms = 1800): void {
  const el = btn as HTMLButtonElement & { __hcLabel?: string; __hcTimer?: ReturnType<typeof setTimeout> };
  if (el.__hcLabel === undefined) el.__hcLabel = btn.textContent ?? '';
  if (el.__hcTimer !== undefined) clearTimeout(el.__hcTimer);
  btn.textContent = text;
  btn.classList.add('is-flashed');
  el.__hcTimer = setTimeout(() => {
    btn.textContent = el.__hcLabel ?? '';
    btn.classList.remove('is-flashed');
    el.__hcLabel = undefined;
    el.__hcTimer = undefined;
  }, ms);
}
