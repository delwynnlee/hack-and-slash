/**
 * Preview `?scene=icons` (dev only): every base family's procedural icon (ProceduralIcons, the per-key fallback
 * and the single-file build's only icons) beside its generated tier-I PNG (ManifestIcons), each drawn the way the
 * UI will: the shared bitmap drawImage()d into the cell's own 120 × 120 canvas, shown at 40 pt. The frame around
 * each cell imitates the UI's CSS rarity frame (colour + shape) only so the art can be judged in context.
 * Query: rarity=<common|magic|rare|legendary|mythic> (frame colour), tier=1|2|3 (procedural tier).
 */
import type { ItemIconRequest } from '../../app/contracts';
import { BASES } from '../../content/items/bases';
import type { Rarity } from '../../sim/types';
import { ManifestIcons } from '../icons/ManifestIcons';
import { ProceduralIcons } from '../icons/ProceduralIcons';
import { cssHex, RARITY_STYLE } from '../loot/style';

export async function showIconGallery(q: URLSearchParams): Promise<void> {
  const rarity = (q.get('rarity') as Rarity | null) ?? 'common';
  const tier = Number(q.get('tier') ?? 1) as 1 | 2 | 3;
  const color = cssHex(RARITY_STYLE[rarity]?.color ?? 0xc8c2b4);
  document.body.style.overflow = 'auto';
  const stage = document.getElementById('stage') as HTMLElement;
  stage.style.position = 'static';
  const hud = document.getElementById('hud') as HTMLElement;
  hud.style.position = 'static';
  hud.textContent = `icons · procedural (left, tier ${tier}, placeholder) | generated PNG (right, tier I) · frame = ${rarity} (CSS imitation)`;
  const grid = document.createElement('div');
  grid.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fill,minmax(112px,1fr));gap:6px;padding:8px;font:10px Georgia,serif;color:#cfc4a8';
  stage.appendChild(grid);
  const proc = new ProceduralIcons();
  const man = new ManifestIcons(new ProceduralIcons());
  const cells = new Map<string, { a: HTMLCanvasElement; b: HTMLCanvasElement; req: ItemIconRequest }>();
  const draw = (c: HTMLCanvasElement, src: CanvasImageSource | null): void => {
    const ctx = c.getContext('2d') as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, 120, 120);
    if (src) ctx.drawImage(src, 0, 0, 120, 120);
  };
  const t0 = performance.now();
  for (const b of BASES) {
    const req: ItemIconRequest = { baseId: b.id, baseTier: tier, category: b.category, grain: b.grain, rarity };
    const cell = document.createElement('div');
    cell.style.cssText = 'display:flex;flex-direction:column;align-items:center;gap:2px';
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;gap:4px';
    const mkCanvas = (): HTMLCanvasElement => {
      const c = document.createElement('canvas');
      c.width = 120; c.height = 120;
      c.style.cssText = `width:40pt;height:40pt;border:2px solid ${color};border-radius:3px;background:#141113;box-shadow:inset 0 0 6px rgba(0,0,0,0.8)`;
      return c;
    };
    const a = mkCanvas(), bb = mkCanvas();
    row.append(a, bb);
    const label = document.createElement('div');
    label.textContent = `${b.doc}. ${b.names[0]}`;
    cell.append(row, label);
    grid.appendChild(cell);
    draw(a, proc.paintSync(req));
    cells.set(man.keyOf({ ...req, baseTier: 1 }), { a, b: bb, req: { ...req, baseTier: 1 } });
  }
  const paintMs = performance.now() - t0;
  man.onReady = (key) => { const c = cells.get(key); if (c) draw(c.b, man.icon(c.req)); };
  man.warm([...cells.values()].map((c) => c.req), 'now');
  const wait = (): Promise<void> => new Promise((r) => setTimeout(r, 30));
  for (let i = 0; i < 200 && man.pending > 0; i++) { man.slice(4, 'menu'); await wait(); }
  hud.textContent += ` · procedural paint ${paintMs.toFixed(0)} ms for ${BASES.length} (max ${proc.stats.maxMs.toFixed(1)} ms) · PNGs ${man.stats.loaded} loaded / ${man.stats.failed} failed`;
  (window as unknown as { __hcPreview?: { ready: boolean } }).__hcPreview = { ready: true } as never;
}
