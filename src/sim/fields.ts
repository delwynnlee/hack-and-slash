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
 * (the lab). W0 STUB: `updateFields` only expires fields (removes them at `startAt + duration`); it deals NO damage and
 * pulls nothing — the A-lead adds the ticks (`dealDamage(w, owner, e, spec)` per `tickEvery` to each living entity of
 * the hurt team inside the shape; a power's spec carries 'proc' and its procDepth) and the pull.
 */
import type { Handle } from './hitHooks';
import type { DamageSpec, Entity, EntityId, Team, Vec2, WorldLike } from './types';

export type FieldKind = 'emberLane' | 'rift' | 'mote';

/** Shapes in world (map) coordinates. A lane is `length` long along the unit `dir` from `from`, `width` wide (FULL width). */
export type FieldShape =
  | { kind: 'circle'; center: Vec2; radius: number }
  | { kind: 'lane'; from: Vec2; dir: Vec2; length: number; width: number };

/** What a field is (FINAL). */
export interface FieldDef {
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

/**
 * Step hook (step 6, after `updateStatuses`; sim/step.ts). W0 STUB: removes expired fields only — no damage, no pull
 * (see the module doc). A no-op for worlds without fields.
 */
export function updateFields(w: WorldLike, dt: number): void {
  void dt;
  const st = states.get(w);
  if (!st || st.list.length === 0) return;
  let changed = false;
  for (let i = st.list.length - 1; i >= 0; i--) {
    if (w.time >= st.list[i].until) { st.list.splice(i, 1); changed = true; }
  }
  if (changed) st.view = st.list.slice();
}
