/**
 * Build identity for the title screen, Settings and playtest reports.
 *
 * `__BUILD_ID__` is injected by vite.config.ts (define): "<short git hash>[+] · YYYY-MM-DD HH:MM UTC",
 * where "+" marks uncommitted changes to tracked files and "dev" replaces the hash when git was not
 * available at build time. Anything that runs without the define (another bundler, a raw import)
 * reports "dev". Declared in src/env.d.ts.
 */

/** The injected build id, or 'dev'. */
export function buildId(): string {
  return typeof __BUILD_ID__ === 'string' && __BUILD_ID__.length > 0 ? __BUILD_ID__ : 'dev';
}

/** "Build <id>" for display. */
export function buildLabel(): string {
  return `Build ${buildId()}`;
}
