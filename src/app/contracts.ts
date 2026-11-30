/**
 * Contracts between the app shell and presentation modules (render / input / audio / ui / persist).
 * The simulation contract lives in src/sim/types.ts.
 */
import type { Vec2 } from '../core/math';
import type { GlyphId } from '../sim/items/types';
import type { FxEvent, PowerTierId, Rarity } from '../sim/types';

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
  /**
   * M2 bag control (SPEC §2.4, §7.3). null or absent hides it and removes it from hit-testing (the lab, the
   * soak, and views built before this field existed). `badge` = unseen Magic+ items; `rarity` = the best unseen
   * rarity (dot colour) or null; `full` = bag full ("!").
   */
  bag?: { badge: number; rarity: Rarity | null; full: boolean } | null;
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
  // ── M2 (SPEC §2.4, §7.12). ADDITIVE keys: the schema version stays 1 (SPEC §8.3); sanitizeSettings fills
  // missing keys from DEFAULT_SETTINGS and an M1 build drops them on read, so saves stay forward- and
  // backward-safe. Rules live in persist/settingsSchema.ts, labels in ui/settings/fields.ts.
  /** Ground-loot label size: 'standard' (12 pt) or 'large' (15 pt). */
  lootLabels: 'standard' | 'large';
  /** Gather every visible, non-veiled item of a room when it is cleared (SPEC §4.10). */
  lootGather: boolean;
  /** Walk-over pickup within 0.9 u. */
  autoPickup: boolean;
  /** Loot filter (ITEM_DESIGN §9, SPEC §4.11): hide Commons with item level below this; 0 = off; 0..20. */
  lootHideCommonBelow: number;
  /** Hide Magics with item level below this; 0 = off; 0..20. */
  lootHideMagicBelow: number;
  /** Last mode entered from the title (title highlight only; a mode without a card highlights nothing). */
  lastMode: 'lab' | 'courtyard' | 'ossuary';
  /**
   * Inc 2 W0 delta (additive; version stays 1, SPEC §8.3): the Descent last chosen in the Chapel's picker (1..5, the
   * picker's default, SPEC §7.2). No Settings field (hidden key, like lastMode); E writes it on Descend.
   */
  lastDescent: number;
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
  // M2 (SPEC §2.4)
  lootLabels: 'standard',
  lootGather: true,
  autoPickup: true,
  lootHideCommonBelow: 0,
  lootHideMagicBelow: 0,
  lastMode: 'ossuary',
  // M2 Inc 2 (W0 delta)
  lastDescent: 1,
};

// ───────────────────────────── M2: item icons (SPEC §2.4, §11.1) ─────────────────────────────

/** What an icon is drawn for. Rarity frames are CSS (never baked into the icon); named items = base icon + CSS crest. */
export interface ItemIconRequest { baseId: string; baseTier: 1 | 2 | 3; category: string; grain: string; rarity: Rarity; namedId?: string }

/**
 * Item icon source, implemented in render/icons (ProceduralIcons, ManifestIcons behind the `manifestIcons` flag)
 * and INJECTED into the UiManager by the app (ui never imports render). ManifestIcons reads its key → PNG table
 * from `src/content/items/iconManifest.ts` (render → content is allowed: pure data, ARCHITECTURE.md "M2 import
 * rules") and falls back to ProceduralIcons per key (missing key, failed load, named crest, glyph). The app never
 * builds ManifestIcons in the single-file build: `Features.enabled('manifestIcons')` is false when
 * `__SINGLE_FILE__` is true (dist-single does contain public/, but the shared single HTML must not depend on side
 * files, SPEC §11.1).
 *
 * Contract: one cached bitmap per `keyOf(req)`, shared by every cell, the doll strip, the tooltip and each toast.
 * The UI gives each of those its OWN 120 × 120 px `<canvas>` and `drawImage()`s the shared bitmap into it; the
 * returned object is never inserted into the DOM (a node can only be in one place, and cloneNode() does not
 * copy canvas pixels). While `icon()` is null the UI draws the category silhouette (CSS mask) and redraws on
 * `onReady`. Painting / decoding is sliced by a frame budget (no idle callbacks on iOS): ≤ 4 ms slices on menu
 * and fade frames; during gameplay only keys queued by a pickup, ≤ 1 ms slices on frames whose CPU was < 6 ms.
 */
export interface ItemIconProvider {
  readonly source: 'procedural' | 'manifest';
  /** Cache key; one bitmap per key. */
  keyOf(req: ItemIconRequest): string;
  /** The cached bitmap to drawImage() into the caller's own canvas (40 pt art box = 120 px at DPR 3); null until ready. */
  icon(req: ItemIconRequest): CanvasImageSource | null;
  /** Glyph icons (Inc 4); null until ready. */
  glyph(id: GlyphId): CanvasImageSource | null;
  /** Queue painting / decoding. `onReady` fires once per key that became ready. */
  warm(reqs: readonly ItemIconRequest[], priority: 'now' | 'idle'): void;
  onReady: ((key: string) => void) | null;
}

// ───────────────────────────── M2: Device tests → Dungeon bake probe (SPEC §9) ─────────────────────────────

/**
 * Result of the chamber bake probe: rows per floor resolution, peak RenderTexture MB under the 32 MB cap.
 * Declared here (not in ui/types.ts, which re-exports it) because D's `render/probe/bakeProbe.ts` produces it
 * and render may import app/contracts.ts but never ui ("F wires, D measures", SPEC §2.4).
 */
export interface BakeProbeResult {
  rows: { label: string; res: number; medianMs: number; maxMs: number }[]; peakRtMB: number; capped: boolean;
  /**
   * Inc 2 W0 delta (optional): the floor-view device gate numbers (SPEC §6.1) of the sparse-floor probe (D, Inc 2), so F's
   * report v3 and E's Device tests read them without parsing row labels. Absent / null = the chamber probe only.
   */
  floorGate?: FloorGateResult | null;
}

/**
 * The SPEC §6.1 floor-view gate as one probe measures it (Inc 2 W0 delta). `source` 'extrapolated' = the Inc 1 chamber
 * probe's estimate (synthetic layout × per-chunk ms); 'sparse' = D's real sparse bake of a fixture 13-room floor.
 * Thresholds: entry bake (entry room + neighbours) ≤ 250 ms, any streamed chunk ≤ 4 ms, resident RT ≤ 32 MB. Frame p95,
 * draw calls and door frames come from a preview session's report v3, not from the probe.
 */
export interface FloorGateResult {
  source: 'extrapolated' | 'sparse';
  entryMs: number; entryChunks: number;
  chunkMedianMs: number; chunkMaxMs: number;
  peakRtMB: number; liveChunksMax: number;
  capped: boolean;
  /** Every probe threshold met. */
  pass: boolean;
}

// ───────────────────────────── M2: feature flags (SPEC §2.6; values in src/app/features.ts) ─────────────────────────────

/** Every M2 mode / system behind a flag. */
export type FeatureId = 'courtyard' | 'ossuary' | 'floorView' | 'vigil' | 'named' | 'forge' | 'stash' | 'glyphs' | 'journal' | 'manifestIcons';
/** 'off' = hidden everywhere; 'preview' = only on devices that opted in (Settings → Device tests); 'on' = everywhere. */
export type FeatureState = 'off' | 'preview' | 'on';
/** What the rest of the app asks: is this feature enabled on this device? */
export interface FeatureView { enabled(id: FeatureId): boolean }
/** One row of Settings → Device tests → Preview features (E shows it; F builds it). */
export interface PreviewFeatureRow { id: FeatureId; label: string; state: FeatureState; optedIn: boolean; enabled: boolean }
