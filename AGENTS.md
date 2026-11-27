# AGENTS.md — operating instructions for any agent/session working on Hollow Covenant

- Project root: `hollow-covenant/` (the rest of the repository is an unrelated financial-analyst project — do not touch it).
- Read first: `STATUS.md` (current state, next actions) → `ARCHITECTURE.md` (contracts, layers) → `docs/M1_COMBAT_SPEC.md` / `MASTER_DESIGN.md`.
- Commands: `npm install`, `npm run dev` (LAN dev server), `npm run typecheck`, `npm test`, `npm run build` (PWA → dist/), `npm run build:single` (single HTML → dist-single/), `npm run smoke` (Playwright headless smoke test + screenshots).
- Rules:
  - `src/sim` must never import from render/input/audio/ui/app. No `Math.random()` in sim — use `world.rng`.
  - Don't change exported signatures in `src/sim/types.ts` / `src/app/contracts.ts` without updating every consumer and ARCHITECTURE.md.
  - Module-private per-entity state goes in `entity.data['<module>.<key>']`.
  - Every item power / proc needs a Vitest test. Keep `npm run typecheck && npm test && npm run build` green before committing.
  - Never present placeholders as finished. Record status honestly in STATUS.md (implemented / auto-tested / manually tested / simulated / tested on iPhone / planned).
  - External AI spend (OpenRouter) needs the owner's approval; log every call in `ASSET_MANIFEST.json`. Never put API keys in the repo or client code.
  - Saves are versioned; add a migration for any schema change. Never break existing saves.
