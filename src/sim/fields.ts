/**
 * Ground damage fields (SPEC §2.2 `sim/fields.ts`, §3.8, §6.12; M2_PLAN §4.4). OWNER: the A-lead (M2_PLAN §4.5).
 *
 * One mechanism for every lasting ground effect, so the sim ticks them alike and D draws them from one view:
 *  - 'emberLane' — the Vigil's phase-2 ember lanes (B's boss script, SPEC §6.12): a lane 1.4 wide between two opposite
 *    braziers, burning 3 s after its 1.2 s telegraph (the Telegraph is B's; the field starts at `startAt`), fire `dot`
 *    damage 8 / s at area 1 × the area damage factor, ticking every 0.5 s; no armour, no crit (`unscaled`, 'dot');
 *  - 'rift'      — Faultline's rift along the fissure (A3): 3 s, physical per 0.5 s; kills inside refund cooldown;
 *  - 'mote'      — a Listening Heart void mote (A3): pulls enemies within 3 u for 0.8 s, then explodes (FxEvent 'power'
 *    'moteBurst'); at most 3 alive.
 * D draws every live field from `fieldsView(w)` (state, like the trapdoor tell: a field never needs an FX to be seen);
 * one-shot bursts are FxEvent 'power'. Ember lanes use the gameplay danger palette with hatched edges, never the warm
 * tell hue (ART_DIRECTION §10/§11).
 *
 * Inc 3 W0 delta (lead). FINAL: the types, `addField`, `fieldsView`, `inField` and the step hook's place —
 * `updateFields(w, dt)` runs in step 6 right after `updateStatuses` (sim/step.ts), a no-op for worlds without fields
 * (the lab).
 *
 * Inc 3 A-lead (replaces the W0 stub's "expiry only"), per step, oldest field first, for each LIVE field
 * (`startAt ≤ w.time < until`):
 *  - damage ticks: at `startAt`, `startAt + tickEvery`, … (< `until`), `dealDamage(w, owner, e, copy of spec)` to every
 *    living entity of team `hurts` whose body overlaps the shape (`inField(f, e.pos, e.radius)`), in entity order; the
 *    candidates are listed before the first hit (a kill or a spawn inside a tick never changes who that tick hits). The
 *    spec is the caller's: a power's carries 'proc' and its procDepth (kit `dealPowerDamage` rules), an ember lane is
 *    unscaled 'dot'. A field whose owner is gone deals its damage as environmental (source null);
 *  - pull ('circle' + `pull`): each living entity of `hurts` within `pull.radius` of the centre (and > 0.05 u from it) gets
 *    a push toward the centre of at least `pull.speed / max(1, √mass)` u/s for the next physics step (physics.ts adds
 *    `push` to the velocity, resolves walls and decays it), so the pull never moves anything through a wall;
 *  - expiry: removed at `until` (as at W0), then its `onEnd` (if any) runs once — oldest first.
 * Draws no RNG of its own (a tick's dealDamage may roll block / crit / statuses as any hit does).
 * Also here (Inc 3 A-lead): the SIM TIMERS of the named powers (`addSimTimer`; kit `after` / `every`), run first in step 6.
 */
import { dealDamage } from './combat';
import type { Handle } from './hitHooks';
import type { DamageSpec, Entity, EntityId, Team, Vec2, WorldLike } from './types';

export type FieldKind = 'emberLane' | 'rift' | 'mote';

/** Shapes in world (map) coordinates. A lane is `length` long along the unit `dir` from `from`, `width` wide (FULL width). */
export type FieldShape =
  | { kind: 'circle'; center: Vec2; radius: number }
  | { kind: 'lane'; from: Vec2; dir: Vec2; length: number; width: number };

/** What a field is (FINAL). */
export interface FieldDef {
  /** A power's source (pw:<uid>) for removing its active fields on unequip. */
  source?: string;
  kind: FieldKind;
  /** Damage source (the boss for ember lanes, the hero for rifts and motes); null = environmental. */
  owner: Entity | null;
  /** The team the field damages (and pulls). */
  hurts: Team;
  shape: FieldShape;
  /** World time it becomes live (default: now). Before it, the field is listed (D may pre-draw it) but inert. */
  startAt?: number;
  /** Seconds it lasts once live. */
  duration: number;
  /** Seconds between damage ticks (ember lane, rift: 0.5); 0 = no damage ticks. */
  tickEvery: number;
  /** Damage of one tick to each entity inside (a template, copied per hit); null = no damage. */
  spec: DamageSpec | null;
  /** 'circle' only: pull speed (u/s) toward the centre of entities within `pullRadius` (a mote: 3 u). Absent = none. */
  pull?: { speed: number; radius: number };
  /**
   * Inc 3 A-lead (additive, optional): called once when the field EXPIRES (at `until`, in step 6 after its last tick; never
   * when its handle removes it) — a Void Mote explodes here. It may add fields and deal damage (power hits: kit rules).
   */
  onEnd?(w: WorldLike, f: FieldView): void;
}

/** A field as render and tests read it (FINAL). */
export interface FieldView {
  readonly id: number;
  readonly kind: FieldKind;
  readonly shape: FieldShape;
  readonly ownerId: EntityId | null;
  readonly hurts: Team;
  /** World time it goes live, and the time it ends. */
  readonly startAt: number;
  readonly until: number;
}

/** A field's handle: its id (FieldView.id) and an idempotent removal. */
export interface FieldHandle extends Handle { readonly id: number }

interface FieldRec extends FieldView { def: FieldDef; nextTickAt: number }
interface FieldState { list: FieldRec[]; nextId: number; view: FieldView[] }

const states = new WeakMap<WorldLike, FieldState>();

/** Add a field to `w` (see FieldDef). Returns its handle. */
export function addField(w: WorldLike, def: FieldDef): FieldHandle {
  let st = states.get(w);
  if (!st) { st = { list: [], nextId: 1, view: [] }; states.set(w, st); }
  const startAt = def.startAt ?? w.time;
  const rec: FieldRec = {
    id: st.nextId++, kind: def.kind, shape: def.shape, ownerId: def.owner ? def.owner.id : null, hurts: def.hurts,
    startAt, until: startAt + Math.max(0, def.duration), def, nextTickAt: startAt,
  };
  st.list.push(rec);
  st.view = st.list.slice();
  const state = st;
  let live = true;
  return {
    id: rec.id,
    remove(): void {
      if (!live) return;
      live = false;
      const i = state.list.indexOf(rec);
      if (i >= 0) { state.list.splice(i, 1); state.view = state.list.slice(); }
    },
  };
}

/** Remove fields placed by this source without firing their expiry effects. */
export function clearFields(w: WorldLike, source: string): void {
  const st = states.get(w);
  if (!st || !st.list.some((f) => f.def.source === source)) return;
  st.list = st.list.filter((f) => f.def.source !== source);
  st.view = st.list.slice();
}

const EMPTY: readonly FieldView[] = Object.freeze([]) as readonly FieldView[];

/** Every field of `w` (pending and live), oldest first. Read-only; a stable array until the next add / remove / expiry. */
export function fieldsView(w: WorldLike): readonly FieldView[] {
  return states.get(w)?.view ?? EMPTY;
}

/** True when a body of radius `r` at `pos` overlaps the field's shape (pure geometry; FINAL). */
export function inField(f: Pick<FieldView, 'shape'>, pos: Vec2, r = 0): boolean {
  const s = f.shape;
  if (s.kind === 'circle') return Math.hypot(pos.x - s.center.x, pos.y - s.center.y) <= s.radius + r;
  const px = pos.x - s.from.x, py = pos.y - s.from.y;
  const along = px * s.dir.x + py * s.dir.y;
  if (along < -r || along > s.length + r) return false;
  const across = Math.abs(px * -s.dir.y + py * s.dir.x);
  return across <= s.width / 2 + r;
}

const TICK_EPS = 1e-6;
const scratch: Entity[] = [];

/** Living members of team `team` overlapping the field (into `out`). */
function membersIn(w: WorldLike, f: FieldRec, team: Team, out: Entity[]): Entity[] {
  out.length = 0;
  for (const e of w.entities) {
    if (e.team !== team || !e.alive || e.remove || !e.health) continue;
    if (inField(f, e.pos, e.radius)) out.push(e);
  }
  return out;
}

function tick(w: WorldLike, f: FieldRec): void {
  const def = f.def;
  if (!def.spec) return;
  const victims = membersIn(w, f, def.hurts, scratch).slice();
  const owner = def.owner && !def.owner.remove ? def.owner : null;
  for (const e of victims) {
    if (!e.alive || e.remove) continue;
    dealDamage(w, owner, e, { ...def.spec, base: { ...def.spec.base } });
  }
}

function pull(w: WorldLike, f: FieldRec): void {
  const p = f.def.pull;
  if (!p || f.shape.kind !== 'circle' || !(p.speed > 0) || !(p.radius > 0)) return;
  const c = f.shape.center;
  for (const e of w.entities) {
    if (e.team !== f.def.hurts || !e.alive || e.remove) continue;
    const dx = c.x - e.pos.x, dy = c.y - e.pos.y;
    const d = Math.hypot(dx, dy);
    if (d > p.radius + e.radius || d < 0.05) continue;
    const ux = dx / d, uy = dy / d;
    const want = p.speed / Math.max(1, Math.sqrt(e.mass > 0 && Number.isFinite(e.mass) ? e.mass : 1));
    const along = e.push.x * ux + e.push.y * uy;
    if (along < want) { e.push.x += ux * (want - along); e.push.y += uy * (want - along); }
  }
}

// ───────────────────────────── sim timers (Inc 3 A-lead) ─────────────────────────────

interface TimerRec { at: number; every: number; fn: (w: WorldLike) => void; source: string; live: boolean }
const timers = new WeakMap<WorldLike, TimerRec[]>();

/**
 * Run `fn(w)` once at `w.time + delay` (or every `every` seconds from then, when given) in step 6, before the fields —
 * the clock of the named powers that need one (the Treads' 2 s of move speed, the Martyrdom drain over 5 s), kit `after` /
 * `every`. Sim time only (never wall time); never draws RNG itself; a timer added while timers run first fires on a later
 * step. `source` (convention: powerSource(uid), 'pw:<uid>') lets `clearSimTimers` cancel a power's timers on uninstall.
 */
export function addSimTimer(w: WorldLike, delay: number, fn: (w: WorldLike) => void, opts: { every?: number; source?: string } = {}): Handle {
  let list = timers.get(w);
  if (!list) { list = []; timers.set(w, list); }
  const rec: TimerRec = { at: w.time + Math.max(0, delay), every: Math.max(0, opts.every ?? 0), fn, source: opts.source ?? '', live: true };
  list.push(rec);
  return { remove(): void { rec.live = false; } };
}

/** Cancel every timer of `w` added with `source`. */
export function clearSimTimers(w: WorldLike, source: string): void {
  const list = timers.get(w);
  if (list) for (const t of list) if (t.source === source) t.live = false;
}

/** Live timers of `w` (tests). */
export function simTimerCount(w: WorldLike): number {
  const list = timers.get(w);
  return list ? list.filter((t) => t.live).length : 0;
}

function runTimers(w: WorldLike): void {
  const list = timers.get(w);
  if (!list || list.length === 0) return;
  const due = list.slice();
  for (const t of due) {
    if (!t.live || w.time < t.at - TICK_EPS) continue;
    if (t.every > 0) t.at += t.every; else t.live = false;
    t.fn(w);
  }
  let n = 0;
  for (const t of list) if (t.live) list[n++] = t;
  list.length = n;
}

/**
 * Step hook (step 6, after `updateStatuses`; sim/step.ts): the sim timers, then damage ticks, pull and expiry of every
 * field (see the module doc). A no-op for worlds without timers or fields.
 */
export function updateFields(w: WorldLike, dt: number): void {
  void dt;
  runTimers(w);
  const st = states.get(w);
  if (!st || st.list.length === 0) return;
  const now = w.time;
  for (const f of st.list.slice()) {
    if (now < f.startAt - TICK_EPS || now >= f.until) continue;
    if (st.list.indexOf(f) < 0) continue;
    const every = f.def.tickEvery;
    if (every > 0 && f.def.spec) {
      while (f.nextTickAt <= now + TICK_EPS && f.nextTickAt < f.until - TICK_EPS) {
        f.nextTickAt += every;
        tick(w, f);
      }
    }
    pull(w, f);
  }
  let ended: FieldRec[] | null = null;
  for (let i = st.list.length - 1; i >= 0; i--) {
    const f = st.list[i];
    if (w.time >= f.until) { st.list.splice(i, 1); (ended ??= []).unshift(f); }
  }
  if (ended) {
    st.view = st.list.slice();
    for (const f of ended) if (f.def.onEnd) f.def.onEnd(w, f);
  }
}
