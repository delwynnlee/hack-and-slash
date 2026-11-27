/**
 * SIM_PATCH support: override balance numbers for one harness run without editing code. Must run
 * before any enemy or player is created (enemy attack specs are cached on first use). Keys:
 *   - enemy definitions: `{"husk.maxPoise": 40, "grave_knight.tuning.bashDamage": 12}`;
 *   - tier stat rows (FINAL value as the spec table lists it for flat stats, the fraction for
 *     increased ones): `{"tier.risen.maxLife": 300, "tier.risen.armor": 120, "tier.ascendant.moveSpeed": 0.2}`;
 *   - tier delivery: `{"delivery.ascendant.nearest": 4, "delivery.risen.spread": 0.6}`;
 *   - elite package: `{"elite.damageMore": 0.5}`.
 * Returns "path: before → after" lines.
 */
import { ENEMIES } from '../../src/content/enemies';
import { TIER_DELIVERY } from '../../src/sim/arena/waves';
import { ELITE_TUNING } from '../../src/sim/enemies/elites';
import { REVENANT_BASE_STATS } from '../../src/sim/player/constants';
import { TIER_PACKAGES } from '../../src/sim/player/tiers';
import type { PowerTierId, StatId, StatModifier } from '../../src/sim/types';

function setPath(root: Record<string, unknown>, parts: string[], value: number, label: string): string {
  let obj = root;
  for (let i = 0; i < parts.length - 1; i++) {
    const next = obj[parts[i]];
    if (typeof next !== 'object' || next === null) throw new Error(`SIM_PATCH: unknown path ${label}`);
    obj = next as Record<string, unknown>;
  }
  const key = parts[parts.length - 1];
  if (typeof obj[key] !== 'number') throw new Error(`SIM_PATCH: ${label} is not a number`);
  const line = `${label}: ${obj[key] as number} → ${value}`;
  obj[key] = value;
  return line;
}

function patchTier(tier: PowerTierId, stat: StatId, value: number, label: string): string {
  const mods = TIER_PACKAGES[tier] as Omit<StatModifier, 'source'>[] | undefined;
  if (!mods) throw new Error(`SIM_PATCH: unknown tier in ${label}`);
  const base = REVENANT_BASE_STATS[stat] ?? 0;
  const m = mods.find((x) => x.stat === stat);
  if (m && m.kind !== 'flat') {
    const line = `${label}: ${m.value} → ${value}`;
    m.value = value;
    return line;
  }
  const before = base + (m ? m.value : 0);
  if (m) m.value = value - base;
  else mods.push({ stat, kind: 'flat', value: value - base });
  return `${label}: ${before} → ${value}`;
}

export function applyPatch(patch: Record<string, number>): string[] {
  const lines: string[] = [];
  for (const [path, value] of Object.entries(patch)) {
    const parts = path.split('.');
    if (parts[0] === 'tier' && parts.length === 3) lines.push(patchTier(parts[1] as PowerTierId, parts[2] as StatId, value, path));
    else if (parts[0] === 'delivery') lines.push(setPath(TIER_DELIVERY as unknown as Record<string, unknown>, parts.slice(1), value, path));
    else if (parts[0] === 'elite') lines.push(setPath(ELITE_TUNING as unknown as Record<string, unknown>, parts.slice(1), value, path));
    else lines.push(setPath(ENEMIES as unknown as Record<string, unknown>, parts, value, path));
  }
  return lines;
}
