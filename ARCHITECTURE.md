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
tests/        vitest unit/integration tests (sim is testable headless)
scripts/      smoke test (Playwright), asset processing, simulation harness
```

## Contracts
- **`src/sim/types.ts`** — the simulation contract (Entity, DamageSpec, ActionSpec, FxEvent, GameEvents, InputIntent, MapData…).
- **`src/app/contracts.ts`** — presentation contracts (CameraView, ControlsView, Settings).
- Each sim module's exported signatures were fixed up-front (see file headers); implementations may add exports but must not change existing signatures.

## Simulation step (fixed 1/60 s) — `src/sim/step.ts`
1. `updatePlayer` (intent → targeting, buffer, combo, abilities, dodge, potion, cooldowns)
2. `updateAI` (enemy decisions → velocity / actions / telegraphs)
3. `updateActions` (action timers; markers fire hits)
4. `updateProjectiles`
5. `updatePhysics` (locomotion × modifiers, knockback decay, collision, separation)
6. `updateStatuses` (DoT ticks) and `updateVitals` (regen, rage decay, poise recovery, flashes)
7. `updateDirector` (waves, victory/defeat)
8. time += dt, cleanup, spatial-hash rebuild

The game loop accumulates real time and runs whole steps; while `world.hitstop > 0` it decrements hitstop by real time instead of stepping (input stays buffered). Rendering interpolates `prevPos → pos`.

## Data flow to presentation
- Renderer reads entities/telegraphs/map every frame (read-only).
- `world.drainFx()` once per frame → passed to renderer, audio, haptics, HUD (`FxConsumer.handleFx`).
- Gameplay hooks (items, passives) subscribe to `world.events` (`GameEvents`) via `registerProc` (procs.ts): chance → internal cooldown → condition → effect, with `procDepth` limits preventing recursive loops. The EventBus also hard-limits nesting depth (8).

## Damage pipeline (see GAME_BALANCE.md for numbers)
`DamageSpec` → attacker scaling (increased/more by type & tags, crit) → defender: i-frames → guard/block → armour (physical, hit-size dependent) → resistances (cap 75 %, penetration) → status damage-taken multipliers → barrier → life → poise/stagger → knockback → statuses → fx/events → death.

## Coordinate system
World units = tiles. Isometric projection (2:1): `sx = (x − y) · 32`, `sy = (x + y) · 16 − z · 32` (at zoom 1, in logical points before camera transform). Depth sort key: `x + y` (then z).
