# Hollow Covenant

A single-player, iPhone-first, 2.5D isometric dark-fantasy action RPG. It is an installable PWA
written in TypeScript with PixiJS, played in landscape with touch controls (keyboard, mouse and
gamepad also work). Loot is the heart of the design. There is no monetisation.

**Live on GitHub Pages.** M2's first three increments are playable, through the two-phase Ashen Vigil and all 15
named relic powers. Forge and Vault is the next increment. [Play Hollow Covenant](https://delwynnlee.github.io/hack-and-slash/) · [Roadmap](ROADMAP.md) · [Verification record](STATUS.md)

## What is playable

- **Descend into the Ossuary** opens the Chapel. Choose a Descent and enter three generated floors as the Revenant.
  Equip your finds, salvage or enhance items at the Forge, and use the stairs to continue or rest at the Chapel.
  The floor-three antechamber leads to the two-phase Ashen Vigil. Breaking the Vigil opens the far gate and can unlock
  the next Descent. Death in the arena returns you to the start of the current phase.
- **Courtyard Spoils** is a shorter six-encounter loot run. For a quick look at a named drop, open **Settings →
  Device tests → Try a reveal** from the title screen and pick Legendary or Mythic. Tap the veiled item to reveal it.
  This demo uses a temporary hero.
- **The combat laboratory** offers ten waves at three power tiers. Practice Grave Cleave, Ruinous Leap, Reaping Gale,
  Earthsplitter, the perfect-dodge Riposte and the Ichor Flask.

## Run it

Use Node.js 22 and npm to match CI.

```sh
npm ci
npm run dev                          # dev server on your LAN; open http://<computer-ip>:5173
npm run build && npm run preview     # production PWA build (dist/)
npm run build:single                 # one self-contained HTML file (dist-single/index.html)
```

GitHub Pages serves builds from `main`. In Safari, use Share → Add to Home Screen to install the published game.
Offline play requires HTTPS. [Published game](https://delwynnlee.github.io/hack-and-slash/)

## Test it

```sh
npm run typecheck    # tsc --noEmit
npm test             # Vitest unit and integration tests
npm run sim          # headless combat, dungeon, boss and loot balance simulations
npm run smoke -- --build  # rebuild and test in headless Chromium
npm run smoke -- --only vigil  # run the boss and item-reveal checks against dist/
```

The smoke runner uses Playwright and Chromium. The CI workflow shows its browser setup.
Physical-device observations from earlier builds are recorded in [PLAYTEST_LOG.md](PLAYTEST_LOG.md).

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
