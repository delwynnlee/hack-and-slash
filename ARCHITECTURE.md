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
| Persistence | Versioned JSON in localStorage, A/B slots + checksum, migrations; manual export/import | Survives updates; corruption-resistant. **IndexedDB is not used in M2** (worst case ≈ 1.79 M chars fits WebKit's ≈ 2.5 M budget; the synchronous API fits the `pagehide` flush, which IndexedDB transactions do not reliably finish on iOS). Revisit when one doc > 512 K chars, the total > 2.0 M, or a measured save > 8 ms on the phone (docs/M2_SPEC.md §8.6). |

## Layers

```
src/core      math, seeded RNG, typed event bus           (no deps)
src/sim       simulation: World, entities, combat, AI…    (depends on core only — NEVER on render/input/audio/ui)
src/content   data definitions (enemies; M2 items, loot, dungeons, classes)   (depends on sim TYPES)
src/meta      M2: pure profile operations and documents (HeroDoc, AccountDoc, RunDoc, StashDoc, ProfileView)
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

**M2 import rules** (docs/M2_SPEC.md §2.1; enforced on the real import graph by `tests/arch-boundaries.test.ts`):
- `src/sim` imports only `src/core`, `src/sim` and `src/content` — never render / input / audio / ui / app / meta / persist; no
  `Math.random()` in sim. Items enter the sim only through `HeroSpec` and leave it only through `LootSink`.
- `src/content` imports sim **types** only (a `types.ts` file or a type-only import).
- `src/meta` is pure: it may import `src/core`, `src/sim/items/**`, `src/sim/loot/types.ts`, `src/sim/loot/ledger.ts`
  (`createLedger` for a new HeroDoc; the test keeps ledger.ts to core, content and sim `types.ts` imports, so it never
  pulls in a World), `src/sim/loot/snapshots.ts` (Inc 2 W0, lead: the floor ground merge of RunDoc.ground — same purity
  rule, checked by the test), `src/sim/hero/types.ts`, `src/sim/dungeon/types.ts` and `src/content/**`; never `sim/world`, render,
  ui, input, audio, app or persist. So C's pure `meta/profile` creates HeroDocs itself. (Inc 3 W0: `src/sim/items/powers/**`
  reaches `sim/combat`, so meta never imports it — a documented rule, not yet an arch-test case.) The hero sheet in `ProfileView`
  comes from `heroSheet(level, equipped, areaLevel)` in `src/sim/items/estimate.ts` (pure, a sim → sim import), so meta
  never imports `sim/hero/derive` or `sim/player`.
- `src/persist` may import `src/app/contracts.ts` (Settings) and `src/meta/types.ts` (its types and its two constants
  `BAG_SIZE` / `RECOVERED_MAX`; the test keeps that file to types, type-only imports and numeric constants), and, as
  types only, `src/sim/items/types.ts` and `src/sim/types.ts`.
- `src/ui` never imports `src/render` (icons arrive through the injected `ItemIconProvider`); it may import `src/sim/**`
  (read-only accessors), `src/content/**`, `src/app/contracts.ts`, and `src/meta/types.ts` (types and the same two
  constants, e.g. the bag grid's `BAG_SIZE`). **`ProfileView` is declared in `src/meta/types.ts`**; `src/app/profile`
  builds it.
- render may import `src/sim/**` (read-only accessors), `src/content/**` (pure data: `content/items/iconManifest.ts`
  for ManifestIcons, per-family painter parameters for ProceduralIcons) and `src/app/contracts.ts` (also where
  `BakeProbeResult` is declared, so D's `render/probe/bakeProbe.ts` needs no ui import); input / audio may import
  `src/sim/types.ts` and `src/app/contracts.ts`; `src/app` and `src/*.ts` (the shell) may import anything.
- Every relative import must resolve to a `.ts` file (TypeScript's Bundler rules, including `'./x.js'` → `x.ts`) or name
  an asset (CSS, JSON, images …); the test fails otherwise, so no import escapes the rules by its spelling. The
  `Math.random` check scans every file under `src/sim` (also `Math['random']` and `const { random } = Math`).
- **Frozen allowlist:** the cross-layer imports that existed at the M2 W0 tag and break these rules are listed in
  `tests/fixtures/arch-allowlist.json` (19 entries: `ui/UiManager` → `app/buildInfo`, `app/soak`, `persist/*`;
  `ui/screens/TitleScreen` → `app/buildInfo`, `persist/records`; `ui/screens/ResultsScreen` → `persist/records`;
  `ui/settings/*` → `persist/*`; `ui/overlays/InstallHint` → `persist/storage`; `ui/hud/offscreen` →
  `input/math/layout`; `ui/preview` → `input/InputManager`, `persist/*`; `render/Renderer` → `input/math/layout`). The
  test fails on any new one and on any listed entry that no longer exists, so the list only shrinks. **Adding an entry is
  a lead change recorded here.**

At run time the shell forwards the touch layer's real layout: `InputManager.onLayout` (every relayout:
resize, orientation, control size, handedness) → `Renderer.setControlLayout` and `Hud.setControlLayout`.
Both ignore a layout whose size does not match their viewport and fall back to `computeLayout` (renderer:
the iPhone 17 Pro reference insets; HUD: its measured safe-area insets).

## Contracts
- **`src/sim/types.ts`** — the simulation contract (Entity, DamageSpec, ActionSpec, FxEvent, GameEvents, InputIntent, MapData…).
- **`src/app/contracts.ts`** — presentation contracts (CameraView, ControlsView, Settings; M2: ItemIconProvider, FeatureId / FeatureView).
- **M2 contract files** (created in the W0 step; after W0 a change to `src/sim/types.ts`, `src/app/contracts.ts`,
  `src/sim/step.ts`, `src/input/types.ts`, `src/ui/types.ts`, `src/ui/screens/Screen.ts` or `src/app/session/types.ts`
  is a written request to the lead, additive only): `src/sim/items/types.ts`, `src/sim/loot/types.ts`,
  `src/sim/dungeon/types.ts`, `src/sim/hero/types.ts`, `src/meta/types.ts`, `src/app/profile/types.ts`,
  `src/app/session/types.ts`, `src/ui/types.ts`. See "Milestone 2 architecture" below.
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
6. `updateStatuses` (DoT ticks), **M2 Inc 3** `updateFields` (`src/sim/fields.ts`: ground fields — ember lanes, rifts,
   motes; a no-op for worlds without fields, the lab) and `updateVitals` (regen, rage decay, poise recovery, flashes)
6a. **M2** `updateLoot(w, intent)` (`src/sim/loot/runtime.ts`): the dead-source sweep (every registered loot source that is
   dead and not yet rolled), then pickup, gather, magnet, landing — a no-op for worlds without `installLoot` (the lab)
7. `updateDirector` (waves, victory/defeat) — the lab director; a no-op outside the lab
7a. **M2** `updateDungeon(w, dt)` (`src/sim/dungeon/director.ts`): room director, interactables, exits; sets
   `enemiesAlive` / `enemiesRemainingInWave` every step — a no-op unless `director.mode === 'dungeon'`
8. time += dt, cleanup, spatial-hash rebuild (cleanup never removes a registered loot source before 6a swept it)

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

## Milestone 2 architecture (contract-first step W0, 2026-11-28; docs/M2_SPEC.md §2)

The contracts below exist at the W0 tag `m2-inc1-contracts`, mostly as documented stubs. Behaviour that is not built
yet is marked with the SPEC section, the increment and the stream that lands it.

### Three kinds of state
| State | Lives in | Lifetime | Serialised |
|---|---|---|---|
| World | `src/sim` World + per-world WeakMap side tables | one chamber (chamber presentation) or one floor (floor view) | no: rebuilt from a checkpoint |
| Run checkpoint (`RunDoc`) | `src/meta` + `src/persist/run.ts` | one expedition | yes, at safe points |
| Profile (`HeroDoc`, `AccountDoc`, `StashDoc`) | `src/meta` + `src/persist` | forever | yes |

### Read-only sim accessors
Render and UI read M2 sim state only through accessors: `lootView(w)` (ground items, currency piles and a version,
`sim/loot/runtime.ts`), `interactables(w)` (`sim/dungeon/director.ts`), `dungeonHud(w)` = `w.director.dungeon`
(DungeonHudState, written by the room director every step). The shell saves `lootLedger(w)` at safe points. Toasts and
FX use the FxEvents `loot` (with the item `uid`, so a toast can show the ProfileView ▲ / ▲▼ marker) and `currency`
(`drop` / `pickup` / `convert`). At W0 these accessors are documented stubs (null / empty); A and B fill them in Inc 1.

### Injected icon provider
`ItemIconProvider` (`src/app/contracts.ts`) is implemented in `render/icons` (ProceduralIcons; ManifestIcons behind
`manifestIcons`) and injected into the UI by the app (`UiManager.setItemIcons`). One cached bitmap per `keyOf(req)`;
the UI gives every cell, the doll strip, the tooltip and each toast its own 120 × 120 px canvas and `drawImage()`s the
shared bitmap into it (a DOM node can only be in one place, and `cloneNode()` does not copy canvas pixels); while
`icon()` is null it draws the category silhouette and redraws on `onReady`. Painting is sliced by a frame budget (iOS
has no idle callbacks). The 46 generated tier-I icons live in `public/icons/items/base/` (precached by the service
worker); procedural icons are the fallback per key. ManifestIcons reads its key → PNG table from
`src/content/items/iconManifest.ts` (D; render → content is allowed). **The single-file build copies `public/` too**
(`dist-single/icons/items/base/` exists), but the shared single HTML must never depend on side files, so
`Features.enabled('manifestIcons')` is false whenever `__SINGLE_FILE__` is true (`SIDE_FILE_FEATURES` in
`src/app/features.ts`) and the app builds only ProceduralIcons there. (ProceduralIcons / ManifestIcons land in Inc 1,
stream D.)

### Bag control visibility (SPEC §2.4, §7.3)
`ControlLayout.bag` is always computed (beside pause, mirrored) but is shown and hit-testable only while the shell's
`ControlsView.bag` is non-null (never in the lab). Everything that avoids the controls learns it through one channel:
the shell (F) calls `Renderer.setBagShown(on)` (camera keepouts, D) and `Hud.setBagShown(on)` (off-screen arrow track and
the target frame's `--hud-clear-r`, E) with `ControlsView.bag != null` whenever that changes. Neither is ever called in
the lab, so lab framing and arrows are unchanged; `render-camera-framing` (D), `input-bag-layout` (F) and
`ui-hud-dungeon` (E) guard it. At W0 both methods only store the flag.

### Sessions (`src/app/session/types.ts`)
The shell (`Game.ts`) keeps the loop, input, pause, context loss, frame statistics, telemetry polling and screens and
holds at most one `GameSession`; it implements `SessionHost` (`launchWorld(world, LaunchOpts)` returning the swap ms,
`beginTelemetry` / `closeTelemetry` / `report`, `enterResults`, `quitToTitle`, `detach`, `ui`, `renderer`, `audio`, `stats`,
`features`, `profile`, `now`). The M1 lab run and the soak were moved into `session/LabSession.ts` and
`session/SoakSession.ts` with **no behaviour change** (the lab golden hashes and every M1 smoke pass, including the soak
pass, prove it); new modes are new files (`CourtyardSession`, `ExpeditionSession`). Hooks run at the M1 points:
`intent(w, sampled)` once per fixed step (the soak returns its bot's decision), `afterFrame(now, intervalMs, fx)` at the end
of a played frame (the M1 run-end check), `afterStats(now, intervalMs)` after the frame statistics (the M1 soak clock).
`LaunchOpts.clock`: `'reset'` (new run: fresh timing and frame stats), `'keep'` (soak loops: the frame clock is kept so the
swap frame counts; telemetry re-attached with the swap time), `'transition'` (chamber swaps: the next frame runs one
SIM_DT — no 0.25 s catch-up burst — and is **tagged and kept out of the frame statistics**; report v3 reports it in its own
transition bucket). One rendered frame samples input once; catch-up steps see the held state with edges cleared
(`src/app/intentEdges.ts`, incl. the M2 `pickupId` / `pickupNearest`).

### Feature flags (`src/app/features.ts`)
`FEATURES: Record<FeatureId, 'off' | 'preview' | 'on'>`, one line per feature (lead-owned values); a bad increment is
hidden with a one-line commit to `'preview'` or `'off'`, never a revert, and hidden features keep their saves.
Preview opt-ins live in localStorage `hc.preview` (a JSON array of ids, not a SaveStore; the key is frozen in
`tests/fixtures/content-ids.json`) and are toggled in Settings → Device tests → Preview features, so they work in the
installed Home Screen app. Inc 1: `courtyard` was `'preview'` at the contract tag (nothing half-built reachable from
the title while the streams merged) and is `'on'` since the Inc 1 integration, after the spoils smoke pass (ruling
r2.1); `manifestIcons` is `'on'` (owner Q1 = yes) except in the single-file build; everything else off.

### Loot and XP: the sweep (SPEC §4.2; lands in Inc 1, stream A — at W0 step 6a calls a no-op `updateLoot`)
The loot runtime subscribes `killed` with `w.events.on` (never `registerProc`, whose depth guard ignores proc kills and
whose 64-per-step budget can saturate), and step 6a sweeps the per-world source registry every step, rolling every
registered source that is dead and not yet rolled, because the EventBus silently drops emits nested ≥ 8 deep. XP is
granted on the same two paths, once per source key per run (`ledger.rolledKeys`).

### RNG streams, drop keys and item uids (docs/M2_SPEC.md §2.7)
- `src/core/rng.ts`: `hash32(...parts)` (a uint32 mix for keyed stream seeds) and `hashString64(s)` (two independent 32-bit
  lanes — FNV-1a and a murmur3-style mix — as 7 + 7 base-36 digits, ≈ 64 bits).
- Planned seeding (SPEC §2.7; lands with streams A, B, C in Inc 1–2; `hash32` / `hashString64` exist since W0):
  `world.rng` = `hash32(runSeed, descent, floor, roomId, visit, ledger.attempt)`; loot = `new Rng(hash32(ledger.seed,
  ledger.run, hashString(ref.key), rollIndex))`; anchors `hash32(ledger.seed, 0xA7C4)` once at hero creation; floor
  generation `hashString('oss:' + GEN_VERSION + …)`; the Forge stream is account state; uid = `hashString64(ref.key + ':'
  + rollIndex)`.
- Drop keys name a source once per run and never carry the death attempt (`'cy:<run>:p<pack>:e<spawn>'`,
  `'o:<run>:d<d>:f<f>:r<room>:s<spawn>'`, `…:chest1`, `…:urn`, `…:vigil`, `…:secret`). Loot never draws `world.rng`, so
  loot never shifts combat; new M2 code draws `world.rng` only when its stat or power is non-zero (the lab stays
  bit-identical).

### Saves (docs/M2_SPEC.md §8)
Status since the Inc 1 integration: `hc.account` and `hc.hero.<heroId>` (C: `persist/account.ts`, `persist/hero.ts`,
`app/profile/ProfileService.ts`), the SaveStore write-path cache, frame-spread safe points, reconcile, the quota guard
and the reports cap are implemented and auto-tested (persist-*, reconcile); `hc.run.` lands in Inc 2 and `hc.stash` in
Inc 4. Exactly-once currency (`meta/wallet.ts`): world pickups go into the hero's open `CurrencyBatch`
(`HeroDoc.unbanked`, written with the ledger whose `rolledKeys` produced them); a successful hero write seals the batch;
the next account write banks every sealed batch (`wallet += amounts`, `AccountDoc.banked[heroId] = seq`) and the hero
then drops banked batches; reconcile banks any stored batch the stored account has not seen. Without that pair the
hero-then-account write order would lose or double currency on a crash between the two writes. A NEW hero is written account-first (the account names
the hero id, then the hero doc), and a load keeps the account's hero id when its document is missing (otherwise the hero
document would be orphaned). Both `hc.account` and the `hc.hero.` prefix are frozen in `tests/fixtures/content-ids.json`.
- Stores (all `SaveStore`): `hc.settings` (v1), `hc.records` (v1), `hc.reports` (v1, ≤ 150 K per slot), `hc.account` (v1),
  `hc.hero.<heroId>` (v1), `hc.run.<heroId>` (v1, Inc 2), `hc.stash` (v1, Inc 4). Tester profiles (Inc 4) prefix their four
  docs with `hc.p<n>.`; the Owner profile keeps the unprefixed keys; `hc.settings`, `hc.records`, `hc.reports` are shared.
  `hc.dev.` is the debug namespace. Non-SaveStore keys: `hc.preview`, `hc.ui.installHintDismissed`, `hc.swReloadAt`,
  `hc.debug.noGovernor`.
- **Settings additive rule:** additive Settings keys never bump the version (it stays 1): `sanitizeSettings` fills a
  missing key from `DEFAULT_SETTINGS` and drops unknown keys, so an M1 build reading an M2 slot keeps every M1 value; a
  breaking change bumps to 2 with a migration. The real M1 slot strings are frozen in `tests/fixtures/saves/m1/`.
- **Write order** — destination before source (pickup → hero then run; salvage → account then hero; stash move → stash
  then hero); a failed destination write rolls the change back in memory. **Safe points only** (room clear, transitions,
  boss phase start, menu open / close, Chapel actions, `pagehide` / hidden). **Frame spreading:** a gameplay safe point never
  writes in the frame that raised it; the writes run one document per frame from the next frame on (hero → run → account
  → stash); transition safe points write inside the fade; `pagehide` / hidden flush every dirty doc synchronously.
  M2 target for reports (SPEC §8.4; streams C and F, Inc 1): written only from the results screen, the pause menu,
  hidden / pagehide and Copy, never during play. Today (M1 shell, unchanged by W0) a lab run's report is stored on the
  first frame after the run ends, before the results screen opens.
- `HeroDoc.ledger` is the only source of `run` / `attempt`; a RunDoc whose `run` differs is stale (Inc 2: discarded, its
  ground rescued, only when an expedition is resumed or started — never at load, SPEC §8.2 r2.6). `reconcileProfile` runs on
  every load. Content ids are frozen by `tests/fixtures/content-ids.json` (additions only).

### Doors and walls (SPEC §6.10; lands in Inc 2, streams B and D)
`MapData.wallMask` is the static wall layout (door tiles are floor); doors toggle `map.solid` only (physics, LOS and
projectiles read it live). Every render read of walls goes through `staticSolid(map) = map.wallMask ?? map.solid`
(`render/map/staticSolid.ts`), so a context-loss rebake during a sealed fight bakes the same floor; `invalidateRoutes(map)`
clears the BFS cache on door changes. Inc 2 W0 status: `staticSolid` and `invalidateRoutes` exist in their final form;
the W0 rectangle stamp fills `wallMask`; D migrates the render reads (MapView, `floorBakeKey`, decals, buildWalls,
`outerPlan.ts`, `Renderer.mapBounds`) and B calls `invalidateRoutes` from the director (Inc 2, streams D and B).


## Milestone 2 Increment 1 integration (2026-11-28)

What the integration wired or changed beyond the streams' own reports (additive only; no lead-owned contract file —
`sim/types.ts`, `app/contracts.ts`, `sim/step.ts`, `input/types.ts`, `ui/types.ts`, `ui/screens/Screen.ts` — needed a change):
- **Opening urn, first 5 runs (SPEC §1.3):** `rollDrops` now builds the urn item with `buildUrnItem`
  (`sim/loot/drops.ts`): the ordinary floored roll is kept when it already compares as ▲ against the hero's loadout at
  roll time (C's `compareDeltas`, empty slots against their starter baseline), otherwise up to 12 keyed constructions
  (`hash32(seed, run, hashString(key), rollIndex, URN_BUILD_SALT + k)`, one useful prefix + one useful suffix on an
  empty-or-Common slot) are tried, with a margin (best axis ≥ +4 %, worst > −1.5 %) so a level-up before the compare keeps
  the ▲. The plain floored roll alone compared as ▲ only about a third of the time. `RollReport.urnRebuilt` /
  `urnFallbacks` count it (optional fields). Tested in `tests/loot-urn-upgrade.test.ts`.
- **One ▲ rule:** `compareVerdict(strike, toughness)` lives in `sim/items/interesting.ts`; `meta/view.ts verdictOf`
  delegates to it, and the urn check uses it too.
- **ProfileService.firsts?()** (optional member, `app/profile/types.ts`): the hero's lifetime C2 firsts
  (`HeroDoc.firsts`); report v3 prints them as the SPEC §9 line `firsts (play time, mode): …` above the per-run line
  (`M2Sources.heroFirsts`, `M2Report.heroFirsts`).
- **ProfileService optional members** (C, recorded here per SPEC §2.9): `attachWorld`, `syncLedger`, `pump`,
  `onVisible`, `saveStats`, `storageUsage`, `firsts`, and `beginRun(mode, areaLevel?)`. The W0 in-memory stub
  (`stubProfile.ts`) is deleted; the shell uses `createProfileService` only.
- **FxEvent `loot` 'reveal'** now carries `method` (the field already existed), so a tap reveal's haptic fires once
  (in the touch-down) and the frame loop's best-effort pulse skips it.
- **LootView.version** bumps when a room's items are queued for gather, so the label layout drops them at once.
- **Template legend (SPEC §6.3):** bones `u`, candles `v` (`sim/dungeon/template.ts PROP_LEGEND`); `a`–`d` stay the spawn
  groups.
- **Test heroes** (`tests/helpers/dungeonWorld.ts`, `tests/balance/runner.ts`) wear the starter Rusted Greatsword (the
  weapon slot is never empty); C's weaponless 9–15 fallback in `heroStatSheet` stays for specs without a weapon.
- **Frozen ids:** `tests/fixtures/content-ids.json` refreshed (additions only): bases, affixes, named items, loot
  sources, courtyard motifs and encounters, and the storage keys `hc.account` / `hc.hero.<id>`.
- **Flag:** `FEATURES.courtyard = 'on'`; the spoils smoke pass no longer opts in through `hc.preview`.

## Milestone 2 Increment 1 fix pass (2026-11-29, QA + critic)

Additive only; no lead-owned contract file changed.
- **Item uid** = `itemUid(ledger.seed, ref.key, rollIndex)` = `hashString64(seed + ':' + key + ':' + i)` (`sim/loot/drops.ts`,
  SPEC §2.7 r2.3). The seed salt keeps uids unique across heroes, devices and a hero re-created under a kept id.
- **SaveStore `refuseExternalWrites`** (`persist/save.ts`; on for `hc.hero.<id>` and `hc.account`): the store remembers
  the highest sequence number it loaded or wrote; when a save's full read finds a higher one (another tab wrote), it
  refuses this and every later write (`conflict`), and ProfileService turns read only. Settings / records / reports
  keep last-writer-wins. `SaveStore.lastWriteChars` gives the written record's size (no second encode).
- **ProfileService:** a failed write leaves its document dirty (retried at every safe point); a rolled-back
  operation resets the ledger signature; play time accumulates in a number and enters the doc at write time.
- **`persist/items.ts sanitizeItem`:** unknown rarity / condition / source values are kept in `item.preserved` and
  restored by a build that knows them; unknown flags are kept.
- **`sim/hero/sheet.ts hasUsableWeapon`:** a worn weapon of an unknown base counts as no weapon (applyLoadout too).
- **LootLayer icon textures** go through `render/loot/iconCache.ts` (LRU, 16; a texture an active flight draws is never
  destroyed; cleared entries are retired until their flight lands).
- **Loot runtime:** gather waits `GATHER_HOLD_SEC` (1 s) after a fresh drop lands; filter-hidden items leave the gather
  queue; `collectAll` takes the best items first; bag-full refusals count once per item (`LootState.bagFullRefused`).
- **Courtyard:** `COURTYARD_PACING.clearFlaskRefill` / `clearHealFrac` (the breath after each clear but the last);
  the room label reads "Open the reliquary" while it waits.
- **CourtyardSession** closes the run recorder on the frame after the run end; `end()` during the banner keeps the result.
- **UI:** tooltip affixes first, potency note once, no reach in Inc 1; grey compare deltas under ±3 %; ▲-first
  preselection; `RoomLabel` compares fields (no key string per frame). Report v3 taps bag→equip count the bag press.

## Milestone 2 Increment 1 fix round 2 (2026-11-29, second adversarial QA)

Additive only; no lead-owned contract file changed except the optional `RunSummary.encountersCleared` (`ui/types.ts`).
- **Gather hold:** a queued fresh drop stays `ground` (labelled, tappable, walk-over) until `landAt + GATHER_HOLD_SEC`,
  then `updateGather` sets it `gathering` with a view version bump; the queue drops only `taken` heads. `refilter`
  removes newly hidden items from `gatherQueue`; `enforceCap` skips queued Commons. `collectAll` emits a `currency`
  pickup FX per banked pile.
- **Courtyard breath** heals through `combat.heal()` (heal FX, `healed` event); a refill to full sets `potionFill = 0`.
- **ProfileService.load:** when the account names a hero with no usable document, the store loaded in the same call is
  kept (its known sequence makes a second instance's first hero write a conflict).
- **Results:** `RunSummary.encountersCleared` (courtyard: `roomsCleared`); `ResultsScreen.courtyardEncounters(s)`.
- **debugQuery.param:** a malformed escape returns the raw value (never throws).
- **Camera / labels:** `FramingCircle.hit` and `ZoneCircle.hit` carry each control's touch hit radius; label fading and
  item-circle offering use `max(r, hit)`; camera framing still uses `r` only.
- **HUD / tooltip:** dungeon-mode target frame reserves 106 pt either side of centre; affixes follow the rarity line;
  one-row compare line with ellipsis; `Hud.updateEdgeArrows` clears its rarity map only when non-empty.

## Milestone 2 Increment 2 — W0 delta (2026-11-30; docs/M2_INC2_HANDOFF.md)

Contracts for "The Ossuary", additive only. Behaviour marked **planned** here was built during Inc 2 by the stream named
(see "Milestone 2 Increment 2 — integration and QA fix round" below for what changed on the way); the rest existed at the
`m2-inc2-contracts` tag. The rulings R1–R23 of the hand-off are summarised here.

### Dungeon frames, ids and side tables (B; SPEC §6.1, §6.5, §6.10)
- **Floor frame:** every position in a `DungeonLayout` is a FLOOR tile coordinate (`floorMap` frame: `16 · cellsW + 2`
  tiles, a 1-tile rock border; cell (cx, cy) starts at `1 + 16 · cx`; `content/dungeons/ossuary/recipe.ts OSSUARY_GRID`).
  A chamber map is the room's footprint plus one tile per side; `mapDungeonInfo(map).origin` is the floor tile of its (0, 0).
  World positions are in the world's map frame; `RunDoc.ground` is floor-frame (the session converts).
- **Side tables** (`sim/dungeon/layout.ts`, like `arenaLayout`): `roomMap` / `floorMap` (`sim/dungeon/stamp.ts`) register a
  `MapDungeonInfo` { layout, presentation, roomId, origin, room rects } per MapData; `dungeonLayout(map)`,
  `mapDungeonInfo(map)`, `roomIdAt(map, x, y)` read it; unregistered maps (lab, courtyard, probe) answer `undefined` / −1,
  so every reader keeps its M1 behaviour there. W0: the stamp is a deterministic rectangle stamp (12 × 12 interiors, 2-wide
  door lanes, theme 'ossuary', wallMask); **planned (B):** the template stamp with the same frames and tables.
- **Ids:** door id = Edge id (both sides); chest ids unique per floor; fonts, stairs, gate, trapdoor, ladder by room id;
  interactables are identified by (kind, id, roomId): a floor world lists each door once per side under the same edge id,
  and the 'interact' FxEvent / `interacted` event carry an optional `roomId` that the Ossuary director always sets.
  **Spawns** = plan spawn indices (the `s<n>` of the drop key), never socket ids.
- **Drop keys** (`sim/dungeon/keys.ts`): `'o:<run>:d<d>:f<f>:r<room>:s<n>'`, `…:r<room>:chest<id>`, `'o:<run>:d<d>:f1:urn'`,
  `…:f<f>:secret`, `…:f3:vigil`. **Seeds** (`sim/dungeon/flow.ts chamberSeed`): `hash32(runSeed, descent, floor, roomId,
  visit, attempt)`; `exitTarget(exit)` maps a director exit to the next world (shared by F's session and B's dungeon.sim).
- **Versions:** `GEN_VERSION` and `dungeonVersions()` in `sim/dungeon/generate.ts`; `ENCOUNTER_VERSION` in
  `content/dungeons/ossuary/encounters.ts` (single source, SPEC §14). `generateFloor` is the W0 stub returning the authored
  floors (`content/dungeons/ossuary/fallback.ts` = `tests/fixtures/layouts/floor<N>.json`); **planned (B):** the generator.
- **Director (planned, B):** `startDungeonRoom` places the hero the session created, from `RoomStart.arrival`; deaths are
  phase 'defeat' with no exit (the session rises the hero); floor view: doors never set an exit; the director emits the
  dungeon sounds beside its 'interact' FX. W0 stubs: HUD state and interactable views only; `roomProgress` echoes the
  RoomStart (its arrival and door; a floor world adds `presentation` and the rooms it entered); `cancelExit` clears the
  exit; `takeInWorldExit` returns false.

### Expedition checkpoint (C; SPEC §8.2, §8.5)
- `RunDoc` v1 is final (`meta/types.ts`): the SPEC §8.2 fields plus `rooms.killed` (kills of uncleared rooms other than
  the current one), `rooms.visits`, `current.arrival`, `current.visit`, `floorStats`. `ExpeditionStats` is final. Store
  `hc.run.<heroId>` (`persist/run.ts runKey`, version 1; the store itself is **planned, C**), written hero → run → account.
- Pure ops in `meta/expedition.ts` (W0 bodies, C refines): `newRunDoc`, `checkRunDoc` (none / stale / shifted / replan /
  exact), `roomStartOf`, `enterRoom` (the room left keeps its kills in `rooms.killed` while uncleared), `recordRoom` (a
  floor world — `RoomProgress.presentation 'floor'`, never `RunDoc.presentation` — replaces `ground` with its whole floor
  and moves `current` to the hero's room, entered as `RoomProgress.arrival` / `fromDoor`), `recordDeath`, `nextFloor`,
  `shiftRunDoc`, `replanRunDoc` (drops the kills of uncleared rooms), `rescueGround` (Rare+ first into `recovered`).
  Versions enter meta as a `DungeonVersions` parameter (meta may not import generate.ts). Kill switch: `load()` never
  discards a RunDoc; staleness is judged on resume / start only.
- `ProfileService` gains OPTIONAL expedition members (`beginExpedition`, `resumeExpedition`, `checkpoint`, `runInfo`,
  `noteDeath`, `enterFloor`, `completeFloor`, `endExpedition`, …; **planned, C**); `ProfileView` gains OPTIONAL `progress`,
  `expedition`, `lastExpedition`, `forgeAvailable`, `enhanceQuote`, `salvageQuote` (ui reaches the Forge maths only
  through them and `content/items/rules.ts ENHANCE_COSTS`).
- Forge (`meta/forge.ts`): `enhanceCost` / `canEnhance` final; Enhance writes hero first, account second, spends only the
  banked wallet (**planned, C**: `enhanceItem`).

### Loot, items and hero (A, C; SPEC §3.6, §4.8)
- `ACTIVE_POOL = 'inc2'` (SPEC §14 bump): off-hands drop while every Inc 1 weapon is two-handed, so `meta/view.ts
  compareItem` gives an off-hand refused under the two-hander verdict 'same' (never ▲, like `isInterestingRare` and the
  urn) and `ui/items/grid.ts preselectUid` ranks items Equip accepts first (W0 review fix). `LootInit.groundCap` (24 per
  chamber, 64 per floor world); `settleLoot(w)` before a swap (**planned, A**); `sim/loot/snapshots.ts` merges a room's
  ground into the floor's (≤ 16 per room, ≤ 40, Rare+ first; a floor world's checkpoint replaces it instead).
  `refillPotions` (the Ichor Font), `enhancePreview`, `ENHANCE_COSTS`.
- `strikeResolved` (A emits it in Inc 2, **planned**): one emit per strike resolution with the strike's centre and tags
  (Earthsplitter per fissure segment); B's trapdoor reveal reads 'slam' strikes within 1.6 u.
- `heroEquipmentVisuals` (C, W0 stub = the Hollow look; **planned, C:** `applyLoadout` writes `e.vis.equipment` for D's rig
  parts; `vis` is outside the lab hash).

### Presentation and shell (D, E, F)
- Render (D): `staticSolid`; `BakeStats` gains `key`, `presentation`, `lastCached`, `residentFloors`, `stream`, `entryBakeMs`,
  `liveChunks`; `Renderer.streamChunks(frameWorkMs)` and `markTransitionFrame()` are W0 stubs (**planned, D:** the chamber
  bake LRU 2 → 1 within 48 MB, the sparse floor bake, the rock plan `OUTER_ZONE_VERSION 4`). `BakeProbeResult.floorGate`
  (`app/contracts.ts`) carries the SPEC §6.1 gate numbers of the sparse-floor probe.
- UI (E): `ScreenId 'stairs'`; `UiCallbacks.onStairsDescend`, `onLeaveIt`, `getFloorMap` (+ `FloorMapInput`, `StairsSummary`,
  `ExpeditionResultView`, `ChapelOpenOpts`); `UiManager.showChapel` / `showStairsSummary` W0 stubs and `setRunKind('expedition')`;
  `Settings.lastDescent` (hidden, additive, version 1). The floor map's "seen" rule lives in E's model. **Planned (E):**
  Chapel, Forge, stairs, floor map, expedition results.
- Shell (F): `ExpeditionSession` skeleton (`app/session/ExpeditionSession.ts`, not constructed yet); OPTIONAL
  `SessionHost.fade`, `suspend`, `unsuspend`, `enterChapel`. **Planned (F):** transitions (fade 160 / 220 ms around
  `launchWorld(…, { clock: 'transition' })`, saves hero → run → account in the frames after the swap), stairs, trapdoor,
  death rise, Rest / Continue, the floor-view variant, report v3 room logs, the smoke "ossuary" pass.
- Flags: `ossuary`, `forge`, `floorView` are `'preview'` (Device tests opt-in only); the single-file build forces off only
  side-file features. Audio: two more stub SFX ids (`trapdoor_hollow`, `room_bell`).

## Milestone 2 Increment 2 — integration and QA fix round (2026-12-01)

The W0 section above lists the contracts; this section records what changed when streams A–F were integrated and after
the integrated adversarial QA round (32 confirmed findings) and its verified fix round. Every **planned** marker in the W0
section is now built unless stated otherwise here. `ossuary`, `forge` and `floorView` stay `'preview'`.

### Shell and session (F; `src/app/session/`, `src/app/floorView.ts`)
- `ExpeditionSession` drives one expedition: chamber transitions (fade 160 / 220 ms, the swap in the black with clock
  `'transition'`), the floor-view variant (`takeInWorldExit` inside a 0.3 s fade for trapdoor / ladder), stairs ("Leave
  it?" → summary → Descend / Rest), the floor-3 gate results, death (booked in the defeat frame, the rise at the floor
  entry), Rest → Chapel → Continue, frame-spread checkpoints and report v3 rows. `expeditionRoutes.ts` is what Game spreads
  into `UiCallbacks`; every entry point is inert while `ossuary` is not enabled.
- `expeditionOps(profile)` is the typed view of C's nine expedition members; a ProfileService without one of them is
  refused at construction (`MissingExpeditionMembers`) — the pre-integration in-memory fallback is gone.
- `killCounts.ts worldKillCounts(w)`: cumulative per-world bestiary counts for `ProfileWorldSource.kills` (courtyard and
  expedition; attach each world before its first kill).
- `floorView.ts`: `expeditionPresentation(features)` (floor only while `floorView` is enabled; a RunDoc's saved
  presentation is a view choice, R19) and `streamFloorChunks` (untagged floor-view frames hand their CPU ms to
  `Renderer.streamChunks`).
- **Settle (A × F):** `settleLoot(w, { leaving?, currencyOnly? })`. Every world left for good is settled with
  `{ leaving: true }` (banks every currency pile, a fight's included) before its ground snapshot: doors, the floor view's
  rebuilt in-world exit, stairs Descend and Rest, the gate, end, abandon, onHidden. A death banks only the currency
  (`currencyOnly`), before the detach, and picks nothing up. The plain call keeps an active encounter's piles (only the
  stairs summary uses it). An item still gathering (`state 'gathering'`) is part of the RunDoc ground snapshot (C's
  reconcile rule 3 drops the ground copy once the hero holds the uid).
- **Loot totals:** `lootTotals.ts LootTotals` folds each world's `lootStats` once before the world is discarded; report v3's
  Loot section, pickup counters and drop → pickup p50 (latest 256 samples) cover the whole session; its currency line is
  what reached the wallet (`M2Sources.currency`, fed by the sink tally; the courtyard keeps the FX count). 'Rare+ left' = Rare+
  left on floors already left by the stairs + the Rare+ ground of the live checkpoint. A Continue starts a new total.
- **Settings:** the session keeps its own `settings` (updated by `applySettings`), so Loot settings changed mid-expedition
  hold across doors and the rise.
- **Stats semantics (R12 / R13):** `ExpeditionStats.roomsCleared` counts regular rooms only (`meta` `regularRoomIds`: the
  reliquary clears on its first visit but never counts); `encountersCleared` counts sealed encounters only (`sealsDoors`:
  combat, elite, guarded treasure — never a transit's stragglers), so `urnPending` stays true until the first sealed clear.
  The session also clears `RoomStart.urnPending` once the urn key is in `ledger.rolledKeys` (no repeat after a crash).
- **Results:** `RunSummary.expedition.itemsByRarity?` (optional, additive) carries the whole expedition's pickups by rarity
  from `ExpeditionStats`; 'Items found' and 'Currency' count the whole expedition after any Continue. The best find of an
  expedition is the saved `ExpeditionStats.bestFindUid` (rarity, then item level) on the stairs card, the results and the
  Chapel footer; the courtyard keeps `bestFind` (upgrade first). The results item list (the 3-tap prompt) stays this
  session's pickups plus the saved best find (listing earlier finds would need a RunDoc field).

### Persistence (C; `src/persist/`, `src/app/profile/`)
- `hc.run.<heroId>` store (`persist/run.ts`): A/B slots, checksum fallback, field-by-field repair, `refuseExternalWrites`.
- **`SaveStore.remove()`** is the app's guarded removal: the same full read as `save()`; refused (nothing removed, `false`)
  when another instance wrote since; never deletes a newer build's slot. `clear()` is for tests and tools only.
- **`SaveStore.hasExternalWrite()`** (QA fix round) never writes: while cached it compares slot signatures, otherwise it
  reads the slot header seq (`saveCodec.slotHeaderSeq`) and confirms a high one with a full read (which sets `conflict`).
  ProfileService runs it on `hc.account`, `hc.hero.<id>` and `hc.run.<id>` before writing anything (writeAllDirty, the first
  pump of a queued spread, commitHero, Salvage, Enhance). **Read only refuses every document** (hero, account and run), so
  an instance stale on one store never writes another and only the stale tab turns read only (SPEC §8.3). Exception
  (final check): when only the run store's two slots belong to a newer build, `runLocked` refuses the checkpoint alone —
  hero and account keep saving. `readOnlyBy` ('otherInstance' | 'newerBuild') picks the refusal text
  (`READ_ONLY_OTHER_TAB_TEXT` / `READ_ONLY_NEWER_TEXT`). `ProfileView.readOnlyCause?: ReadOnlyCause | null`
  (`meta/types.ts`, `'otherInstance' | 'newerBuild'`; an optional, additive view member — no save field, no migration)
  carries the cause to the screens; the run lock reports `'newerBuild'`; the view cache is keyed by it. Absent while read
  only means `'newerBuild'`. Under the run lock the UI still locks the inventory and the Forge until a reload, although the
  service would save inventory actions (lead decision pending).
- **One document per frame:** a queued run write never writes two documents; when the hero changed since its own queued
  write, the run's turn writes the hero and the next frame writes the checkpoint pulled at that instant
  (`WriteQueue.retry`). A `'transition'` spread takes at most 5 frames.
- **Checkpoint semantics:** `checkpoint(doc)` stands against an attached world that is BEHIND it (earlier run, floor or
  room-entry count — the sum of `rooms.visits`); a world level with or ahead of it is pulled at every run write, so attach
  the new world (for its kills and ground) before the explicit checkpoint; when no new world follows (Rest at the stairs),
  detach the old one first (`attachWorld(null)`), as at a death. `ExpeditionSession.fold()` (so `liveDoc()` and the
  profile's pull) never folds a world built for another floor than the committed doc's, so the floor just left can never
  be written into the next floor's checkpoint (final check: Rest started floor 2 pre-cleared).
- Both run slots written by a newer build lock only the expedition, not the profile. Descend over a live saved expedition
  records it as abandoned (`HeroDoc.lastExpedition`, ground rescued) — the UI asks first (R18 / armed Descend).
- Frozen saves: `tests/fixtures/saves/inc2/profile.json` (W0-era, contentHash 'w0') resumes 'exact' under the fixture
  dungeon and 'shifted' with its ground rescued under the real build; `profile-real.json` (real generator) resumes 'exact'.

### Dungeon director and physics (B)
- **Trapdoor re-arm hysteresis:** exit triggers re-arm once the hero leaves their area, but a ladder arrival (chamber
  `placeHero` and the floor view's in-world ladder exit) leaves the trapdoor **disarmed**, and a disarmed trapdoor re-arms
  only past `hatchRadius + hatchRearmMargin` (0.6 + 1.0 u; `OSSUARY_ROOM_PACING.hatchRearmMargin`). The ladder arrival
  faces away from the hatch. The trapdoor still opens only once the room is calm.
- `tests/balance/dungeonRun.ts` counts off-tour trapdoor exits (`unplannedTrapdoorExits`, `ladderRefalls`) instead of
  cancelling them; `dungeon.sim` asserts `ladderRefalls = 0`.
- **Prop slide against a wall (`sim/physics.ts slideAroundProps`):** when the tangent step around a solid prop would run
  into static tiles, the hero rounds the prop on the room side and holds that side while the prop stays in contact
  (`entity.data['physics.slideLock']`, prop index + 1, with 0.1 u contact slack). At most one wall-forced side per
  approach (`entity.data['physics.slideFlip']`), so a prop wedged in a corner is a dead end where the hero rests (no
  shuttling or circling). The plain tangent path keeps the M1 arithmetic bit for bit (lab golden and TTK unchanged).

### Render (D)
- **Floor-view depth sort:** `InteractableLayer` puts an interactable's sprites into `sorted` only while its box meets the
  camera view (`INTERACT_BOX`, the rule `MapView.activateView` uses for walls and props); chambers sort everything. The
  SPEC §6.10 "≤ 300 sprites" is the **phone** budget: 874 × 402 measures 252 before rigs (≈ 276 with 24 nominal rigs) on a
  dense sweep; a 4:3 tablet measures ≈ 347 and is pinned at 360 (`render-sparse-plan`; iPad is not a target device).
- **`BakeStats`:** optional `seq` counts every floor bake performed (chamber and floor-view entry, never an LRU reuse);
  `bakes` / `lastMs` / `maxMs` / `recentMs` hold whole-map (chamber / arena) bakes only — a floor-view entry bake is in
  `entryBakeMs`. Report v3 room rows print a bake only when `seq` advanced since the previous row and the row was not
  opened in place (a door crossing or in-world exit in the floor view, a mid-room context-loss rebake).
- **Bake LRU:** a budget eviction counts as an "LRU drop" only for a chamber pair (`BakeLru.reserve(bytes, countsDrop)`);
  evicting the title / Chapel arena backdrop is uncounted. `ExpeditionSession` calls `M2Telemetry.setRenderBase` before
  its first launch, so an expedition's bakes and LRU drops count from its start (the courtyard report keeps lifetime
  figures, as in Inc 1).
- Preview `?scene=floor&room=<id>` puts the hero in the requested room.

### UI (E)
- **Two-press confirms:** every destructive two-press goes through `widgets/armed.ts makeArmed` or `expedition/dom.ts
  ArmedPress` (plus Device tests' Start soak on the same guard). The first press arms; a press within `ARM_GUARD_MS`
  (400 ms) of arming is ignored (a double tap); a press within `ARM_MS` (3 s) confirms; blur or the timer disarms.
  `tests/ui-armed-doubletap.test.ts` enforces it, with a source scan for new two-press buttons.
- **Read-only locks name their cause** (`ProfileView.readOnlyCause`): another tab → Forge `FORGE_READ_ONLY_OTHER_TAB`,
  Inventory `READ_ONLY_TAB_TEXT` ("…changed in another tab. Reload to continue."); a newer build → `FORGE_READ_ONLY` /
  `READ_ONLY_TEXT`. Every action stays locked either way. `ui-preview.html?screen=inventory&readonly=tab` shows it.
  (`meta/forge.ts` quotes still give the "Saving is failing" text as `blocked` on a read-only profile; no screen shows it.)
- **C7 (b) competing upgrades** (`ui/items/competing.ts`, emitted by `InventoryScreen`): Magic+, same slot, same Ossuary
  Descent and floor, both beat the worn item on Strike + Toughness — logged once per pair on the equip (both in the bag,
  or the second found after the first was worn) and on a Salvage / Junk all of the other. Approximations: a 900 s
  play-time window stands in for a run id; the record is session-local; a Forge salvage logs 'forge'. 'mixed' wins when
  one action is both.

### Telemetry and smoke (F)
- **Currency line:** in an expedition, report v3's pickups 'currency +N' is this session's wallet gain
  (`M2Sources.currency`, counted in the same `tallied` sink wrapper as `ExpeditionStats`): every leaving settle's piles and
  the ground-cap conversions are inside it, and a Continue starts again at 0 (as the Loot section). The courtyard sets no
  source and keeps the drained-FX count, which excludes conversions — so in an expedition 'converted to Ash N' is already
  inside 'currency +X', while in the courtyard it is extra.
- Report v3's expedition block has a **Layouts** line per generated floor (layout hash, fallback yes / no, attempts, gen
  ms; `session/floorLayoutLog.ts generateFloorLogged`), which satisfies SPEC §6.5 step 10 "logged in the report".
- The bake probe's verdict reads "SPEC §6.1 floor gate, probe part (entry / chunk / RT / live)"; frame p95, draw calls and
  door frames come from a preview session's report v3 (`FLOOR_GATE_NOT_MEASURED`).
- Smoke: `node scripts/smoke.mjs --port <n>` (default 5180) lets parallel runs coexist. The "ossuary" pass drives the real
  game on `?devSave=1&dungeonSeed=120` with real touch input (door gaps, chamber 1's seal → fight → clear → urn gather, a
  slam revealing the trapdoor, the ladder, the reload through the real pagehide flush); only the stairs exit is still set
  by the scaffolding (reason in the script header). A walk stalled for 2.5 s lifts and re-plants the joystick finger
  (a focus loss drops held fingers, below), and unreached steps count as FAILs so N/N never shrinks. A bare `--port`
  is an error. Mutation-checked: without `Game.onHidden`'s flush both reload checks fail.
- **Input after a focus loss:** `lifecycle.ts` onBlur / visibilitychange → `InputManager.releaseEverything` drops every
  track, and later moves of a still-held finger are ignored (`TouchController.onMove`), so the player re-touches the stick
  — the same "fingers are re-planted" rule as rotation. Not checked on an iPhone (owner question).

### Saves (C, lead)
- `SaveStore.save` writes `max(maxSeq read, knownSeq) + 1`: after `remove()` + `invalidate()` the next record still lands
  above every seq this instance has seen, so a stale instance that loaded the removed record conflicts instead of
  overwriting it.

## Milestone 2 Increment 3 — W0 delta (2026-12-01; docs/M2_INC3_HANDOFF.md)

Contracts for "The Ashen Vigil", additive only. Behaviour marked **planned** is built during Inc 3 by the stream named;
the rest exists at the `m2-inc3-contracts` tag. Nothing of Inc 3 is reachable: `vigil` and `named` are `'off'`,
`ACTIVE_POOL` is `'inc2'`, `GEN_VERSION` is 1. Rulings R1–R18 of the hand-off are summarised here.

### Sim contract (`src/sim/types.ts`, lead; SPEC §2.3 Inc 3 delta)
- `EnemyBehaviour 'boss_vigil'` (B's `enemies/behaviours/bossVigil.ts`, a W0 stub that holds its ground, wired in ai.ts);
  `DamageSpec.fromStatus?` (a DoT-tick origin, data for hooks); `DungeonHudState.boss?: BossHudState` (entityId, name,
  phase, phases: set by B's Vigil script, read by E's BossBar with the boss entity's life / poise); FxEvent `'boss'`
  (`'enter'` / `'phase'` / `'defeated'`) and FxEvent `'power'` (`PowerFxKind`: thunder, moteBurst, eruption, rift — one-shot
  power bursts); GameEvent `bossPhase` (procs participant: the boss); SfxIds `boss_choir`, `ember_lane` (≈ 10 ms stubs).

### Hit hooks and powers (A-lead; SPEC §3.8, §2.9)
- `sim/hitHooks.ts`: `Handle`, `HitCtx`, `HitHook` (`outgoing` / `incoming` pure, `commit`, `lethal`), `HOOK_ORDER`
  (conversion 100 → more 200 → crit 300; reduce 100 → defer 200), `CostHook`, `HookRegistrar`; per-entity hook lists
  sorted by (order, registration) in WeakMaps (`hitHooksOf` answers a shared empty list: the fast path);
  `abilityParam(e, id, key, base)` = (base + Σ add) × Π mul over live `setAbilityParam` ops; `createHookRegistrar(w, owner,
  source)` removes everything it registered with `removeAll()`. **Planned (A-lead):** damage.ts `computeHitImpl` /
  `previewHitTotal` (preview purity), combat.ts `dealDamage` (`lethal`, `commit`), `player/slots.ts` cost hooks and the
  three ability files' params consult them; at the tag nothing does, so a registered hook changes no hit.
- `sim/items/powers/`: `index.ts` (`PowerInstallCtx`, `PowerImpl`, `POWER_IMPLS` — all 15 power files wired by
  `NamedItemDef.powerId` — `powerInstallCtx(w, hero, item)`, `powerOfItem`; `installPowers` **planned**), `kit.ts`
  (`PerTargetCooldown` with lazy pruning of dead targets, `dealPowerDamage` — always 'proc' and `procDepth = depth` —,
  `fortify`, `addBarrier`, `isBehind`, `weaponAverage`; `tempMore` **planned**), `clock.ts` (`PowerClock` keyed
  `uid + ':' + name`; the hero's clock in `hero.data['powers.clock']`, importing the carried map at world start; C's
  `heroCarry` takes `exportHeroPowerCooldowns(w, hero)`), and 15 `<file>.ts` stubs (A1 / A2 / A3) that install nothing.
- `sim/fields.ts`: ground fields for ember lanes (B), rifts and motes (A3): `addField`, `fieldsView` (render reads it:
  state, never FX), `inField`; the step-6 hook `updateFields` expires fields — damage ticks and pull are **planned**
  (A-lead). `sim/stealth.ts`: `setUnseen` / `isUnseen(w, e, viewer?)` (a boss viewer never loses sight), final.

### Loot (A-lead; SPEC §4.3, §4.6)
- `ACTIVE_POOL` stays `'inc2'` (flipping it would drop named items whose powers are W0 stubs, build-wide); named drops are
  gated per world: `LootContext.pool?` (set by F from the `named` flag through `worldLootPool(enabled)`; absent =
  ACTIVE_POOL), passed by the runtime to `rollDrops` as `opts.pool`. The lead flips ACTIVE_POOL to 'inc3' at the Inc 3
  integration. `LEGENDARY_ANCHOR_MODE` 'playedTime' (Q2's default by the owner ruling); `ANCHORS_LIVE` false until the
  A-lead's harness v2.

### Dungeon and the Vigil (B; SPEC §6.1, §6.2, §6.12)
- `GEN_VERSION` stays 1; B sets it to `VIGIL_GEN_VERSION` (2) in the commit that lands the 5 × 5 floor 3
  (`OSSUARY_VIGIL_GRID`). A genVersion-1 RunDoc (any floor) then resumes 'shifted' at its floor's entry with its ground
  rescued (pinned with a frozen Inc 2 floor-3 save).
- Floor 3 (GEN_VERSION 2): the main path ends at the antechamber (role 'antechamber', `layout.exit === layout.antechamber`,
  regular, a font); the 2 × 2 arena is role 'boss' (not regular, marker 'boss', one door, sealable on its side), with
  `RoomInstance.vigil = { start, choir }` from the template's `K` / `Q`. `RoomStart.vigil` (F, from the `vigil` flag):
  unset → the antechamber's arena door is the sealed Vigil gate (runEnd 'cleared'). After the defeat an open arena 'gate'
  sets runEnd 'victory'; a floor-3 run end with Rare+ left asks "Leave it?" (`StairsSummary.runEnd`).
- `content/dungeons/ossuary/boss.ts`: the Vigil's ids (`'ashen_vigil'` def, `'vigil'` boss id), texts, phases, the
  presentation timings D animates from FxEvent 'boss', the rig look (`VIGIL_EQUIPMENT`, scale 1.6), XP 150. The authored
  Vigil floor `OSSUARY_VIGIL_FALLBACK_FLOOR` (= `tests/fixtures/layouts/floor3-vigil.json`) is B's floor-3 fallback once
  GEN_VERSION is 2. **Planned (B):** the boss def and behaviour, the director script, the generator change, the trapdoor
  re-arm "only after leaving the room" (SPEC §6.9 r2.8).

### Persistence and flow (C, F; SPEC §5.6, §8.2)
- No save schema change: every Inc 3 field exists in HeroDoc / AccountDoc / RunDoc v1 (pity, anchors, firsts, vigil kills,
  Tears, journal bosses, bossPhase, phaseCarry, power cooldowns). `meta/expedition.ts` gains `recordBossPhase`,
  `recordBossDeath` (a death in the arena retries there at the phase start with `phaseCarry`, never the floor entry) and
  `vigilKillProgress`; `ProfileService.recordVigilKill?` (optional, **planned**, C) books the kill (floor 3 cleared, next
  Descent unlocked, journal bosses); with the Vigil on F never calls `completeFloor(d, 3)`.
- UI: `UiCallbacks.onTryReveal(rarity)` (required, stubbed; F builds the in-memory reveal world, E the Device-tests button).


### Increment 3 named powers in combat (2026-12-02)

The Courtyard and Expedition sessions call `syncHeroPowers` after creating a hero or changing its loadout. Each
world initializes the hero's power clock from its carry, including worlds where the item is in the bag. A power's
item UID identifies its cooldown through a room change, re-equip and Continue.

- `HitHook.appliedIncoming` runs once a defender's hit is confirmed, before lethal hooks or gameplay events.
  Penitent's Coil reserves its cooldown here. A nested hit therefore sees the cooldown, and the original hit's
  commit grants the resource and applies Weaken. Damage previews only run the pure calculation hooks.
- `ActionInstance.paidCost` stores the resource kind and amount deducted for a successful cast. Earthsplitter
  uses it for interruption refunds. Its fissure and Reaping Gale's spins carry `DamageSpec.paidWithLife` on
  qualifying hits. The Pact adds to `HitCtx.lifeStealBonus` for that hit's normal attacker sustain.
- `GameEvents.killed.wasBurning` is true when the victim had Burn before death cleared its statuses.
  Pyre-Penitent's Grasp uses this snapshot and the killer's identity to trigger its radius damage. Eruptions
  carry proc depth, which prevents an eruption kill from triggering another.
