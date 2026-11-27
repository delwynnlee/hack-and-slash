/**
 * Hollow Covenant entry point.
 *
 * The #boot splash in index.html is the loading veil: it stays up while the renderer initialises
 * the GPU and bakes its textures, and the UI fades it out when the title screen opens. If start-up
 * fails (no WebGL), the veil explains why instead of leaving a blank page.
 *
 * `window.__hc` exposes the running game for automated smoke tests (scripts/smoke.mjs).
 */
import './style.css';
import { Game, type GameRoots } from './app/Game';
import { applyWaitingUpdate, registerServiceWorker } from './app/platform';
import type { World } from './sim/world';

export interface HcDebugApi {
  readonly game: Game;
  /** The world of the current run, or null on the title screen. */
  readonly world: World | null;
}

declare global {
  interface Window { __hc?: HcDebugApi }
}

function root(id: string): HTMLElement {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing #${id} in index.html`);
  return el;
}

function showStartupError(err: unknown): void {
  console.error('[hc] start-up failed', err);
  const boot = document.getElementById('boot');
  if (!boot) return;
  const msg = document.createElement('p');
  msg.className = 'hc-boot-error';
  msg.setAttribute('role', 'alert');
  msg.textContent = 'Hollow Covenant could not start: this browser did not provide WebGL graphics. '
    + 'Close other tabs or restart the browser, then reload the page.';
  boot.appendChild(msg);
  boot.removeAttribute('aria-hidden');
}

async function start(): Promise<void> {
  // A service-worker update downloaded during an earlier session is applied now, before the game
  // loads any lazily imported file: the page reloads once into the new build (the veil stays up).
  if (await applyWaitingUpdate()) return;
  const roots: GameRoots = { game: root('game'), controls: root('controls'), hud: root('hud'), ui: root('ui') };
  const game = await Game.create(roots);
  window.__hc = {
    game,
    get world() { return game.currentWorld; },
  };
  registerServiceWorker();
}

start().catch(showStartupError);
