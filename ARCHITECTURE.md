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

Allowed cross-layer imports of pure (DOM-free) modules:
- `src/render/Renderer.ts` → `src/ui/hud/targetRule.ts`, so the world target ring and the HUD target frame
  always agree on the shown target. It is the only render → ui import.
- `src/render/camera.ts` → `src/input/math/layout.ts` (`computeLayout`, `ControlLayout`): the camera keeps
  the Revenant's body clear of the touch controls.
- `src/ui/Hud.ts` → `src/input/math/layout.ts` (`computeLayout`): the off-screen enemy arrows avoid the
  same controls.

At run time the shell forwards the touch layer's real layout: `InputManager.onLayout` (every relayout:
resize, orientation, control size, handedness) → `Renderer.setControlLayout` and `Hud.setControlLayout`.
Both ignore a layout whose size does not match their viewport and fall back to `computeLayout` (renderer:
the iPhone 17 Pro reference insets; HUD: its measured safe-area insets).

## Contracts
- **`src/sim/types.ts`** — the simulation contract (Entity, DamageSpec, ActionSpec, FxEvent, GameEvents, InputIntent, MapData…).
- **`src/app/contracts.ts`** — presentation contracts (CameraView, ControlsView, Settings).
- Each sim module's exported signatures were fixed up-front (see file headers); implementations may add exports but must not change existing signatures.
- Additive optional fields since M1 integration (all consumers handle their absence):
  - `FxEvent` `'text'.entityId` (damage numbers anchor to the entity's head and DoT ticks merge), `'swing'.sweepDir` (1 = right→left, −1 = left→right on screen); `Telegraph.width` is the FULL width; `DirectorState.wave` is 0 before wave 1.
  - `Entity.prevZ` — height at the start of the last step (the renderer interpolates `prevZ → z` like `prevPos → pos`).
  - `ControlsView.potion.usable` — false while the flask would be refused (full life); built from the sim's `potionUsable()`.
  - Polish round 2: `FxEvent` `{ type: 'riposte'; entityId; phase: 'ready' | 'spent' | 'expired'; pos; until? }`
    (perfect dodge; `until` = world time the window ends, set on 'ready'). The sim emits 'ready' together with a
    gold `text` info "Riposte" (`color` RIPOSTE_COLOR 0xffc94a, `entityId` = player) instead of "Evaded",
    'spent' in the step of the crit hit, 'expired' when the 1.2 s window closes unused. Consumers: the renderer's
    FxDirector (gold rim / aura / ring, gold slash on the spending hit), audio (`cue_riposte` ring, centred,
    high priority), haptics (medium, best-effort), and the shell's `RiposteGlow` → `ControlsView.riposte`.
  - Fix round: `CameraView.project?(x, y, z, out)` — allocation-free `worldToScreen` (the renderer implements it; the HUD uses it per frame when present).
  - `ControlsView.riposte?: number` — remaining fraction of the riposte window (1 → 0; 0 or absent = not armed);
    the attack button glows gold while > 0. Built only from the FX events (src/app/riposteGlow.ts).

## Simulation internals added in polish round 2
- **Riposte** (`src/sim/player/riposte.ts`): detection runs from combat-core's evade hook
  (`combat.setEvadeHook(world, hook)`, installed per world by `subscribeRevenantEvents`). A hit that would
  deal ≥ 1 (`damage.previewHitTotal`, which never draws from `world.rng`) negated by Grave Step i-frames
  (never Leap's) arms it once per dodge. **Ghost rule:** while the roll's i-frames run, a strike (melee,
  area, or a bolt passing over the spot) whose shape contains the point where the roll began also counts as
  negated (`dodgeGhost`), since the roll carries the body out of a claw's reach within ~3 frames. Ghosts go
  through `combat.notifyGhostEvade` (the evade hook only, with `ghost` = true: nothing applied, no "Evaded"
  text) and are tracked apart from real hits (a bolt's `projectile.ghostDone` flag, a local flag in the
  Gorehound dash), so the real body stays hittable once the i-frames end. A window still armed when the
  Revenant dies closes with 'expired' (`expireRiposte`, from the Revenant's `killed` handler).
  `applyRiposte` makes the next landed Grave Cleave step a guaranteed crit (no RNG draw) with +50 % stagger
  and +30 ms hit-stop (World cap 120 ms). Exports for presentation: `riposteArmed`, `riposteUntil`,
  `RIPOSTE_COLOR`, `dodgeGhost`.
- **Tier delivery** (`TIER_DELIVERY` in `src/sim/arena/waves.ts`, `deliveryRiseSeconds` in
  `src/sim/arena/state.ts`): arrival spread, husk rise time and roster multiplier per power tier (enemy stats
  never scale). Hollow trickles in over 2.3 s, Risen arrives within 1.2 s, Ascendant arrives as one 0.6 s
  surge from the two arrival points nearest the player with a 0.45 s husk rise and plain husks × 2.
- **Heavy lane** (`enemies/tokens.ts`, fix round): besides its melee / cast token, a heavy attack (Overhead
  Cleave, Gorehound charge, Ash Ring) needs the single heavy slot from its wind-up until its strike
  resolves, so heavy impacts from different attackers land ≥ 0.8 s apart (critic: two knight cleaves 0.6 s
  apart took 90 % of a Hollow life bar).
- **Routing** (`enemies/route.ts`, fix round): when a wall tile blocks the straight line to a movement goal,
  `kit.moveToward` steers toward the farthest visible tile on the shortest tile path (BFS distance field per
  goal tile, cached per map, LRU 48); props are left to the steering feelers.
- **Surge spawn spots** (`arena/director.ts`): when every arrival point is crowded, a fixed ring of offsets
  (1.1–3.5 u) around each point is tried before the raw point, so no two bodies arrive on the same spot.
- **Last stand / stuck caster** (`enemies/behaviours/caster.ts`, `summoner.ts`): when ≤ 2 enemies are left
  (arrivals still due count) and all are casters / summoners they press in instead of backing off; a cultist
  without line of fire that has not cast for 2 s rings or walks to a sampled reachable firing spot.
- **Prop slide** (`physics.ts`): the player's into-the-prop motion turns along a round prop's surface (≥ 80 %
  speed kept); enemies unchanged.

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

## Camera framing (phone landscape) — `src/render/camera.ts`
- `TILES_ACROSS` = 16 tile diamonds across the long axis (zoom ≈ 0.83 on 852 × 393 pt): the standing Revenant is ~54 pt tall (brief: 45–55 pt), a foe 8–9 u away stays on screen.
- Feet framed at 0.47 H. Goal order:
  1. **centre pull** — prefer staying 2.5 u inside the clamp range;
  2. **comfort rect** — feet in x 0.33–0.64 W, y 0.42–0.60 H (mirrored for left-handed);
  3. **bounds clamp, which wins near walls** — no screen-edge midpoint sees more than `MAP_OVERHANG` = 0.6 u beyond the floor rectangle (the old "all four corners" form would pin the camera at the centre of the 26 × 26 courtyard, which is narrower than the view);
  4. **hard rule** (the only step that may push the view further off the map) — feet in the relaxed rect x 0.22–0.78 W, y 0.30–0.70 H, and the body box (±0.7 u wide, 2.2 u tall above the feet, × ISO_Z × zoom) never overlaps the button-cluster hull, the resting joystick plus knob travel, the pause button (each + 6 pt) or the 60 pt top HUD band.
- Zones come from `Renderer.setControlLayout` (the touch layer's real layout), otherwise from `computeLayout` with the reference insets (62 / 62 / 21).
- After the spring: the hard rule plus the comfort rect widened to the goal's own framing (it narrows back at 260 pt/s); the spring is capped at 7.5 u/s, so a goal that switches sides of a control zone glides instead of whipping. The goal is a fixed point (the camera settles without creeping).
- Target lean 40 % toward the shown target (≤ 3 u, ignored beyond 12 u) and the movement lead from the player's actual motion over the last step (`motionVelocity`) are unchanged.
- Beyond the walls the floor bake paints an **outer zone** (`src/render/map/outerPlan.ts` seeded layout, `outerArt.ts` Canvas2D painters, `outerZone.ts`): sunken paving, rubble, a ruined outer enclosure behind the back walls, only low props beyond the camera-side walls, gate paths, haze lights, then a fade to `OUTER_FAR_COLOR` (#37323e) at 9 u, which is also the renderer's clear colour (no visible edge).
- HUD banners live in the top band (bottom ≤ 30 % of the screen height); the centre ~40 % is kept for the fight. When the camera frames the feet high (north walls) and the Revenant stands under a banner, the banner fades to 0.4 opacity (`src/ui/hud/bannerDuck.ts`; the head must reach 8 pt into it).

## Presentation layers (render) — draw order notes
- Floor layer: the floor bake (with the outer zone). Ground layer: baked fog → decals → **hot cracks** (`fx/ImpactMarks.ts` `marks.container`: Sundering Slam / Leap landing crack web, cooling gold → ember → dark red over 1.5 s) → telegraph fills → target ring.
- Sorted entity layer: bodies (husk claw pre-tell: raised claw + eye flare from the wind-up's first frame).
- Emissive (additive) layer: **telegraph outlines** (`telegraphs.edges`, drawn above bodies so a decal under a crowd keeps its rim), **slash accents** (`marks.air`: connecting-swing cores, the gold riposte slash), impact flashes capped near the player (`fx/flashCap.ts`: dimmed down to 0.4× within 1.5 u, shared 0.7 opacity budget; the thick additive shock front of a Slam / Leap landing is dimmed by the same proximity factor, without the budget, so a Leap landing on the Revenant does not white him out).
- Elite nameplates (`entities/nameplate.ts`) show only for the targeted elite or for 1.5 s after the elite appears.
- HUD (DOM): off-screen enemy arrows (`ui/hud/offscreen.ts`, `EdgeArrows.ts`) when ≤ 3 enemies remain in the fight, on a track 16 pt inside the safe edges and just below the 60 pt top HUD band (below the banner band while a banner shows), clear of the controls and of the Revenant's body; `Hud.setCamera(renderer)` supplies the projection (the optional, allocation-free `CameraView.project` when present).
- Pillars and statues fade to 0.35 while the Revenant stands behind them within 42 iso points of their centre line (was 26).

## Renderer robustness
- WebGL context loss (iOS memory pressure, long backgrounding): the shell pauses the run (`Renderer.onContextLost`); after Pixi restores the context the baked floor (RenderTextures, contents lost) is re-baked on the next frame (`MapView.invalidateFloor`).
- Floor bakes are cached by content (`floorBakeKey`, which includes `OUTER_ZONE_VERSION`); a run → quit → run cycle re-binds in a few ms.
- The floor bake includes the outer zone: 18 chunks for the arena (those within 2.75 u of the map at floor resolution, farther ones at half), sprites culled per chunk; the temporary outer atlas and falloff texture are destroyed right after the bake. Headless SwiftShader bake ≈ 95–230 ms (not an iPhone figure), once per session and after a context loss. The renderer clears to `OUTER_FAR_COLOR`.
- Resolution governor: steps the render resolution ×1 → ×0.85 → ×0.7 of the settings' pixel ratio (never below DPR 1) when the rolling p90 frame interval misses its budget for ~2 s, and steps back up after ~6 s of headroom. It keeps the miss rate per level; once a lower level has been measured for 8 s and its miss rate is not at least a quarter below the level above, the step is undone and the governor never goes below that level again until reset (iPhone 2026-11-28: misses did not depend on resolution). `?noGovernor` / localStorage `hc.debug.noGovernor`='1' pins it (automated tests).
- Light map (`render/lighting/Lighting.ts`): a half-resolution RenderTexture composited with a multiply sprite. Every size change makes a new RenderTexture: resizing one in place leaves the sprite's cached bounds at the old size (PixiJS re-reads a texture's frame only for `dynamic` textures or a new texture object), which on the iPhone left the darkness at portrait size after rotation.

## PWA / service worker (`src/app/serviceWorkerSource.ts`)
- Precache = every emitted file plus `public/`, fetched with `cache: 'reload'`; the cache name is a hash of all file contents. Matching ignores Vary and the query string.
- A new worker installs and WAITS; the next launch applies it before anything loads (`applyWaitingUpdate`, one guarded reload), so a running page never loses its lazily imported chunks. The previous cache is kept until only current-build pages remain.
- Update checks also run when the app returns to the foreground (at most every 30 min).

## Playtest tooling (device evidence for M1 criteria 8–10)
- **Run telemetry** (`src/app/telemetry/`): every run and soak records frame-interval histograms (whole run and per minute of played time; 10 s buckets for soaks ≤ 2 min) with fps (frames ÷ played time; never 1000 / p50, since Safari timestamps in whole ms), p50 / p95 / p99 / max, frames > 25 ms and > 50 ms, sim ms p95, shell CPU ms per frame p95 / max, draw-call p95, requestAnimationFrame callbacks per played second (≈ 120 on a 120 Hz display behind the 60 fps cap); a wall-clock timeline (every frame ≥ 100 ms as a `hitch` with its CPU time, governor steps and undos, audio state, pause with reason, hidden / shown, context lost / restored, soak loops, wake lock); per-wave clears, damage, flasks, dodges, ripostes; hits taken by attacker and attack id (telegraphed or not); every death with attacker, attack, damage, life before, and whether a telegraph from that attacker ended within 1.5 s before; device and settings snapshot.
- **Draw calls** come from one shared `GlDrawCounter` attached during play; the perf overlay reads the same counter.
- **Reports** (`telemetry/report.ts`): compact Markdown matching PLAYTEST_LOG.md. "Copy playtest report" on the pause menu and the results screen (`navigator.clipboard.writeText` inside the tap; if blocked, the report screen opens with the text selected). The last 10 reports are stored in localStorage `hc.reports` (versioned, A/B slots; `src/persist/reports.ts`) on run end, pause, backgrounding and copy, and listed under Settings → Device tests.
- **Performance soak** (`src/app/soak.ts`, `autoplay.ts`): Settings → Device tests (5 / 15 / 30 min), autoplays The Ascendant wave 10 in a loop at the current effects setting, requests a screen wake lock (one request in flight at a time; a URL-started soak retries it on the first tap), and ends with a thermal verdict (STABLE / DRIFT / THROTTLED; STABLE at the frame cap is flagged as not ruling out throttling) and a 60 fps check. The world swap between loops is timed (timeline `loop N · swap X ms`, report `loop swap max / mean`) and the frame clock is kept across it, so the swap frame counts in the frame statistics. Each soak loop shortens the intro countdown to 0.8 s by setting `world.director.countdown` from the shell (soak worlds only). Soaks never write lab records.
- **Report extras (fix round):** `launch:` (navigator.onLine + service-worker control; "OFFLINE from the service-worker cache"), settings provenance (`describeSettingsLoad`: slot, save #, fallback / migration), riposte near misses (a telegraphed hit landing ≤ 0.6 s after a Grave Step began = early; a Grave Step ≤ 0.3 s after one = late), and per wave the chase tail ("last 3 foes s": from ≤ 3 foes left to the clear). Backgrounding stores the report once (onHidden), a menu pause stores it in `pause()`.
- **Build id**: `__BUILD_ID__` (vite.config.ts define, declared in `src/env.d.ts`): `<short git hash>[+] · YYYY-MM-DD HH:MM UTC`, `+` = uncommitted changes, `dev` without git. Shown on the title screen, in Settings and in every report.

## Debug URL parameters
`?noGovernor` (pin resolution), `?perf=1|0` (perf overlay; otherwise Settings → Show performance stats), `?startWave=N` (2–10: lab runs open on wave N and are not recorded; used by the smoke test), `?soak=1` (start a performance soak at boot; without a tap the wake lock request fails), `?soakMinutes=N` (0.1–120: soak length in minutes of played time, overrides the chosen length).
