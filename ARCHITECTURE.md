# Hollow Covenant — Architecture

## Decisions (and why)

| Decision | Choice | Reason |
|---|---|---|
| Distribution | Installable PWA (Vite build + generated service worker); single-file build for instant preview | No App Store/Xcode needed; offline after install; iPhone Home-Screen launch gives true full screen. Native iOS (Swift/Metal) would add App Store/TestFlight friction, Mac + Xcode requirement, and a full rewrite; revisit only if WebGL perf or haptics become blocking. |
| Renderer | **PixiJS 8** (WebGL, batching) | Lean, fast 2D batcher; we own the game loop and simulation. Phaser's scene/physics layers add weight we would bypass (our sim must run headless for the balance harness). |
| Language/build | TypeScript (strict), Vite 8, Vitest 5 | Fast iteration, typed contracts between workstreams. |
| Simulation | Custom, deterministic, fixed 60 Hz step, rendering-independent (`src/sim`) | Reproducible tests, headless balance simulation, hit-stop by pausing steps, interpolation for 120 Hz ProMotion rendering. |
| Character art | Cut-out rigs: body parts baked to textures, animated by transforms | Batched sprites (cheap), and equipment layering (swap weapon/helm/chest part textures) — the path to visible gear. Parts can later be replaced by AI-generated or hand-painted part textures without changing the sim. |
| Lighting | Darkness render-texture with additive light sprites, multiplied over the scene | One extra full-screen pass; torches/braziers/spells light the scene; cheap on A-series GPUs. |
| Controls/HUD | DOM overlay (pointer events, CSS safe-area insets) above the canvas | Robust multi-touch with pointer capture, crisp text in logical points, `env(safe-area-inset-*)` for Dynamic Island. |
| Audio | WebAudio procedural synthesis | Original, license-free, tiny; unlocked on first gesture (iOS requirement). |
| Persistence | Versioned JSON in localStorage, A/B slots + checksum, migrations; manual export/import | Survives updates; corruption-resistant. IndexedDB considered for M2 inventory size. |

## Layers

```
src/core      math, seeded RNG, typed event bus           (no deps)
src/sim       simulation: World, entities, combat, AI…    (depends on core only — NEVER on render/input/audio/ui)
src/content   data definitions (enemies, later items)     (depends on sim/types)
src/render    PixiJS renderer, camera, rigs, lighting, particles, telegraphs, floating text
src/input     touch controls (DOM), keyboard+mouse, gamepad → InputIntent (world space)
src/audio     procedural SFX, ambience, haptics
src/ui        HUD, menus, settings, results, overlays (DOM)
src/persist   settings + save (versioned)
src/app       Game shell: loop, wiring, lifecycle (pause on background)
tests/        vitest unit/integration tests (sim is testable headless); tests/balance = simulation harness
scripts/      smoke test (Playwright), asset processing
```

`src/render/Renderer.ts` imports the pure `src/ui/hud/targetRule.ts` (no DOM) so the world target ring
and the HUD target frame always agree on the shown target. It is the only render → ui import.

## Contracts
- **`src/sim/types.ts`** — the simulation contract (Entity, DamageSpec, ActionSpec, FxEvent, GameEvents, InputIntent, MapData…).
- **`src/app/contracts.ts`** — presentation contracts (CameraView, ControlsView, Settings).
- Each sim module's exported signatures were fixed up-front (see file headers); implementations may add exports but must not change existing signatures.
- Additive optional fields since M1 integration (all consumers handle their absence):
  - `FxEvent` `'text'.entityId` (damage numbers anchor to the entity's head and DoT ticks merge), `'swing'.sweepDir` (1 = right→left, −1 = left→right on screen); `Telegraph.width` is the FULL width; `DirectorState.wave` is 0 before wave 1.
  - `Entity.prevZ` — height at the start of the last step (the renderer interpolates `prevZ → z` like `prevPos → pos`).
  - `ControlsView.potion.usable` — false while the flask would be refused (full life); built from the sim's `potionUsable()`.

## Simulation step (fixed 1/60 s) — `src/sim/step.ts`
0. copy `pos → prevPos` and `z → prevZ` for every entity
1. `updatePlayer` (intent → targeting, buffer, combo, abilities, dodge, potion, cooldowns)
2. `updateAI` (enemy decisions → velocity / actions / telegraphs)
3. `updateActions` (action timers; markers fire hits)
4. `updateProjectiles`
5. `updatePhysics` (locomotion × modifiers, knockback decay, collision, separation)
6. `updateStatuses` (DoT ticks) and `updateVitals` (regen, rage decay, poise recovery, flashes)
7. `updateDirector` (waves, victory/defeat)
8. time += dt, cleanup, spatial-hash rebuild

The game loop accumulates real time and runs whole steps; while `world.hitstop > 0` it decrements hitstop by real time instead of stepping (input stays buffered). Gamepads are polled every rendered frame (`InputManager.pollDevices`) so presses during hit-stop are buffered too; touch, keyboard and mouse buffer from events. Rendering interpolates `prevPos → pos` and `prevZ → z`.

A run is recorded (persist/records) on the frame it ends; the results screen follows 1.75 s later (`RunEndTracker`, src/app/run.ts).

## Data flow to presentation
- Renderer reads entities/telegraphs/map every frame (read-only).
- `world.drainFx()` once per frame → passed to renderer, audio, haptics, HUD (`FxConsumer.handleFx`).
- Gameplay hooks (items, passives) subscribe to `world.events` (`GameEvents`) via `registerProc` (procs.ts): chance → internal cooldown → condition → effect, with `procDepth` limits preventing recursive loops. The EventBus also hard-limits nesting depth (8).

## Damage pipeline (see GAME_BALANCE.md for numbers)
`DamageSpec` → attacker scaling (increased/more by type & tags, crit) → defender: i-frames → guard/block → armour (physical, hit-size dependent) → resistances (cap 75 %, penetration) → status damage-taken multipliers → barrier → life → poise/stagger → knockback → statuses → fx/events → death.

## Coordinate system
World units = tiles. Isometric projection (2:1): `sx = (x − y) · 32`, `sy = (x + y) · 16 − z · 32` (at zoom 1, in logical points before camera transform). Depth sort key: `x + y` (then z).

## Camera framing (phone landscape)
- `TILES_ACROSS` = 16 tile diamonds across the long axis (zoom ≈ 0.83 on 852 × 393 pt): the standing Revenant is ~54 pt tall (brief: 45–55 pt), a foe 8–9 u away stays on screen (the camera leans 40 % toward the shown target, ≤ 3 u, ignored beyond 12 u).
- The player's feet are framed at 0.47 H and kept inside a safe rectangle (x 0.33–0.64 W, y 0.42–0.60 H), clear of the joystick, the button cluster and the top HUD band. The camera is clamped to the map's floor bounds plus a 2.6 u overhang.
- The movement lead uses the player's actual motion over the last step (`motionVelocity`), not the intended locomotion velocity.
- HUD banners live in the top band (bottom ≤ 30 % of the screen height); the centre ~40 % is kept for the fight.

## Renderer robustness
- WebGL context loss (iOS memory pressure, long backgrounding): the shell pauses the run (`Renderer.onContextLost`); after Pixi restores the context the baked floor (RenderTextures, contents lost) is re-baked on the next frame (`MapView.invalidateFloor`).
- Floor bakes are cached by content (`floorBakeKey`); a run → quit → run cycle re-binds in a few ms.
- Resolution governor: steps the render resolution ×1 → ×0.85 → ×0.7 of the settings' pixel ratio (never below DPR 1) when the rolling p90 frame interval misses its budget for ~2 s; `?noGovernor` / localStorage `hc.debug.noGovernor`='1' pins it (automated tests).

## PWA / service worker (`src/app/serviceWorkerSource.ts`)
- Precache = every emitted file plus `public/`, fetched with `cache: 'reload'`; the cache name is a hash of all file contents. Matching ignores Vary and the query string.
- A new worker installs and WAITS; the next launch applies it before anything loads (`applyWaitingUpdate`, one guarded reload), so a running page never loses its lazily imported chunks. The previous cache is kept until only current-build pages remain.
- Update checks also run when the app returns to the foreground (at most every 30 min).

## Debug URL parameters
`?noGovernor` (pin resolution), `?perf=1|0` (perf overlay; otherwise Settings → Show performance stats), `?startWave=N` (2–10: lab runs open on wave N and are not recorded; used by the smoke test).
