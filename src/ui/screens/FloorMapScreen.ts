/**
 * Floor map (SPEC §7.2; Inc 2; pause menu → Floor map, expeditions only; read-only). The floor name and Descent, one box
 * per room the hero has visited or seen through a door, at its grid cell (cleared filled, the current room outlined),
 * door markers on seen rooms, the stairs / Vigil gate once seen, the secret only once revealed, and a rarity dot for
 * Rare+ loot left in a room. No route drawing. The model and the "seen" rule are the pure `ui/expedition/floormap.ts`
 * (R22, tests/ui-floormap.test.ts); the geometry is `ui/expedition/layout.ts floorMapLayout` (✕ in the thumb column).
 *
 * Selectors: .hc-screen--floorMap, .hc-floormap__close, .hc-floormap__room[data-room][data-state], .hc-floormap__door.
 */
import { button, h } from '../dom';
import { place, readSafe, tapMetrics } from '../expedition/dom';
import { fitGrid, floorMapModel, type FloorMapModel } from '../expedition/floormap';
import { floorMapLayout, type FloorMapLayout } from '../expedition/layout';
import type { FloorMapInput, UiMetric } from '../types';
import { Screen } from './Screen';
import '../styles/inventory.css';
import '../styles/expedition.css';

export interface FloorMapHost {
  leftHanded(): boolean;
  /** ✕ / Escape: back to the pause menu. */
  close(): void;
  metric(ev: UiMetric): void;
}

const GLYPH: Readonly<Record<string, string>> = {
  elite: '☠', treasure: '▣', stairs: '≡', font: '♨', gate: '⛩', boss: '♛', secret: '✦', unknown: '?',
};

export class FloorMapScreen extends Screen {
  private readonly root: HTMLElement;
  private readonly safeProbe: HTMLElement;
  private readonly title: HTMLElement;
  private readonly closeBtn: HTMLButtonElement;
  private readonly map: HTMLElement;
  private readonly legend: HTMLElement;
  private layout: FloorMapLayout | null = null;
  private layoutKey = '';
  private model: FloorMapModel | null = null;

  constructor(private readonly host: FloorMapHost, private readonly win: Window | null) {
    super('floorMap', 'Floor map');
    this.el.classList.add('hc-scrim', 'hc-xp-screen');
    this.safeProbe = h('div', { class: 'hc-xp__safe', 'aria-hidden': 'true' });
    this.title = h('div', { class: 'hc-floormap__title', id: this.titleId });
    this.closeBtn = button('hc-btn hc-floormap__close', '✕', () => this.host.close(), { 'data-m': 'close', 'aria-label': 'Close the floor map' });
    this.map = h('div', { class: 'hc-floormap__map', role: 'img' });
    this.legend = h('div', { class: 'hc-floormap__legend', 'aria-hidden': 'true' });
    this.root = h('div', { class: 'hc-xp' }, [this.safeProbe, this.title, this.map, this.closeBtn]);
    this.el.appendChild(this.root);
    tapMetrics(this.root, 'floorMap', () => this.layout?.thumb ?? null, (ev) => this.host.metric(ev));
    win?.addEventListener('resize', this.onResize);
  }

  /** Prepare before opening (null input: "No map here"). */
  show(input: FloorMapInput | null): void {
    this.model = input ? floorMapModel(input) : null;
    this.applyLayout(true);
    this.render();
  }

  get currentModel(): FloorMapModel | null { return this.model; }
  get currentLayout(): FloorMapLayout | null { return this.layout; }

  initialFocus(): HTMLElement | null { return this.closeBtn; }

  back(): void { this.host.close(); }

  destroy(): void { this.win?.removeEventListener('resize', this.onResize); }

  protected override onOpen(): void { if (this.applyLayout(false)) this.render(); }

  private readonly onResize = (): void => { if (this.isOpen && this.applyLayout(false)) this.render(); };

  private applyLayout(force: boolean): boolean {
    const w = this.el.clientWidth || this.win?.innerWidth || 0;
    const hgt = this.el.clientHeight || this.win?.innerHeight || 0;
    const safe = readSafe(this.win, this.safeProbe);
    const left = this.host.leftHanded();
    const key = `${w}|${hgt}|${safe.top}|${safe.right}|${safe.bottom}|${safe.left}|${left}`;
    if (!force && key === this.layoutKey) return false;
    this.layoutKey = key;
    const l = floorMapLayout({ width: w, height: hgt, safe, leftHanded: left });
    this.layout = l;
    this.el.classList.toggle('is-lh', left);
    place(this.title, l.title);
    place(this.closeBtn, l.close);
    place(this.map, l.map);
    return true;
  }

  private render(): void {
    const m = this.model, l = this.layout;
    if (!m || !l) {
      this.title.replaceChildren(h('p', { class: 'hc-floormap__name', text: 'Floor map' }));
      this.map.replaceChildren(h('p', { class: 'hc-floormap__empty', text: 'No map here.' }));
      return;
    }
    this.title.replaceChildren(h('p', { class: 'hc-floormap__name', text: m.title }), h('p', { class: 'hc-floormap__sub', text: m.sub }));
    this.map.setAttribute('aria-label', `${m.title}: ${m.rooms.map((r) => r.label).join('; ')}`);
    const legendH = 18;
    const fit = fitGrid(m.cellsW, m.cellsH, l.map.w, Math.max(0, l.map.h - legendH));
    const gap = Math.max(4, Math.round(fit.cell * 0.12));
    const kids: HTMLElement[] = [];
    for (const r of m.rooms) {
      const el = h('div', {
        class: `hc-floormap__room is-${r.state}${r.secret ? ' is-secret' : ''}`, 'data-room': r.id, 'data-state': r.state, 'data-marker': r.marker ?? null,
      }, [
        r.marker ? h('span', { class: 'hc-floormap__mark', text: GLYPH[r.marker] ?? '?' }) : null,
        r.dot ? h('i', { class: 'hc-floormap__dot', 'data-r': r.dot }) : null,
      ]);
      el.style.left = `${fit.ox + r.x * fit.cell + gap / 2}px`;
      el.style.top = `${fit.oy + r.y * fit.cell + gap / 2}px`;
      el.style.width = `${r.w * fit.cell - gap}px`;
      el.style.height = `${r.h * fit.cell - gap}px`;
      kids.push(el);
    }
    for (const d of m.doors) {
      const el = h('i', { class: `hc-floormap__door${d.kind === 'secretLink' ? ' is-link' : ''}${d.vertical ? ' is-v' : ''}`, 'data-edge': d.id });
      const len = Math.max(6, Math.round(fit.cell * 0.16)), thick = Math.max(4, Math.min(6, gap));
      const w = d.vertical ? thick : len, hh = d.vertical ? len : thick;
      el.style.left = `${fit.ox + d.x * fit.cell - w / 2}px`;
      el.style.top = `${fit.oy + d.y * fit.cell - hh / 2}px`;
      el.style.width = `${w}px`;
      el.style.height = `${hh}px`;
      kids.push(el);
    }
    this.legend.replaceChildren(...m.legend.map((g) => h('span', { class: 'hc-floormap__lg' }, [
      g.marker === 'dot' ? h('i', { class: 'hc-floormap__dot is-inline', 'data-r': 'rare' }) : h('b', { text: GLYPH[g.marker] ?? '?' }), ` ${g.text}`,
    ])));
    this.legend.style.left = '0px';
    this.legend.style.bottom = '0px';
    kids.push(this.legend);
    this.map.replaceChildren(...kids);
  }
}
