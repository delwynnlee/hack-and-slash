/**
 * Results screen: verdict (Victory / Fallen) with the tier and wave reached, a gold "New record" seal
 * when a personal record was set, the run statistics table, the standing personal best for the tier,
 * Retry / Change tier / Title, and "Copy playtest report" (the finished run's device report).
 *
 * M2 courtyard runs (`RunSummary.kind === 'courtyard'`, SPEC §7.11): the run statistics and spoils (time,
 * encounters cleared, kills, damage dealt / taken, items by rarity, currency, best find, XP and levels gained) on the
 * far side, and in the thumb column the optional 3-tap prompt (best find · excitement 1–5 · Again / Rest, the real
 * navigation buttons; ui/results/prompt.ts) plus Copy playtest report. The lab results are unchanged.
 *
 * Inc 2 expeditions (`kind === 'expedition'`, SPEC §7.11, R21) use the same card and prompt with their own rows
 * (`expeditionRows`: time, depth, encounters, foes, damage, items by rarity, currency, best find, XP) and words
 * (`expeditionText`: the sealed Vigil gate, the Descent unlocked, an abandoned expedition); Again = a new expedition into
 * the same Descent, Rest = the Chapel (the UiManager routes both).
 * Inc 3 (SPEC §6.12 "Rewards", §7.11): a Vigil victory (`expedition.end === 'victory'`) is titled "The Ashen Vigil is
 * broken" (VIGIL_BROKEN_TEXT) with the best find; the saved best find (`spoils.bestFindUid`, ExpeditionStats) is shown —
 * and offered in the prompt — even when it was found before a Rest / Continue and so is not among this session's spoils:
 * it is resolved from the profile (`savedBestFind`). A named best find shows its name with the flame crest / broken halo.
 *
 * The courtyard card fits the iPhone safe area without scrolling (owner report after Inc 1: on a Dynamic Island phone,
 * 874 × 402 with 62 pt side and 21 pt bottom insets, the long best-find name squeezed the table's label column so four
 * labels wrapped and the last row ran under the card's bottom edge). Each row is its own flex line: the label never
 * wraps, a multi-part value (items by rarity, currency, XP) wraps between its parts, and the best find wraps to at
 * most two lines (clamped only past two; a one-line ellipsis cut the owner's own 239 pt find on the device). The list
 * scrolls inside the card only as a safety net. Checked by tests/ui-results-fit.test.ts, `__hcUi.resultsCheck()` in
 * ui-preview.html and the smoke's spoils pass.
 */
import { VIGIL_BROKEN_TEXT } from '../../content/dungeons/ossuary/boss';
import type { LabRecords } from '../../persist/records';
import { itemTitle } from '../../sim/items/describe';
import type { ItemInstance } from '../../sim/items/types';
import type { PowerTierId, Rarity } from '../../sim/types';
import { button, h, ornamentRule } from '../dom';
import { formatDuration, formatInt, plural } from '../format';
import { categoryOf, silhouetteOf } from '../items/grid';
import { IconHub, makeIconTarget, type IconTarget } from '../items/icons';
import { RARITY_SHAPE } from '../items/tooltip';
import { bestCandidates, countByRarity, ResultsPrompt, type SpoilItem } from '../results/prompt';
import { CURRENCY_NAMES } from '../hud/toastQueue';
import { tierInfo } from '../tiers';
import type { PromptAnswer, RunSummary } from '../types';
import { Screen } from './Screen';
import '../styles/results.css';

export interface ResultsActions {
  retry(tier: PowerTierId): void;
  changeTier(): void;
  title(): void;
  /** Copy the finished run's playtest report (called inside the tap; `btn` shows the feedback). */
  copyReport(btn: HTMLButtonElement): void;
  /** M2: Again (a new courtyard run, or a new expedition into the Descent just finished, R21). */
  again?(): void;
  /** M2: Rest (the Chapel with the Forge highlighted after an expedition, and after a courtyard run while `ossuary` is on; else the title). */
  rest?(): void;
  /** M2: the prompt's answer, once per results screen (SPEC §7.11). */
  prompt?(a: PromptAnswer): void;
  /** M2: the ItemInstance of a spoils uid (icons), or null. */
  resolveItem?(uid: string): ItemInstance | null;
  /** M2: whether controls go on the left (thumb column mirrored). */
  leftHanded?(): boolean;
}

/**
 * Courtyard results: encounters cleared and the encounter the run ended in. A death after a clear (between
 * encounters, or at the reliquary after all six) counts that clear, and names the encounter as the defeat banner
 * does (min(total, cleared + 1); fix 2, QA LIFE-1). Summaries without `encountersCleared` fall back to `wave - 1`.
 */
export function courtyardEncounters(s: RunSummary): { cleared: number; at: number } {
  const cleared = s.outcome === 'victory' ? s.totalWaves : (s.encountersCleared ?? Math.max(0, s.wave - 1));
  return { cleared, at: Math.min(s.totalWaves, cleared + 1) };
}

const RARITY_WORD: Readonly<Record<string, string>> = { common: 'Common', magic: 'Magic', rare: 'Rare', legendary: 'Legendary', mythic: 'Mythic', set: 'Set' };
/** Rarity order of the "Items found" parts (countByRarity's, the stairs summary's). */
const RARITY_ROWS: readonly Rarity[] = ['common', 'magic', 'rare', 'legendary', 'mythic', 'set'];

/**
 * One row of the courtyard results card. `kind`: 'stat' one short value; 'list' parts separated by a dot, wrapping
 * between parts; 'rarity' item counts by rarity with their shapes (colour is never alone), wrapping between parts;
 * 'find' the best find's name, at most two lines.
 */
export interface CourtyardRow {
  label: string;
  kind: 'stat' | 'list' | 'rarity' | 'find';
  parts: { text: string; rarity?: Rarity }[];
}

/** The courtyard results rows in SPEC §7.11 order (pure: tests and the fit checks use it). */
export function courtyardRows(s: RunSummary): CourtyardRow[] {
  const sp = s.spoils;
  const one = (label: string, text: string): CourtyardRow => ({ label, kind: 'stat', parts: [{ text }] });
  const { cleared } = courtyardEncounters(s);
  const rows: CourtyardRow[] = [
    one('Time', formatDuration(s.timeSec)),
    one('Encounters cleared', `${cleared} of ${s.totalWaves}`),
    one('Foes slain', formatInt(s.kills)),
    one('Damage dealt', formatInt(s.damageDealt)),
    one('Damage taken', formatInt(s.damageTaken)),
  ];
  const byR = countByRarity(sp);
  rows.push(byR.length > 0
    ? { label: 'Items found', kind: 'rarity', parts: byR.map((r) => ({ text: `${r.count} ${RARITY_WORD[r.rarity]}`, rarity: r.rarity })) }
    : one('Items found', 'None'));
  const cur = sp ? (Object.keys(sp.currency) as (keyof typeof CURRENCY_NAMES)[]).filter((k) => (sp.currency[k] ?? 0) > 0) : [];
  if (sp && cur.length > 0) rows.push({ label: 'Currency', kind: 'list', parts: cur.map((k) => ({ text: `+${formatInt(sp.currency[k] ?? 0)} ${CURRENCY_NAMES[k]}` })) });
  const best = sp?.bestFindUid ? sp.items.find((i) => i.uid === sp.bestFindUid) : undefined;
  if (best) rows.push({ label: 'Best find', kind: 'find', parts: [{ text: best.name, rarity: best.rarity }] });
  const xp = [{ text: `+${formatInt(sp?.xp ?? 0)} XP` }];
  if (sp && sp.levelsGained > 0) xp.push({ text: `${plural(sp.levelsGained, 'level')} gained` });
  rows.push({ label: 'Experience', kind: 'list', parts: xp });
  return rows;
}

/** Resolves a uid to the profile's item (UiManager → the ProfileView), or null. */
export type ItemResolver = (uid: string) => ItemInstance | null;

/**
 * Inc 3 (SPEC §7.11): an expedition's saved best find (`spoils.bestFindUid`, the ExpeditionStats best) when this session's
 * spoils do not list it (found before a Rest / Continue): its title and rarity from the profile, else null. Null too when
 * the spoils already list it or nothing is saved.
 */
export function savedBestFind(s: RunSummary, resolve?: ItemResolver | null): SpoilItem | null {
  const sp = s.spoils;
  const uid = sp?.bestFindUid;
  if (!sp || !uid || sp.items.some((i) => i.uid === uid)) return null;
  let item: ItemInstance | null = null;
  try { item = resolve?.(uid) ?? null; } catch { item = null; }
  return item ? { uid, rarity: item.rarity, name: itemTitle(item), upgrade: false } : null;
}

/**
 * Inc 2: the expedition results rows (SPEC §7.11; 8 rows, one fewer than the courtyard's, so the card fits with the
 * sealed gate's two-line text): time, chambers · encounters cleared, foes, damage dealt · taken, items, currency, best
 * find, XP. The floor reached is in the heading / sub line. Inc 3: `resolve` finds the saved best find when this
 * session's spoils lack it (`savedBestFind`).
 */
export function expeditionRows(s: RunSummary, resolve?: ItemResolver | null): CourtyardRow[] {
  const x = s.expedition;
  const rows = courtyardRows(s).filter((r) => r.label !== 'Encounters cleared' && r.label !== 'Damage dealt' && r.label !== 'Damage taken');
  const cleared: CourtyardRow = {
    label: 'Cleared', kind: 'list',
    parts: [{ text: plural(x?.roomsCleared ?? 0, 'chamber') }, { text: plural(x?.encountersCleared ?? s.encountersCleared ?? 0, 'encounter') }],
  };
  const dmg: CourtyardRow = { label: 'Damage', kind: 'list', parts: [{ text: `${formatInt(s.damageDealt)} dealt` }, { text: `${formatInt(s.damageTaken)} taken` }] };
  // Items found: the whole expedition's counts (RunDoc stats, as the stairs summary does), not only this session's spoils.
  const byR = x?.itemsByRarity;
  const at = rows.findIndex((r) => r.label === 'Items found');
  if (byR && at >= 0) {
    const parts = RARITY_ROWS.filter((r) => (byR[r] ?? 0) > 0).map((r) => ({ text: `${formatInt(byR[r] ?? 0)} ${RARITY_WORD[r]}`, rarity: r }));
    rows[at] = parts.length > 0 ? { label: 'Items found', kind: 'rarity', parts } : { label: 'Items found', kind: 'stat', parts: [{ text: 'None' }] };
  }
  // Time, Foes slain, ... becomes Time, Cleared, Foes slain, Damage, ...
  rows.splice(1, 0, cleared);
  rows.splice(3, 0, dmg);
  const saved = savedBestFind(s, resolve);
  if (saved && !rows.some((r) => r.label === 'Best find')) {
    const xp = rows.findIndex((r) => r.label === 'Experience');
    rows.splice(xp >= 0 ? xp : rows.length, 0, { label: 'Best find', kind: 'find', parts: [{ text: saved.name, rarity: saved.rarity }] });
  }
  return rows;
}

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V'];

/** Inc 2: the expedition results card's eyebrow, heading and sub line. */
export function expeditionText(s: RunSummary): { eyebrow: string; heading: string; sub: string } {
  const x = s.expedition;
  const descent = x ? ROMAN[x.descent] ?? String(x.descent) : '';
  const eyebrow = `${x ? `Descent ${descent}` : 'Ossuary'}${s.areaLevel ? ` · Area ${s.areaLevel}` : ''}`;
  if (!x || x.end === 'abandoned') {
    return { eyebrow, heading: 'Expedition abandoned', sub: `Floor ${x?.floorReached ?? s.wave} of ${x?.floors ?? s.totalWaves}. Everything you carried is kept; what lay on the ground is lost.` };
  }
  const unlocked = x.unlockedDescent ? ` Descent ${ROMAN[x.unlockedDescent] ?? x.unlockedDescent} unlocked.` : '';
  if (x.end === 'victory') return { eyebrow, heading: VIGIL_BROKEN_TEXT, sub: `${formatDuration(s.timeSec)} below.${unlocked}` };
  return { eyebrow, heading: `Descent ${descent} complete`, sub: `${x.gateText ?? ''}${unlocked}`.trim() };
}

/** A row's DOM: <div class="hc-cy__row"><dt>label</dt><dd>parts</dd></div> (a <dl> row group; exported for tests). */
export function courtyardRowEl(r: CourtyardRow): HTMLElement {
  const v = h('dd', { class: `hc-cy__v hc-cy__v--${r.kind}` });
  if (r.kind === 'find') {
    const p = r.parts[0];
    if (p.rarity) v.dataset.r = p.rarity;
    v.append(h('i', { class: 'hc-shape', 'aria-hidden': 'true' }), p.text);
  } else {
    // Parts are unbreakable; the spaces between them are the only line-break opportunities.
    r.parts.forEach((p, i) => {
      if (i > 0) v.append(' ');
      v.append(p.rarity
        ? h('span', { class: 'hc-cy__part hc-cy__rc', 'data-r': p.rarity }, [h('i', { class: 'hc-shape', 'aria-hidden': 'true' }), p.text])
        : h('span', { class: 'hc-cy__part', text: p.text }));
    });
  }
  return h('div', { class: 'hc-cy__row', 'data-kind': r.kind }, [h('dt', { class: 'hc-cy__k', text: r.label }), v]);
}

interface FindTile { el: HTMLButtonElement; icon: IconTarget; name: HTMLElement; mark: HTMLElement; uid: string | null }

const STAT_ROWS: readonly { label: string; value: (s: RunSummary) => string }[] = [
  { label: 'Wave reached', value: (s) => `${formatInt(s.wave)} of ${formatInt(s.totalWaves)}` },
  { label: 'Time', value: (s) => formatDuration(s.timeSec) },
  { label: 'Foes slain', value: (s) => formatInt(s.kills) },
  { label: 'Damage dealt', value: (s) => formatInt(s.damageDealt) },
  { label: 'Damage taken', value: (s) => formatInt(s.damageTaken) },
  { label: 'Highest hit', value: (s) => formatInt(s.highestHit) },
  { label: 'Flasks drunk', value: (s) => formatInt(s.potionsUsed) },
  { label: 'Dodges', value: (s) => formatInt(s.dodges) },
];

export class ResultsScreen extends Screen {
  private readonly eyebrow: HTMLElement;
  private readonly heading: HTMLElement;
  private readonly sub: HTMLElement;
  private readonly seal: HTMLElement;
  private readonly values: HTMLElement[] = [];
  private readonly best: HTMLElement;
  private readonly retryBtn: HTMLButtonElement;
  private readonly copyBtn: HTMLButtonElement;
  private tier: PowerTierId = 'hollow';
  private readonly labEl: HTMLElement;
  // ── M2 courtyard results ──
  private readonly cyEl: HTMLElement;
  private readonly cyEyebrow: HTMLElement;
  private readonly cyHeading: HTMLElement;
  private readonly cySub: HTMLElement;
  private readonly cyList: HTMLElement;
  private readonly finds: FindTile[] = [];
  private readonly findRow: HTMLElement;
  private readonly findHint: HTMLElement;
  private readonly pips: HTMLButtonElement[] = [];
  private readonly againBtn: HTMLButtonElement;
  private readonly cyCopyBtn: HTMLButtonElement;
  private prompt: ResultsPrompt | null = null;
  private courtyard = false;

  constructor(private readonly actions: ResultsActions, private readonly icons: IconHub | null = null) {
    super('results', 'Run results');
    this.el.classList.add('hc-scrim');
    const doc = this.el.ownerDocument;

    this.eyebrow = h('span', { class: 'hc-eyebrow hc-results__eyebrow' });
    this.heading = h('h2', { class: 'hc-results__title', id: this.titleId });
    this.sub = h('p', { class: 'hc-results__sub' });
    this.seal = h('div', { class: 'hc-record', hidden: true }, [
      h('span', { class: 'hc-record__shine', 'aria-hidden': 'true' }),
      h('span', { class: 'hc-record__text', text: 'New record' }),
    ]);
    this.retryBtn = button('hc-btn hc-btn--primary', 'Retry', () => this.actions.retry(this.tier));
    this.copyBtn = button('hc-btn hc-btn--ghost hc-results__copy', 'Copy playtest report', () => this.actions.copyReport(this.copyBtn));

    const verdict = h('div', { class: 'hc-results__verdict' }, [
      this.eyebrow,
      this.heading,
      ornamentRule('hc-results__rule'),
      this.sub,
      this.seal,
      h('div', { class: 'hc-results__actions' }, [
        this.retryBtn,
        h('div', { class: 'hc-results__row' }, [
          button('hc-btn', 'Change tier', () => this.actions.changeTier()),
          button('hc-btn', 'Title', () => this.actions.title()),
        ]),
        this.copyBtn,
      ]),
    ]);

    const rows = STAT_ROWS.map((r) => {
      const v = h('td', { class: 'hc-stats__value' });
      this.values.push(v);
      return h('tr', {}, [h('th', { scope: 'row', class: 'hc-stats__label', text: r.label }), v]);
    });
    this.best = h('p', { class: 'hc-results__best' });
    const stats = h('div', { class: 'hc-panel hc-grain hc-results__stats' }, [
      h('table', { class: 'hc-stats' }, [h('caption', { class: 'hc-visually-hidden', text: 'Run statistics' }), h('tbody', {}, rows)]),
      this.best,
    ]);

    this.labEl = h('div', { class: 'hc-results' }, [verdict, stats]);

    // ───── M2 courtyard results ─────
    this.cyEyebrow = h('span', { class: 'hc-eyebrow hc-cy__eyebrow' });
    this.cyHeading = h('h2', { class: 'hc-cy__title' });
    this.cySub = h('p', { class: 'hc-cy__sub' });
    this.cyList = h('dl', { class: 'hc-cy__list', 'aria-label': 'Run statistics and spoils' });
    const cyStats = h('div', { class: 'hc-panel hc-grain hc-cy__stats' }, [this.cyEyebrow, this.cyHeading, this.cySub, this.cyList]);
    this.findHint = h('p', { class: 'hc-cy__q', text: 'Best find? (optional)' });
    this.findRow = h('div', { class: 'hc-cy__finds' });
    for (let i = 0; i < 3; i++) {
      const el = button('hc-btn hc-cy__find', '', () => this.pickFind(i), { 'aria-pressed': 'false' });
      const art = h('span', { class: 'hc-cy__art' }, [h('i', { class: 'hc-sil', 'aria-hidden': 'true' })]);
      const icon = makeIconTarget(doc, art, 'hc-ic');
      const name = h('span', { class: 'hc-cy__name' });
      const mark = h('span', { class: 'hc-cy__mark' });
      el.append(art, h('span', { class: 'hc-cy__label' }, [name, mark]));
      this.findRow.appendChild(el);
      this.finds.push({ el, icon, name, mark, uid: null });
    }
    const pipRow = h('div', { class: 'hc-cy__pips', role: 'group', 'aria-label': 'Excitement, 1 to 5' });
    for (let n = 1; n <= 5; n++) {
      const b = button('hc-btn hc-cy__pip', String(n), () => this.pickPip(n), { 'aria-pressed': 'false', 'aria-label': `Excitement ${n} of 5` });
      pipRow.appendChild(b);
      this.pips.push(b);
    }
    this.againBtn = button('hc-btn hc-btn--primary hc-cy__again', 'Again', () => this.navigate(true));
    const restBtn = button('hc-btn hc-cy__rest', 'Rest', () => this.navigate(false));
    this.cyCopyBtn = button('hc-btn hc-btn--ghost hc-cy__copy', 'Copy playtest report', () => this.actions.copyReport(this.cyCopyBtn));
    const thumb = h('div', { class: 'hc-cy__thumb' }, [
      h('div', { class: 'hc-cy__prompt' }, [
        this.findHint, this.findRow,
        h('p', { class: 'hc-cy__q', text: 'How exciting was it? 1 flat · 5 thrilling' }),
        pipRow,
      ]),
      h('div', { class: 'hc-cy__nav' }, [this.againBtn, restBtn]),
      this.cyCopyBtn,
    ]);
    this.cyEl = h('div', { class: 'hc-cy', hidden: true }, [cyStats, thumb]);

    this.el.append(this.labEl, this.cyEl);
  }

  show(s: RunSummary, records: LabRecords | null): void {
    this.courtyard = s.kind === 'courtyard' || s.kind === 'expedition';
    this.labEl.hidden = this.courtyard;
    this.cyEl.hidden = !this.courtyard;
    this.el.classList.toggle('is-courtyard', this.courtyard);
    if (this.courtyard) { this.showCourtyard(s); return; }
    this.prompt = null;
    this.tier = s.tier;
    const tier = tierInfo(s.tier);
    const victory = s.outcome === 'victory';
    this.el.classList.toggle('is-victory', victory);
    this.el.classList.toggle('is-defeat', !victory);
    this.eyebrow.textContent = `${tier.name} · Lv ${tier.level}`;
    this.heading.textContent = victory ? 'Victory' : 'Fallen';
    this.sub.textContent = victory
      ? `The Last Watch is broken in ${formatDuration(s.timeSec)}.`
      : s.wave > 0 ? `The courtyard claims you on wave ${s.wave} of ${s.totalWaves}.` : 'The courtyard claims you before the first wave.';
    this.seal.hidden = !s.newRecord;
    STAT_ROWS.forEach((r, i) => { this.values[i].textContent = r.value(s); });

    const bestWave = records ? records.bestWave[s.tier] : 0;
    const fastest = records ? records.fastestVictorySec[s.tier] : null;
    const parts: string[] = [];
    if (bestWave > 0) parts.push(`best wave ${bestWave}`);
    if (fastest !== null) parts.push(`fastest victory ${formatDuration(fastest)}`);
    this.best.textContent = parts.length > 0 ? `Personal best as ${tier.name}: ${parts.join(' · ')}` : '';
    this.best.hidden = parts.length === 0;
  }

  /** The courtyard prompt of the shown results (tests, smoke). */
  get promptState(): ResultsPrompt | null { return this.prompt; }

  initialFocus(): HTMLElement | null { return this.courtyard ? this.againBtn : this.retryBtn; }

  back(): void {
    if (this.courtyard) { this.navigate(null); return; }
    this.actions.title();
  }

  // ───────── M2 courtyard ─────────

  private showCourtyard(s: RunSummary): void {
    const victory = s.outcome === 'victory';
    this.el.classList.toggle('is-victory', victory);
    this.el.classList.toggle('is-defeat', !victory);
    this.el.classList.toggle('is-lh', !!this.actions.leftHanded?.());
    const sp = s.spoils;
    this.el.classList.toggle('is-expedition', s.kind === 'expedition');
    if (s.kind === 'expedition') {
      const t = expeditionText(s);
      this.cyEyebrow.textContent = t.eyebrow;
      this.cyHeading.textContent = t.heading;
      this.cySub.textContent = t.sub;
      this.cyList.replaceChildren(...expeditionRows(s, this.actions.resolveItem).map(courtyardRowEl));
    } else {
      this.cyEyebrow.textContent = `Courtyard Spoils${s.areaLevel ? ` · Area ${s.areaLevel}` : ''}`;
      this.cyHeading.textContent = victory ? 'The courtyard is quiet' : 'Fallen';
      const { at } = courtyardEncounters(s);
      this.cySub.textContent = victory
        ? `${s.totalWaves} of ${s.totalWaves} encounters cleared in ${formatDuration(s.timeSec)}.`
        : `The courtyard claims you in encounter ${at} of ${s.totalWaves}. Everything you picked up is kept.`;
      this.cyList.replaceChildren(...courtyardRows(s).map(courtyardRowEl));
    }
    this.cyList.scrollTop = 0;

    const choices = bestCandidates(sp);
    // Inc 3: an expedition's saved best find is offered too, even when found before a Rest / Continue (SPEC §7.11).
    const saved = s.kind === 'expedition' ? savedBestFind(s, this.actions.resolveItem) : null;
    if (saved) {
      if (choices.length >= 3) choices.pop();
      choices.unshift(saved);
    }
    this.prompt = new ResultsPrompt(s.runId ?? '', choices);
    this.findHint.hidden = choices.length === 0;
    this.findRow.hidden = choices.length === 0;
    this.finds.forEach((t, i) => {
      const c = choices[i];
      t.uid = c?.uid ?? null;
      t.el.hidden = !c;
      t.el.setAttribute('aria-pressed', 'false');
      t.el.classList.remove('is-on');
      if (!c) { this.icons?.assign(t.icon, null); return; }
      t.el.dataset.r = c.rarity;
      t.el.dataset.shape = RARITY_SHAPE[c.rarity];
      t.name.textContent = c.name;
      t.mark.textContent = c.upgrade ? '▲' : '';
      const item = this.actions.resolveItem?.(c.uid) ?? null;
      t.el.querySelector('.hc-cy__art')?.setAttribute('data-sil', silhouetteOf(item ? categoryOf(item) : null));
      this.icons?.assign(t.icon, item);
    });
    this.icons?.warm(choices.map((c) => this.actions.resolveItem?.(c.uid) ?? null), 'now');
    this.pips.forEach((b) => { b.classList.remove('is-on'); b.setAttribute('aria-pressed', 'false'); });
  }

  private pickFind(i: number): void {
    const p = this.prompt, uid = this.finds[i]?.uid;
    if (!p || !uid) return;
    p.pickBest(uid);
    this.finds.forEach((t) => {
      const on = t.uid !== null && t.uid === p.bestFindUid;
      t.el.classList.toggle('is-on', on);
      t.el.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  private pickPip(n: number): void {
    const p = this.prompt;
    if (!p) return;
    p.setExcitement(n);
    this.pips.forEach((b, i) => {
      const on = p.excitement !== null && i + 1 <= p.excitement;
      b.classList.toggle('is-on', on);
      b.setAttribute('aria-pressed', p.excitement === i + 1 ? 'true' : 'false');
    });
  }

  /** Again (true) / Rest (false) / leaving another way (null): record the answer, then navigate. */
  private navigate(again: boolean | null): void {
    const a = this.prompt?.finish(again) ?? null;
    if (a) this.actions.prompt?.(a);
    if (again === true) this.actions.again?.();
    else if (again === false) (this.actions.rest ?? this.actions.title).call(this.actions);
    else this.actions.title();
  }
}

