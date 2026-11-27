/**
 * Contracts between the app shell and presentation modules (render / input / audio / ui / persist).
 * The simulation contract lives in src/sim/types.ts.
 */
import type { Vec2 } from '../core/math';
import type { FxEvent, PowerTierId } from '../sim/types';

/** Logical CSS pixels (iOS points), origin top-left of the viewport. */
export interface ScreenPoint { x: number; y: number }

/** Implemented by the renderer's camera; used by input to convert screen gestures into world space. */
export interface CameraView {
  worldToScreen(p: Vec2, z?: number): ScreenPoint;
  /** Optional allocation-free worldToScreen of (x, y, z) into `out` (per-frame callers prefer it). */
  project?(x: number, y: number, z: number, out: ScreenPoint): ScreenPoint;
  screenToWorld(p: ScreenPoint): Vec2;
  /** Convert a screen-space direction (e.g. joystick, +y = down) into a normalised world-space direction. */
  screenDirToWorld(d: ScreenPoint): Vec2;
  /** World units per screen point along the iso x axis at the current zoom (for drag-distance → range). */
  unitsPerPoint(): number;
}

/** Everything a presentation module may need to react to simulation events. */
export interface FxConsumer { handleFx(events: readonly FxEvent[]): void }

/** Per-frame state the game shell pushes into the touch controls (cooldown sweeps, charges…). */
export interface ControlSlotView {
  abilityId: string | null;
  icon: string | null;
  name: string;
  /** 0 = ready, 1 = just used. */
  cooldownFrac: number;
  cooldownLeft: number;
  /** Can afford & not on cooldown. */
  usable: boolean;
  aim: 'none' | 'direction' | 'location';
  /** Range in world units, for aim-preview. */
  range: number;
}
export interface ControlsView {
  slots: [ControlSlotView, ControlSlotView, ControlSlotView];
  dodge: { charges: number; max: number; rechargeFrac: number };
  potion: {
    charges: number; max: number; fill: number;
    /**
     * Would a flask press do anything now (a charge left, life below max, alive)? The flask is
     * dimmed when false. Absent = treat as `charges >= 1` (views built before this field existed).
     */
    usable?: boolean;
  };
  /** Rage 0..1 — the attack button rim glows as rage fills. */
  resourceFrac: number;
  /**
   * Armed Riposte (perfect dodge): remaining fraction of its window, 1 → 0; 0 = not armed. The
   * attack button glows gold while > 0. Absent = never armed (views built before this field existed).
   */
  riposte?: number;
}

export interface Settings {
  version: 1;
  masterVolume: number;       // 0..1
  sfxVolume: number;          // 0..1
  ambienceVolume: number;     // 0..1
  screenShake: number;        // 0..1 multiplier
  hitStop: boolean;
  effects: 'low' | 'medium' | 'high';
  damageNumbers: boolean;
  reducedFlashes: boolean;
  haptics: boolean;
  leftHanded: boolean;        // mirror control layout
  controlScale: number;       // 0.8..1.3
  controlOpacity: number;     // 0.3..1
  /** Max device-pixel ratio used for the canvas (1..3). Lower = cooler & longer battery. */
  maxPixelRatio: number;
  frameRateCap: 60 | 120;
  showFps: boolean;
  /** Auto-target assist strength. */
  aimAssist: 'off' | 'standard' | 'strong';
  lastTier: PowerTierId;
}

export const DEFAULT_SETTINGS: Settings = {
  version: 1,
  masterVolume: 0.8,
  sfxVolume: 0.9,
  ambienceVolume: 0.6,
  screenShake: 0.8,
  hitStop: true,
  effects: 'high',
  damageNumbers: true,
  reducedFlashes: false,
  haptics: true,
  leftHanded: false,
  controlScale: 1,
  controlOpacity: 0.85,
  maxPixelRatio: 2,
  frameRateCap: 60,
  showFps: false,
  aimAssist: 'standard',
  lastTier: 'hollow',
};
