/**
 * SIM_PATCH support: override enemy-definition numbers for one harness run, e.g.
 * `{"husk.maxPoise": 40, "grave_knight.tuning.bashDamage": 12}`. Must run before any enemy is
 * created (enemy attack specs are cached on first use). Returns "path: before → after" lines.
 */
import { ENEMIES } from '../../src/content/enemies';

export function applyPatch(patch: Record<string, number>): string[] {
  const lines: string[] = [];
  for (const [path, value] of Object.entries(patch)) {
    const parts = path.split('.');
    let obj: Record<string, unknown> = ENEMIES as unknown as Record<string, unknown>;
    for (let i = 0; i < parts.length - 1; i++) {
      const next = obj[parts[i]];
      if (typeof next !== 'object' || next === null) throw new Error(`SIM_PATCH: unknown path ${path}`);
      obj = next as Record<string, unknown>;
    }
    const key = parts[parts.length - 1];
    if (typeof obj[key] !== 'number') throw new Error(`SIM_PATCH: ${path} is not a number`);
    lines.push(`${path}: ${obj[key] as number} → ${value}`);
    obj[key] = value;
  }
  return lines;
}
