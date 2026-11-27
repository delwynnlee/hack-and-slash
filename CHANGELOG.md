# Changelog

All notable changes to Hollow Covenant. Dates are build dates; "headless" means checked in headless
Chromium with software WebGL, not on an iPhone. Nothing listed here has been tested on a physical
iPhone yet unless it says so.

## [Unreleased] — Milestone 1 polish round 2

_In progress. Entries are added when the round is integrated and verified._

## [0.1.0-m1.1] — 2026-11-27 — Milestone 1 polish round 1 (`c88a90c`)

### Changed
- **Camera:** 16 tile diamonds across the long axis. The standing Revenant is about 54 pt tall
  (brief: 45–55 pt). The camera leans toward the shown target and is clamped to the map's floor
  bounds. The player's feet stay inside a safe rectangle, clear of the joystick, the buttons and
  the HUD band. The movement lead follows the player's actual motion.
- **Readability:**
  - The player carries a warm light and has a back-light rim.
  - Banners sit in the top band, so the centre of the fight stays clear.
  - Damage numbers are whole numbers, anchored at the head, and stack into columns.
  - The world target ring and the HUD target frame share one rule: no stale target and no
    training dummy between waves.
- **Telegraphs:** normal attacks are ember orange; heavy attacks are crimson with a double rim and
  a halo. The fill grows toward impact and each telegraph lights its own patch of floor.
- **Balance (Hollow):**
  - Husk poise 15 → 35, so sweeps no longer cancel the wind-up.
  - Husk claw damage 7 → 12, wind-up 0.55 → 0.45 s.
  - Knight Shield Bash damage 10 → 14.
  - New knight shield riposte: hitting the raised shield is answered by a telegraphed Bash.
  - Evidence is in `docs/M1_COMBAT_SPEC.md` (revision log) and `docs/SIM_REPORT.md`.
- **Targeting:** auto-target ignores the training dummy outside melee reach and between waves, and
  forgets a target the moment it dies.
- **Earthsplitter:** refunds its Rage if interrupted before the eruption.

### Added
- **`npm run sim`:** a headless balance harness with naive and skilled bots, 3 tiers × 32 seeds.
  It checks TTK and DPS against an independent model and writes `docs/SIM_REPORT.md`.
- **Acceptance tests:** criteria 3, 4, 5 and 11 (telegraphs and wind-up floors, attack tokens,
  dodge i-frames, determinism).
- **Resolution governor:** steps through ×1 → ×0.85 → ×0.7 of the pixel ratio when frames run long.
  Pin it with `?noGovernor`.
- **Perf overlay:** `?perf=1`, or Settings → Show performance stats.
- **Floor bake cache:** a second run re-binds in a few ms instead of re-baking for ~80 ms.
- **WebGL context loss:** the run pauses and the floor is re-baked after restore.
- **Service worker:** precaches every file; updates wait and apply at the next launch; offline
  launch works (headless).
- **Flask button:** dims when the flask would be refused (full life).
- **Audio:** the engine recovers after an interruption. Sounds are converted before a run starts,
  so nothing bakes mid-fight.
- **Haptics:** control-press haptics fire synchronously inside the touch gesture (the iOS
  requirement).
- **Saves:** a slot written by a newer build is never overwritten by an older build. A run is
  recorded on the frame it ends.
- **Debug parameters:** `?startWave=N`. Gamepad is polled during hit-stop. Height (z) is
  interpolated for 120 Hz.

### Fixed
- Flaky audio test: per-play variation is now seedable.
- Integration-test order dependency.
- A gamepad button held through a menu no longer attacks.

### Verification
- `tsc` clean; 766/766 tests on 3 consecutive runs; both builds OK; `npm run sim` green.
- Smoke 48/48 (re-run independently by the lead).
- An independent critic playtested it headlessly (see `PLAYTEST_LOG.md`, automated section).

## [0.1.0-m1] — 2026-11-27 — Milestone 1: combat laboratory (`243b068`)

### Added
- **Engine:** deterministic simulation at a fixed 60 Hz (`src/sim`), with global hit-stop,
  interpolated rendering and a typed event bus with a proc system.
- **Revenant:**
  - Grave Cleave three-step combo with melee magnetism.
  - Abilities: Ruinous Leap, Reaping Gale, Earthsplitter.
  - Grave Step dodge (2 charges, i-frames) and Ichor Flask.
  - Wrath passive.
- **Enemies:** Husk, Grave Knight (frontal guard), Ash Cultist, Gorehound, Bone Caller and the
  Training Dummy. Elites (Ironclad, Frenzied); attack tokens; every attack is telegraphed.
- **Combat laboratory:** 10 waves ending with "The Ashen Vigil"; three power tiers (Hollow, Risen,
  Ascendant); a results screen and personal records.
- **Presentation:**
  - Procedurally painted cut-out rigs with two-bone IK.
  - Isometric arena with lighting (darkness texture plus light sprites).
  - Particles, swing trails, telegraph decals and damage numbers.
- **Controls:** DOM touch controls with joystick, attack, three abilities, dodge and flask, plus
  aim previews. Keyboard, mouse and gamepad are also supported.
- **Audio:** procedural WebAudio sound effects and ambience. Haptics use the iOS switch trick.
- **Menus:** title, how-to, pause (with sandbox), settings and results. Rotate and install hints.
- **PWA:** manifest, icons, service worker, single-file build.
- **Tests:** 642 unit/integration tests and a Playwright smoke test (iPhone landscape and desktop).

## [0.0.1] — 2026-11-27 — Scaffold (`97727e8`)
- Project scaffold, simulation contracts, architecture, M1 combat spec and design documents.
