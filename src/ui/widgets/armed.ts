/**
 * Two-step confirmation for destructive buttons (restart run, quit, restore defaults): the first
 * press arms the button and changes its label; a second press within ARM_MS confirms. Leaving the
 * button (blur) or waiting disarms it. No modal dialog, so it stays fast on touch.
 */
const ARM_MS = 3000;

export interface ArmedButton {
  /** Return to the unarmed state (e.g. when the menu closes). */
  disarm(): void;
}

export function makeArmed(btn: HTMLButtonElement, label: string, armedLabel: string, onConfirm: () => void): ArmedButton {
  let armed = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const disarm = (): void => {
    armed = false;
    if (timer !== null) clearTimeout(timer);
    timer = null;
    btn.textContent = label;
    btn.classList.remove('hc-btn--armed');
  };
  btn.textContent = label;
  btn.addEventListener('click', () => {
    if (!armed) {
      armed = true;
      btn.textContent = armedLabel;
      btn.classList.add('hc-btn--armed');
      timer = setTimeout(disarm, ARM_MS);
      return;
    }
    disarm();
    onConfirm();
  });
  btn.addEventListener('blur', disarm);
  return { disarm };
}
