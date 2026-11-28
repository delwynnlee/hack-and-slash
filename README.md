# Hollow Covenant

A single-player, iPhone-first, 2.5D isometric dark-fantasy action RPG. It is an installable PWA
written in TypeScript with PixiJS, played in landscape with touch controls (keyboard, mouse and
gamepad also work). Loot is the heart of the design. There is no monetisation.

> **Status: Milestone 1 (combat laboratory) is code-complete but unproven on a device.**
> Everything has been checked in automated tests and a headless browser only. Nobody has yet played
> it on a physical iPhone. See [STATUS.md](STATUS.md) for what exists and how each part was checked.

## What is playable

- The **Revenant**: a three-step Grave Cleave combo, Ruinous Leap, Reaping Gale, Earthsplitter,
  Grave Step dodge (with a perfect-dodge Riposte) and Ichor Flask.
- **The Ashen Vigil**, a 10-wave combat lab at three power tiers (Hollow, Risen, Ascendant), with
  five enemy archetypes, elites and a training dummy.
- A results screen, personal records, settings, and a performance soak plus a "Copy playtest
  report" tool for device testing.

Loot, items, dungeons, further classes, regions, bosses and the endgame are **planned** (Milestones
2–7), not built. All art and audio is currently procedural placeholder; no generated assets exist.

## Run it

Requires Node.js and npm.

```sh
npm install
npm run dev                          # dev server on your LAN; open http://<computer-ip>:5173
npm run build && npm run preview     # production PWA build (dist/)
npm run build:single                 # one self-contained HTML file (dist-single/index.html)
```

**Play it on a phone without any commands:** once GitHub Pages is enabled (Settings → Pages →
Source: GitHub Actions), every push to `main` publishes the game at
`https://delwynnlee.github.io/hack-and-slash/`. Open that in Safari and use Share → Add to Home Screen.

Over plain `http` on a LAN the game plays, but the service worker (offline play) and Add to Home
Screen need `https`.

## Test it

```sh
npm run typecheck    # tsc --noEmit
npm test             # Vitest unit and integration tests
npm run sim          # headless balance simulation; writes docs/SIM_REPORT.md
npm run smoke        # Playwright smoke test in headless Chromium; screenshots in test-results/
```

To test on a physical iPhone, follow [TEST_PLAN.md](TEST_PLAN.md) §3.2 and log sessions in
[PLAYTEST_LOG.md](PLAYTEST_LOG.md).

## Architecture in brief

- `src/sim`: a deterministic fixed-60 Hz simulation. It never imports render, input, audio, UI or
  app code, and never uses `Math.random()` (a seeded RNG is used instead).
- `src/render`, `src/input`, `src/audio`, `src/ui`, `src/app`: presentation and platform layers that
  read the simulation through typed contracts.
- Saves are versioned and checksummed.

Details are in [ARCHITECTURE.md](ARCHITECTURE.md).

## Documents

| File | Purpose |
|---|---|
| [STATUS.md](STATUS.md) | Current state and known issues, with how each claim was checked |
| [ROADMAP.md](ROADMAP.md) | Milestones M0–M7 and their acceptance criteria |
| [MASTER_DESIGN.md](MASTER_DESIGN.md) | Design bible |
| [GAME_BALANCE.md](GAME_BALANCE.md) | Numbers |
| [ITEM_DESIGN.md](ITEM_DESIGN.md) | Loot design |
| [ART_DIRECTION.md](ART_DIRECTION.md) | Look and feel |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Layers, contracts, decisions |
| [TEST_PLAN.md](TEST_PLAN.md) | Automated and manual verification |
| [PLAYTEST_LOG.md](PLAYTEST_LOG.md) | Playtest sessions |
| [CHANGELOG.md](CHANGELOG.md) | Release notes |
| [ASSET_MANIFEST.json](ASSET_MANIFEST.json) | Asset list and external API budget log |
| [AGENTS.md](AGENTS.md) | Rules for AI agents working on the project |
