/**
 * Pause menu: Resume, Restart run, Settings | How to Play, Copy playtest report, Quit to title, plus
 * the Sandbox panel that summons any enemy defined in src/content/enemies.ts (read at runtime, so
 * new definitions appear without UI changes) with an Elite toggle. Restart and Quit need a second
 * press to confirm. Copy puts the running run's report (so far) on the clipboard.
 *
 * M2 (SPEC §7.2), mode 'dungeon' (Courtyard Spoils, expeditions): Resume · Inventory · Settings | How to Play ·
 * Copy playtest report · Abandon (armed). Restart, Quit and the Sandbox are hidden. The lab mode is unchanged.
 * Inc 2 (SPEC §7.2): in an expedition **Floor map** (`.hc-pause__map`) shares the Inventory row (`setFloorMap(true)`).
 */
import { ENEMIES } from '../../content/enemies';
import type { EnemyBehaviour } from '../../sim/types';
import { button, h, ornamentRule, uid } from '../dom';
import { makeArmed, type ArmedButton } from '../widgets/armed';
import { Switch } from '../widgets/Switch';
import { Screen } from './Screen';
import '../styles/pause.css';

export interface PauseActions {
  resume(): void;
  restart(): void;
  settings(): void;
  howTo(): void;
  quit(): void;
  spawn(defId: string, elite: boolean): void;
  /** Copy the current run's playtest report (called inside the tap; `btn` shows the feedback). */
  copyReport(btn: HTMLButtonElement): void;
  /** M2 dungeon mode: open the inventory. */
  inventory?(): void;
  /** M2 dungeon mode: Abandon (armed). */
  abandon?(): void;
  /** Inc 2 expedition: open the floor map. */
  floorMap?(): void;
}

export type PauseMode = 'lab' | 'dungeon';

const ROLE_NAMES: Readonly<Record<EnemyBehaviour, string>> = {
  swarmer: 'Swarmer',
  guardian: 'Guardian',
  caster: 'Caster',
  charger: 'Charger',
  summoner: 'Summoner',
  dummy: 'Target practice',
  boss_vigil: 'Boss', // Inc 3: the Ashen Vigil's behaviour (its own name, VIGIL_NAME, comes from the EnemyDef)
};

function prettyId(id: string): string {
  return id.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export class PauseScreen extends Screen {
  private readonly resumeBtn: HTMLButtonElement;
  private readonly copyBtn: HTMLButtonElement;
  private readonly armed: ArmedButton[] = [];
  private readonly grid: HTMLElement;
  private readonly log: HTMLElement;
  private readonly elite: Switch;
  private enemyKey = '';
  private summoned = 0;
  private modeValue: PauseMode = 'lab';
  private readonly labOnly: HTMLElement[] = [];
  private readonly dungeonOnly: HTMLElement[] = [];
  private readonly inventoryBtn: HTMLButtonElement;
  private readonly mapBtn: HTMLButtonElement;
  private readonly invRow: HTMLElement;
  private mapShown = false;
  private readonly sandboxEl: HTMLElement;

  constructor(private readonly actions: PauseActions) {
    super('pause', 'Paused');
    this.el.classList.add('hc-scrim');

    this.resumeBtn = button('hc-btn hc-btn--primary', 'Resume', () => this.actions.resume());
    this.copyBtn = button('hc-btn hc-pause__copy', 'Copy playtest report', () => this.actions.copyReport(this.copyBtn));
    const restart = h('button', { type: 'button', class: 'hc-btn' });
    const quit = h('button', { type: 'button', class: 'hc-btn' });
    this.armed.push(makeArmed(restart, 'Restart run', 'Confirm restart', () => this.actions.restart()));
    this.armed.push(makeArmed(quit, 'Quit to title', 'Confirm quit', () => this.actions.quit()));
    this.inventoryBtn = button('hc-btn hc-pause__inventory', 'Inventory', () => this.actions.inventory?.(), { hidden: true });
    const abandon = h('button', { type: 'button', class: 'hc-btn hc-pause__abandon', hidden: true });
    this.armed.push(makeArmed(abandon, 'Abandon run', 'Confirm abandon', () => this.actions.abandon?.()));
    this.mapBtn = button('hc-btn hc-pause__map', 'Floor map', () => this.actions.floorMap?.(), { hidden: true });
    this.invRow = h('div', { class: 'hc-pause__row hc-pause__invrow is-single', hidden: true }, [this.inventoryBtn, this.mapBtn]);
    this.labOnly.push(restart, quit);
    this.dungeonOnly.push(this.inventoryBtn, abandon);

    const menu = h('div', { class: 'hc-panel hc-grain hc-pause__menu' }, [
      h('h2', { class: 'hc-h2 hc-pause__title', id: this.titleId, text: 'Paused' }),
      ornamentRule('hc-pause__rule'),
      h('div', { class: 'hc-stack' }, [
        this.resumeBtn,
        restart,
        this.invRow,
        h('div', { class: 'hc-pause__row' }, [
          button('hc-btn', 'Settings', () => this.actions.settings()),
          button('hc-btn', 'How to Play', () => this.actions.howTo()),
        ]),
        this.copyBtn,
        quit,
        abandon,
      ]),
    ]);

    const eliteLabel = uid('hc-elite');
    this.elite = new Switch(eliteLabel, () => undefined, 'hc-sandbox__switch');
    this.grid = h('div', { class: 'hc-sandbox__grid' });
    this.log = h('p', { class: 'hc-sandbox__log', role: 'status', 'aria-live': 'polite' });
    const sandbox = h('div', { class: 'hc-panel hc-grain hc-pause__sandbox' }, [
      h('div', { class: 'hc-sandbox__head' }, [
        h('span', { class: 'hc-eyebrow', text: 'Sandbox' }),
        h('h3', { class: 'hc-h3', text: 'Summon a foe' }),
        h('p', { class: 'hc-note', text: 'It rises beside you when you resume.' }),
      ]),
      this.grid,
      h('div', { class: 'hc-sandbox__elite' }, [
        h('div', { class: 'hc-sandbox__elite-text' }, [
          h('span', { class: 'hc-sandbox__elite-label', id: eliteLabel, text: 'Elite' }),
          h('span', { class: 'hc-note', text: '+150% life, +60% damage, one modifier' }),
        ]),
        this.elite.el,
      ]),
      this.log,
    ]);

    this.sandboxEl = sandbox;
    this.el.appendChild(h('div', { class: 'hc-pause' }, [menu, sandbox]));
    this.refreshEnemies();
  }

  /** 'lab' (M1, unchanged) or 'dungeon' (M2: Inventory and Abandon; no Restart, Quit or Sandbox). */
  setMode(mode: PauseMode): void {
    if (mode === this.modeValue) return;
    this.modeValue = mode;
    const dungeon = mode === 'dungeon';
    for (const el of this.labOnly) el.hidden = dungeon;
    for (const el of this.dungeonOnly) el.hidden = !dungeon;
    this.sandboxEl.hidden = dungeon;
    this.el.classList.toggle('is-dungeon', dungeon);
    this.invRow.hidden = !dungeon;
    this.applyMap();
    for (const a of this.armed) a.disarm();
  }

  /** Inc 2: show Floor map (an expedition in dungeon mode). */
  setFloorMap(on: boolean): void {
    this.mapShown = on;
    this.applyMap();
  }

  private applyMap(): void {
    const on = this.mapShown && this.modeValue === 'dungeon';
    this.mapBtn.hidden = !on;
    this.invRow.classList.toggle('is-single', !on);
  }

  get mode(): PauseMode { return this.modeValue; }

  /** Rebuild the enemy buttons if the content set changed (definitions are read at runtime). */
  refreshEnemies(): void {
    const ids = Object.keys(ENEMIES);
    const key = ids.join('|');
    if (key === this.enemyKey && this.grid.childElementCount > 0) return;
    this.enemyKey = key;
    this.grid.replaceChildren();
    if (ids.length === 0) {
      this.grid.appendChild(h('p', { class: 'hc-note hc-sandbox__empty', text: 'No enemy definitions are loaded in this build.' }));
      return;
    }
    for (const id of ids) {
      const def = ENEMIES[id];
      const name = def?.name || prettyId(id);
      const role = def ? ROLE_NAMES[def.behaviour] ?? prettyId(def.behaviour) : '';
      const b = button('hc-btn hc-sandbox__foe', '', () => this.summon(id, name), { 'data-enemy': id });
      b.replaceChildren(h('span', { class: 'hc-sandbox__name', text: name }), role ? h('span', { class: 'hc-sandbox__role', text: role }) : '');
      this.grid.appendChild(b);
    }
  }

  initialFocus(): HTMLElement | null { return this.resumeBtn; }

  back(): void { this.actions.resume(); }

  protected override onOpen(): void {
    this.refreshEnemies();
    this.summoned = 0;
    this.log.textContent = '';
  }

  protected override onClose(): void {
    for (const a of this.armed) a.disarm();
  }

  private summon(id: string, name: string): void {
    const elite = this.elite.checked;
    this.actions.spawn(id, elite);
    this.summoned++;
    this.log.textContent = `${elite ? 'Elite ' : ''}${name} summoned${this.summoned > 1 ? ` (${this.summoned} this pause)` : ''}.`;
  }
}
