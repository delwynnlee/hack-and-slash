/**
 * VigilView — applies the Ashen Vigil's presentation clock (render/dungeon/vigil.ts) to the frame (SPEC §6.12; Inc 3
 * hand-off R12, R15). Owner: stream D. Reads FxEvent 'boss', `DungeonHudState.boss` and `w.telegraphs`; never writes
 * sim state. Per frame it:
 *  - sets the arena's rim braziers' flame / light (MapView.setBrazierOverride): ordinary décor before the fight, banked
 *    in phase 1, igniting one by one in the 1.5 s transition, lit in phase 2, guttering out 0.25 s apart at the defeat;
 *  - eases their light to −30 % during any telegraph (MapView.brazierDim) while a fight is presented;
 *  - fires the cues between two frames: an ash ripple per bell toll at the Vigil, a fire burst per ignition, smoke and a
 *    sputter per gutter (`reducedFlashes` drops the flashes, never the gutter itself), smoke when the braziers bank;
 *  - poses the Vigil (EntityLayer.pose): the transition kneel and rise, the defeat kneel that replaces the death fall, and
 *    its ember blade's glow.
 */
import { dungeonHud } from '../../sim/dungeon/director';
import type { FxEvent, MapData } from '../../sim/types';
import type { World } from '../../sim/world';
import type { EntityLayer } from '../entities/EntityLayer';
import type { Emitters } from '../fx/Emitters';
import type { MapView } from '../map/MapView';
import { SIM_STEP } from '../constants';
import {
  arenaBraziers, bladeGlow, brazierLook, emptyVigilRecord, recordBossEvent, telegraphDim, vigilCues, vigilKneel, vigilStage,
  type BrazierLook, type VigilCue, type VigilStage,
} from './vigil';

/** Ash ripple of a bell toll (normal blend, not a hazard colour). */
const TOLL_ASH = 0xb8b0a4;

export class VigilView {
  readonly rec = emptyVigilRecord();
  private map: MapData | null = null;
  private braziers: number[] = [];
  private dim = 1;
  private lastT = Number.NaN;
  private overridden = false;
  private readonly look: BrazierLook = { level: 1, flare: 0 };
  private readonly cues: VigilCue[] = [];
  /** Stage of the latest frame and the cues fired so far (tests, diagnostics). */
  stage: VigilStage = 'none';
  readonly fired = { toll: 0, ignite: 0, gutter: 0, bank: 0 };

  /** A new world: forget the fight. */
  reset(): void {
    Object.assign(this.rec, emptyVigilRecord());
    this.lastT = Number.NaN;
    this.dim = 1;
    this.stage = 'none';
    this.overridden = false;
    this.fired.toll = 0; this.fired.ignite = 0; this.fired.gutter = 0; this.fired.bank = 0;
  }

  /** The baked map (its rim braziers, clockwise from the top; none outside the Vigil arena). */
  setMap(map: MapData): void {
    if (map === this.map) return;
    this.map = map;
    this.braziers = arenaBraziers(map);
    this.overridden = false;
  }

  /** Rim braziers of the bound map (`map.props` indices, ignition order). */
  get rimBraziers(): readonly number[] { return this.braziers; }

  handleFx(events: readonly FxEvent[], simTime: number): void {
    for (const ev of events) if (ev.type === 'boss') recordBossEvent(this.rec, ev, simTime);
  }

  update(world: World, simTime: number, dt: number, mapView: MapView, entities: EntityLayer, emit: Emitters | null, reducedFlashes: boolean): void {
    // A new map means a rebuilt level (MapView cleared its overrides): re-find the arena's rim braziers.
    this.setMap(world.map);
    const hud = dungeonHud(world)?.boss ?? null;
    const hudPhase = hud ? hud.phase : null;
    if (hud && this.rec.bossId < 0) this.rec.bossId = hud.entityId;
    const n = this.braziers.length;
    const stage = vigilStage(this.rec, hudPhase, simTime, Math.max(1, n));
    this.stage = stage;
    // Braziers.
    if (stage === 'none') {
      if (this.overridden) { for (const i of this.braziers) mapView.setBrazierOverride(i, null); this.overridden = false; }
      this.dim = 1;
    } else {
      for (let k = 0; k < n; k++) {
        brazierLook(this.rec, hudPhase, k, n, simTime, this.look);
        mapView.setBrazierOverride(this.braziers[k], this.look.level, reducedFlashes ? 0 : this.look.flare);
      }
      this.overridden = n > 0;
      this.dim = telegraphDim(this.dim, world.telegraphs.length > 0, dt);
    }
    mapView.brazierDim = this.dim;
    // Cues of this frame.
    const t0 = this.lastT === this.lastT ? this.lastT : simTime - Math.max(dt, SIM_STEP);
    this.cues.length = 0;
    if (simTime > t0) vigilCues(this.rec, t0, simTime, Math.max(1, n), this.cues);
    this.lastT = Math.max(this.lastT === this.lastT ? this.lastT : -Infinity, simTime);
    for (const c of this.cues) this.cue(c, world, emit, reducedFlashes);
    // The Vigil's pose and blade.
    const pose = entities.pose;
    const id = this.rec.bossId;
    if (id >= 0 && stage !== 'none') {
      const kn = vigilKneel(this.rec, simTime);
      pose.id = id;
      pose.anim = kn ? kn.anim : null;
      pose.u = kn ? kn.u : 0;
      pose.glow = bladeGlow(this.rec, hudPhase, simTime, Math.max(1, n));
    } else if (pose.id >= 0) { pose.id = -1; pose.anim = null; pose.glow = null; }
  }

  private cue(c: VigilCue, world: World, emit: Emitters | null, rf: boolean): void {
    const map = this.map;
    switch (c.kind) {
      case 'toll':
      case 'defeatToll': {
        this.fired.toll++;
        const boss = world.get(this.rec.bossId);
        if (!emit || !boss) return;
        emit.shockwave(boss.pos.x, boss.pos.y, c.kind === 'defeatToll' ? 4.2 : 3.4, TOLL_ASH, 0.9, false, false);
        emit.dustRing(boss.pos.x, boss.pos.y, 1.4, 14);
        return;
      }
      case 'bank': {
        this.fired.bank++;
        if (!emit || !map) return;
        for (const i of this.braziers) { const p = map.props[i]; emit.smoke(p.pos.x, p.pos.y, 1.0, 4, 0.2, 0x2a2626, 0.5); }
        return;
      }
      case 'ignite': {
        this.fired.ignite++;
        const p = map ? map.props[this.braziers[c.index]] : undefined;
        if (!emit || !p) return;
        emit.fire(p.pos.x, p.pos.y, 1.0, 9, 0.15, 1.3);
        emit.embers(p.pos.x, p.pos.y, 1.2, 8, 0.25, 0xff8a3a, 2.4);
        if (!rf) emit.flash(p.pos.x, p.pos.y, 1.1, 1.6, 0xffb060, 0.25, 0.55);
        return;
      }
      case 'gutter': {
        this.fired.gutter++;
        const p = map ? map.props[this.braziers[c.index]] : undefined;
        if (!emit || !p) return;
        emit.smoke(p.pos.x, p.pos.y, 1.1, 7, 0.2, 0x2a2626, 0.6);
        if (!rf) emit.flash(p.pos.x, p.pos.y, 1.1, 1.0, 0xff9040, 0.15, 0.35);
        return;
      }
    }
  }
}
