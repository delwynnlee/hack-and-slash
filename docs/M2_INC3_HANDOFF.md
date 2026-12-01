# M2 Increment 3 "The Ashen Vigil" — W0 delta hand-off

**Status:** W0 delta of 2026-12-01 (lead; PLAN §4.6 day 1), on top of Inc 2 as merged to `main` (76af476) plus the lead's
owner-ruling edits of 2026-12-01 (STATUS "Owner ruling", carried as d2afe1c). Every stream branches from the
`m2-inc3-contracts` tag the orchestrator puts on this delta. Plan: docs/M2_PLAN.md §4 (cited PLAN §n); spec:
docs/M2_SPEC.md (cited SPEC §n). Rulings below are recorded as SPEC r2.8 / PLAN r2.6 in the revision logs. Owner ruling
(2026-12-01): no further playtests; owner questions take their SPEC defaults (Q2 `'playedTime'`, Q3 yes); the lead
decides the open questions; features land `on` once their increment is green.

What W0 is (PLAN §1.3): every contract a day-2 stream codes against exists and compiles, as a documented stub or, where
the SPEC fixes the behaviour completely, as the final helper. Each stub's default is pinned in a test under the OWNING
stream's globs (`<area>-inc3-w0-stubs.test.ts`; A1–A3: `tests/powers/<file>.test.ts`); a stream that replaces a stub
edits only its own file. Nothing of Inc 3 is reachable: `vigil` and `named` are `'off'`, `ACTIVE_POOL` is still `'inc2'`,
`GEN_VERSION` is still 1. The lab is unchanged (`lab-golden` untouched and green; `arch-boundaries` green).

---

## 1. Cross-stream rulings (decided at W0)

| # | Ruling | Why / SPEC |
|---|---|---|
| R1 | **`GEN_VERSION` stays 1 at the tag; B bumps it to `VIGIL_GEN_VERSION` (2) in the SAME commit as the 5 × 5 floor-3 generator.** Bumping the constant alone re-seeds every floor (`floorSeed` hashes GEN_VERSION, SPEC §2.7) and changes `contentHash` and the golden layout hashes while the generator still builds Inc 2 floors: a version label that lies, and a second re-baseline later. **What the bump does to saves** (pinned now, `meta-inc3-w0-stubs`, with a frozen real Inc 2 floor-3 save `tests/fixtures/saves/inc2/profile-floor3.json`): a RunDoc stamped genVersion 1 resumes `'shifted'` — regenerated at its floor's entry, ground → `recovered`, hero, items, wallet, ledger and statistics untouched. NOTE: this applies to a saved floor **1, 2 or 3**, not only floor 3 (the SPEC / PLAN text says "floor 3"; every floor's seed and `contentHash` move) — the CHANGELOG line B writes says "a saved expedition from the previous build restarts at its floor's entry; nothing you carry is lost". B's bump also re-baselines `dungeon-gen` (golden hashes), `dungeon-dump`, the 20 loot-ci layouts (A-lead re-runs loot-ci) and flips C's `persist-chain` "frozen real-dungeon Inc 2 profile resumes 'exact'" to `'shifted'` (that test's header says to do it consciously: B asks C, or does it in the same PR with C's review). | PLAN §4.4 row 7 vs SPEC §2.7, §6.6, §8.5 |
| R2 | **`ACTIVE_POOL` stays `'inc2'`; named drops are gated PER WORLD.** `LootContext.pool?` (new, A's contract) is set by F to `worldLootPool(features.enabled('named'))` (content/items/pools.ts); the runtime passes it to `rollDrops` as `opts.pool` (wired at W0). Flipping ACTIVE_POOL now would make the 14 Legendaries and the Mythic drop while their powers are W0 no-ops (a placeholder presented as finished, AGENTS.md), and the build-wide pool could not be hidden by the `named` flag. The lead flips ACTIVE_POOL to `'inc3'` at the integration, with `named` `'on'`. Harness v2, χ² tests and fixtures pass `pool: 'inc3'` explicitly; `?forceDrop=legendary|mythic` and "Try a reveal" (debugForce) pick from the whole named catalogue whatever the pool. | PLAN §4.4 row 6, AGENTS.md, SPEC §2.6 |
| R3 | **The `vigil` flag reaches the sim as `RoomStart.vigil`** (F sets it on every floor-3 RoomStart; C's `roomStartOf` never does — it is not save state). Unset → the antechamber's door into the arena is the SEALED VIGIL GATE (interactable `'gate'`, `'locked'`; use → `runEnd 'cleared'`, `SEALED_GATE_TEXT`), exactly Inc 2's ending — so the flag stays a kill switch that never strands a saved floor 3. | SPEC §2.6, §6.1 |
| R4 | **Floor-3 topology (GEN_VERSION 2):** 5 × 5 grid (`OSSUARY_VIGIL_GRID`). The main path ends at the ANTECHAMBER: role `'antechamber'`, `layout.exit === layout.antechamber`, a REGULAR room (counts in R, the HUD, `roomsCleared`), unsealed, an Ichor Font, marker `'font'`. The ARENA: role `'boss'`, 2 × 2, `layout.boss`, marker `'boss'`, NOT regular (as the secret), one `'door'` edge to the antechamber (sealable on the arena side; "doors seal on entry"). The arena template's `K` / three `Q` become `RoomInstance.vigil = { start, choir }` (floor frame); its six rim braziers are ordinary `B` props + lights. B updates `validateLayout` (it requires one `'exit'` role today). | SPEC §6.1, §6.2, §6.3, §6.12 |
| R5 | **How a Vigil expedition ends:** after the defeat presentation B lists an OPEN `'gate'` interactable in the arena (its far side); using it sets `{ kind: 'runEnd', result: 'victory' }`. **"Leave it?" at floor 3's end** (lead decision, owner ruling item 5: "yes, the same rule as the stairs"): when the expedition ends on floor 3 — the sealed gate (`'cleared'`) or the Vigil's open gate (`'victory'`) — with Rare+ items left anywhere on floor 3, F calls `ui.showStairsSummary({ …, runEnd })` (new optional `StairsSummary.runEnd`); E shows only "Leave it?" — Leave → `onLeaveIt('leave')` → F shows the expedition results; Go back → `onLeaveIt('goBack')` → F cancels the exit and resumes. No Rare+ left → straight to the results (as today). | SPEC §6.12 (silent on the exit), §4.8 |
| R6 | **Phase checkpoint, death and resume in the arena:** `recordBossPhase(doc, 1, carry)` at the arena entry and `recordBossPhase(recordRoom(…), 2, carry)` when FxEvent `'boss'` `'phase'` fires (safe point `'bossPhase'`, frame-spread) → `RunDoc.current.bossPhase` / `phaseCarry`. A death in the arena is `recordBossDeath(doc, p, ground)` → `noteDeath()` → a NEW arena world (`roomStartOf` gives `bossPhase`; the hero is built from `current.phaseCarry`) — the hero never rises at the floor entry there (SPEC §5.6). A resume into the arena does the same. B's director starts the fight at `RoomStart.bossPhase` (2 = 50 % life, phase 2 running, no transition replay; absent = 1). The Vigil's single source key rolls only on the kill. | SPEC §5.6, §6.12 "Checkpoint", §8.2 |
| R7 | **Kill bookkeeping:** F calls `ProfileService.recordVigilKill?(descent, fightSec)` (C; optional — feature-detect until C lands it): HeroDoc `vigilKillProgress` (`progress.vigilKills[d − 1] + 1`, zero-filled; floor 3 counts as cleared; Descent d + 1 unlocked) and AccountDoc `journal.bosses['vigil']` (kills, firstAtSec, bestSec). With the Vigil enabled F never calls `completeFloor(d, 3)` (the kill completes floor 3); hidden → the Inc 2 rule (the gate completes it and unlocks). Drops, Martyr's Tears (2, first Vigil kill only), the first-kill-per-Descent bonus roll and `ledger.vigilFirstKills` stay A's `rollDrops` (source kind `'boss'`, key `ossuaryVigilKey(run, d)`, B's `dropFrom` at the loot burst). | SPEC §4.1, §5.5, §6.12 "Rewards" |
| R8 | **Hit hooks:** the registry, handles, `abilityParam` / `setAbilityParam` and `createHookRegistrar` are FINAL in `sim/hitHooks.ts`; NOTHING consults them yet (damage.ts, combat.ts, player/slots.ts, the three ability files) — the A-lead wires them on days 2–3 (lab golden after each step). A1–A3 code against `ctx.hooks` / `ctx.clock` / `./kit` and never edit hitHooks.ts, kit.ts, index.ts or clock.ts. Procs registered through the registrar ARE live today (procs.ts), so a proc-only power works end to end from day 2. | SPEC §3.8, PLAN §4.5 |
| R9 | **Power cooldowns:** one PowerClock per hero entity (`hero.data['powers.clock']`), created by `heroPowerClock(w, hero)` (the A-lead's `installPowers` calls it at world creation), importing the carried map (`hero.data['hero.powerCooldowns']`, written by C's `applyCarry`) at world start (time 0). C's `heroCarry` now takes `exportHeroPowerCooldowns(w, hero)` (the clock's export at `w.time`, or the carried map unchanged when no clock was made) — the seam landed at W0 in C's `sim/hero/create.ts` (behaviour-neutral without a clock). Keys `powerKey(uid, name)` = `uid + ':' + name`. | SPEC §3.8 "Cooldowns", §5.1 |
| R10 | **Ground fields** (`sim/fields.ts`, A-lead): ONE mechanism for B's ember lanes (`'emberLane'`), A3's rift (`'rift'`) and motes (`'mote'`). `updateFields` runs in step 6 right after `updateStatuses` (a step.ts change made at W0; a no-op without fields). W0: fields are listed (pending before `startAt`) and expire; NO damage and no pull until the A-lead adds the ticks (`dealDamage(w, owner, e, spec)` per `tickEvery` to each living entity of `hurts` inside the shape) — so B's lanes are visual-only until then. D draws every live field from `fieldsView(w)` (state, never FX); ember lanes use the danger palette with hatched edges, never the warm tell hue. | SPEC §6.12 ember lane, §3.8 |
| R11 | **Unseen:** `setUnseen` / `isUnseen(w, hero, viewer?)` FINAL in `sim/stealth.ts`; a viewer of rank `'boss'` never loses sight (the rule lives there). B's AI reads it (lose target, cancel wind-ups against the hero). | SPEC §3.8 King's Betrayal, §6.12 |
| R12 | **FX and sound:** B's script emits FxEvent `'boss'` (`'enter'` when the arena seals, `'phase'` when the 50 % transition starts, `'defeated'` at the kill), GameEvent `bossPhase`, the banners (FxEvent `'announce'` style `'boss'`: `VIGIL_ENTER_TEXT`, `VIGIL_REKINDLE_TEXT`) and, beside them, `sfx` events (Inc 2 R9 precedent): `boss_bell` per toll (3 at the transition, 1 at the defeat), `boss_phase` at the transition, `boss_choir` at each choir rise, `ember_lane` at each ignition. Powers emit FxEvent `'power'` (`PowerFxKind`: thunder, moteBurst, eruption, rift) for one-shot bursts. F owns the recipes (four stubs today) and the reveal audio / haptic. | SPEC §2.3, §6.12, §7.7, §11.3 |
| R13 | **Boss content single source:** `content/dungeons/ossuary/boss.ts` (B): `VIGIL_DEF_ID 'ashen_vigil'` (B registers the EnemyDef in ENEMIES), `VIGIL_BOSS_ID 'vigil'` (named sources, journal, drop key), name and texts, `VIGIL_PHASES` 2 at `VIGIL_PHASE2_AT` 0.5, the transition / defeat timings D animates, `VIGIL_RIG` + `VIGIL_VIS_SCALE` 1.6 + `VIGIL_EQUIPMENT` part ids, `VIGIL_XP` 150. | SPEC §6.12, §5.2 |
| R14 | **`DungeonHudState.boss`** (`BossHudState`: entityId, name, phase, phases): B sets it when the arena seals and clears it after the defeat presentation. E's BossBar replaces the room label while it is set and reads life, poise ("BROKEN" while `poise.staggeredUntil > w.time`) and the kneel (`invulnerableUntil`) from `w.get(boss.entityId)`. | SPEC §2.3, §6.12 "Boss bar" |
| R15 | **The boss look:** B's factory sets `vis.equipment = { ...VIGIL_EQUIPMENT }` and `vis.scale = VIGIL_VIS_SCALE` on the Vigil (Grave Knight rig, rank `'boss'`); D maps the part ids (`'vigil_crest'`, `'vigil_cape'`, `'vigil_ember_blade'`), an unknown id falling back to the knight's part. | SPEC §6.12 "Body" |
| R16 | **Trapdoor re-arm** (lead decision, owner ruling item 6): a trapdoor the hero has climbed out of (ladder arrival) re-arms only after the hero LEAVES THE ROOM — chamber: never again in that world; floor view: once the hero's current room is no longer the host. Replaces the Inc 2 `hatchRearmMargin` hysteresis (SPEC §6.9 r2.8). B (director); F and E unaffected. | SPEC §6.9 |
| R17 | **Floor view stays `preview`** (owner ruling item 7: its SPEC §6.1 device gate cannot be measured), so PLAN §4.9 cut item 1 (the floor-view default switch) is taken: D does not switch the default. | PLAN §4.2, §4.9 |
| R18 | **Q2 / Q3:** `LEGENDARY_ANCHOR_MODE` stays `'playedTime'` (Q2's default by the owner ruling; the constant already existed since Inc 1 — only its record changed); Q3 = yes (named items on tier-I bases with scaled gates, as authored). ROADMAP C8 gains an *M2 note* with the played-time wording (its playtest half is "not verifiable — waived by the owner"). `ANCHORS_LIVE` stays false until the A-lead turns the anchors on with harness v2 (a data change in content/loot/rules.ts, written back to GAME_BALANCE §8.4). | SPEC §4.6, §13, PLAN §4.3 L |

---

## 2. Per stream

### A-lead — hooks, powers infrastructure, loot (owns `tests/powers-inc3-w0-stubs.test.ts`, `tests/loot-inc3-w0-stubs.test.ts`)
- **Files you own from now on** (PLAN §4.5): as A in Inc 2 except the 15 power files, plus `src/sim/hitHooks.ts`,
  `src/sim/fields.ts`, `src/sim/stealth.ts`, `src/sim/items/powers/{index,kit,clock}.ts`, `tests/hit-hooks.test.ts`,
  `tests/powers-safety.test.ts`; `tests/fixtures/items/sampleNamed.ts`.
- **FINAL:** hitHooks.ts (types, HOOK_ORDER, registry, params, registrar), clock.ts, index.ts types + `POWER_IMPLS` (all 15
  wired by `NamedItemDef.powerId`) + `powerInstallCtx` / `powerOfItem` / `powerSource`, kit `PerTargetCooldown`,
  `dealPowerDamage`, `fortify`, `addBarrier`, `isBehind`, `weaponAverage`, stealth.ts, fields types / `addField` /
  `fieldsView` / `inField`, `worldLootPool`, `NAMED_POOL`, `LootContext.pool` (wired in runtime.ts).
- **STUBS you replace:** the hook pipeline (wire `computeHitImpl` / `previewHitTotal` / `dealDamage` / slots / the three
  abilities — R8), `installPowers` + `installedPowers`, `tempMore`, `updateFields` damage ticks and pull (R10).
- **Also yours in Inc 3:** named-item data and selection, pity and anchors live (`ANCHORS_LIVE` → true), harness v2 and
  tuning (SPEC §4.13 knob order), `DamageSpec.fromStatus` on status-tick specs if a power needs it (status.ts is yours).
- **Rulings:** R2, R8–R11, R18. Before your first merge: `lab-golden` and `arch-boundaries` green; the "not yet wired" case
  of your stub test flips to a real pipeline test (`tests/hit-hooks.test.ts`, incl. preview purity: no RNG, no state).
- **Rule kept:** `src/meta` may import `src/sim/items/**` but must never import `sim/items/powers/**` (it reaches
  `sim/combat`); keep meta-facing helpers out of the powers folder.

### A1 — Penitent's Coil, Gravewalker's Treads, The Last Bastion, The Sanguine Pact, Pyre-Penitent's Grasp
### A2 — Ninefold Hunger, Oath of the Storm-Sworn, Mantle of the Ceaseless Gale, The King's Betrayal, Toll of the Last Vespers
### A3 — Girdle of the Drowned Monarch, The Listening Heart, Reliquary Helm of the Iron Saint, Faultline, Armour of the Last Martyr
- **Files:** `src/sim/items/powers/<file>.ts` and `tests/powers/<file>.test.ts`, exactly as PLAN §4.5 names them. Mapping to
  `NamedItemDef.powerId`: penitentsCoil → `penitents_coil`, gravewalkersTreads → `gravewalkers_treads`, lastBastion →
  `last_bastion`, sanguinePact → `sanguine_pact`, pyrePenitentsGrasp → `pyre_penitent`, ninefoldHunger →
  `ninefold_hunger`, stormSworn → `storm_sworn`, mantleCeaselessGale → `ceaseless_gale`, kingsBetrayal → `kings_betrayal`,
  tollLastVespers → `last_vespers`, girdleDrownedMonarch → `drowned_monarch`, listeningHeart → `listening_heart`,
  reliquaryHelm → `iron_saint`, faultline → `faultline`, lastMartyr → `last_martyr`. Each file's header lists its SPEC
  §3.8 seams; the registry already imports it, so you never touch index.ts.
- **Contract:** `export const <file>: PowerImpl = { id, install(ctx) }`; `ctx.hooks` (proc / hit / cost / param, removed
  together), `ctx.clock` (`powerKey(ctx.uid, name)`; `icd: 0` on procs, gate on the clock), `ctx.rolls` (the item's
  `powerRolls`), helpers in `./kit`, ground effects via `addField` (A3: rift, motes), bursts via FxEvent `'power'`,
  unseen via `setUnseen` (A2). Harness: `tests/helpers/powers.ts` (`powerWorld`, `countingCtx`); items:
  `tests/fixtures/items/sampleNamed.ts` (one per named def, legal, frozen).
- **Replace** the W0 pin in your test file with the SPEC §3.8 power test (C3). Hit / cost hooks and params have no effect
  until the A-lead's day-3 merge (R8): write those tests against the W0 signatures and rebase.

### B — Dungeon, enemies, boss (owns `tests/dungeon-inc3-w0-stubs.test.ts`)
- **New files you own:** `src/sim/enemies/behaviours/bossVigil.ts` (W0 stub: holds its ground, faces the hero, no RNG),
  `src/content/dungeons/ossuary/boss.ts` (R13), `tests/boss-*.test.ts`, `tests/balance/boss.sim.ts`.
- **Contracts:** `EnemyBehaviour 'boss_vigil'` (wired in ai.ts), `RoomStart.vigil` (R3), `RoomInstance.vigil` (R4),
  `RoomStart.bossPhase` doc (R6), floor-3 conventions in the `sim/dungeon/types.ts` header (R4), `GEN_VERSION` /
  `VIGIL_GEN_VERSION` (R1), `OSSUARY_VIGIL_GRID` (recipe.ts; fold it into `layoutContentHash` with the bump),
  `DungeonHudState.boss` (R14), FxEvent `'boss'`, GameEvent `bossPhase` (participant: the boss).
- **Fixtures:** the authored Vigil floor `OSSUARY_VIGIL_FALLBACK_FLOOR` / `vigilFallbackLayout` (content fallback.ts; your
  SPEC §6.5 step-10 floor-3 fallback once GEN_VERSION is 2) = `tests/fixtures/layouts/floor3-vigil.json`
  (`vigilFixtureLayout()`; antechamber 7, arena 13 at cells (3, 3)–(4, 4), secret 12 under room 8; rectangle stamp);
  `tests/fixtures/dungeonHud.ts` `vigilHud*`, `antechamberHud`, `VIGIL_FIXTURE_ENTITY_ID`.
- **Your Inc 3 work, with the rulings:** the boss def + behaviour (SPEC §6.12 attack table, view-box rule, heavy lane,
  tokens; `isUnseen` ignored by the boss), the director script (seal on entry, `boss` HUD state, choir every 12 s / 10 s
  from the `Q` sockets with a 1.0 s alcove Telegraph, the 50 % transition at `VIGIL_PHASE2_AT`, ember lanes via
  `addField` + a Telegraph, the defeat presentation, `dropFrom` with `ossuaryVigilKey`, the open arena gate → runEnd
  `'victory'` — R5, R12, R14, R15), the sealed-gate fallback when `RoomStart.vigil` is unset (R3), starting at
  `RoomStart.bossPhase` (R6), the GEN_VERSION 2 generator + templates (antechamber + arena) and `validateLayout` (R1, R4),
  `boss-data` (the % of on-curve life bounds with C's curve.sim hero), `boss.sim` (TTK 80 ± 20 s), AI reading
  `isUnseen` (R11), reliquary keeper packs (cut item 5), the trapdoor re-arm (R16).
- **Replace:** the two stub cases (director without a Vigil script; the behaviour) and the two `it.todo`s.

### C — Hero, meta, persistence (owns `tests/meta-inc3-w0-stubs.test.ts`)
- **Save shapes are FINAL in v1 — no schema change, no migration:** the ledger's pity / anchor / first-kill / named fields,
  `HeroDoc.firsts.legendary`, `progress.vigilKills`, the wallet's `tears`, `journal.bosses`, `RunDoc.current.bossPhase` /
  `phaseCarry`, `HeroCarry.powerCooldowns` all exist since Inc 1–2 and round-trip their sanitizers (pinned).
- **New in meta/expedition.ts (W0 bodies you refine):** `recordBossPhase`, `recordBossDeath`, `vigilKillProgress` (the
  file header now carries F's Vigil recipe). **New optional member:** `ProfileService.recordVigilKill?(descent,
  fightSec): VigilKillInfo` (R7) — implement it in createProfileService (`firstOnDescent`, `firstEver`,
  `descentsUnlocked`); the stub case pins its absence.
- **Seam landed in your file:** `sim/hero/create.ts heroCarry` → `exportHeroPowerCooldowns` (R9); `HERO_POWER_COOLDOWNS_KEY`
  is declared in `powers/clock.ts` and re-exported unchanged.
- **Fixture:** `tests/fixtures/saves/inc2/profile-floor3.json` (FROZEN real Inc 2 save mid floor 3, a Rare on the ground;
  never re-write it). Its tests auto-adjust to B's bump (R1). Also yours: the `persist-chain` "resumes exact" pin that
  B's bump flips (R1), journal named / boss data, `curve.sim` (the Vigil TTK target with growth).

### D — Render (owns `tests/render-inc3-w0-stubs.test.ts`)
- **You read:** FxEvent `'boss'` + the content timings (rekindle over the 1.5 s kneel, 3 tolls; guttering 0.25 s apart in
  the 2.0 s defeat; brazier light −30 % during any telegraph — `w.telegraphs`), `VIGIL_EQUIPMENT` / `VIGIL_VIS_SCALE`
  (R15), `fieldsView(w)` for ember lanes, rifts, motes (R10), FxEvent `'power'` bursts, the arena chamber (34 × 34;
  the authored floor uses the rectangle stamp — B's arena template brings the six `B` braziers), marker `'boss'`.
- **Your Inc 3 work:** boss presentation (crest, cape, ember blade, visScale 1.6), brazier rekindle / dimming / gutter,
  lane telegraphs and burning lanes, veiled beams and the reveal FX (existing loot FX), power FX. Not yours any more:
  the floor-view default switch (R17, cut item 1).

### E — UI (owns `tests/ui-inc3-w0-stubs.test.ts`)
- **Contracts:** `UiCallbacks.onTryReveal(rarity)` (required; stub no-op; add the Legendary / Mythic button to
  DeviceTestsPanel and wire it in UiManager), `StairsSummary.runEnd` (R5: "Leave it?" only), `DungeonHudState.boss`
  (R14), texts from boss.ts (`VIGIL_NAME`, `VIGIL_BROKEN_TEXT` for `ExpeditionResultView.end === 'victory'`).
- **Compile-driven edit in your file:** `PauseScreen.ts ROLE_NAMES.boss_vigil = 'Boss'` (rename it if you like).
- **Your Inc 3 work:** BossBar (360 × 10 pt top centre, name 13 pt, 50 % marker, lagging chunk via `laggingBar.ts`, 3 pt
  poise sub-bar, "BROKEN"), the reveal banner and toast, the Legendary / Mythic tooltip (A's `describeItem` already fills
  power text, rolls with ranges, cooldowns, lore; fixtures `sampleNamed.ts`), the Device-tests reveal button, results
  "best find" and the victory title; "Leave it?" for a run end (R5).

### F — Shell, input, audio, telemetry, smoke (owns `tests/app-inc3-w0-stubs.test.ts`)
- **Flags:** `vigil`, `named` are `'off'` (lead values; `'on'` at the integration). Derive per world: `RoomStart.vigil =
  features.enabled('vigil')` (R3) and `LootContext.pool = worldLootPool(features.enabled('named'))` (R2).
- **The Vigil flow** (recipe in the meta/expedition.ts header): arena transition + `recordBossPhase(…, 1, …)`, the
  `'bossPhase'` safe point at FxEvent `'boss'` `'phase'`, `recordBossDeath` → retry at the phase start (R6),
  `recordVigilKill` (feature-detect, R7), the open gate → "Leave it?" (R5) → `endExpedition('victory', stats)` →
  results; with the Vigil hidden, the sealed gate as in Inc 2 + "Leave it?".
- **Also yours:** `onTryReveal` (an in-memory hero, one veiled drop via `debugForce`, report "debug drops: yes", back to the
  title), boss audio (the four stub ids, R12), the reveal audio + heavy haptic in the tap path, telemetry boss and loot
  timings, `?bossPhase=N` parsing (recognised, not parsed), the smoke "vigil" pass (the flags are 'off' on the tag: opt in
  through a test-only flag map or run it on the integrated build).
- **Audio pins edited by the lead:** `tests/audio-w0-stubs.test.ts` now counts 29 M2 ids and 6 stubs (`boss_choir`,
  `ember_lane` added); `tests/audio-synth.test.ts` lists them.

---

## 3. Contracts as built (FINAL = fixed behaviour; STUB = documented default a stream replaces)

| File | Symbol | State | Owner |
|---|---|---|---|
| `src/sim/types.ts` | `EnemyBehaviour 'boss_vigil'`, `DamageSpec.fromStatus?`, `DungeonHudState.boss?` / `BossHudState`, FxEvent `'boss'`, FxEvent `'power'` / `PowerFxKind`, `GameEvents.bossPhase`, SfxId `boss_choir` / `ember_lane` | FINAL (types) | L |
| `src/sim/procs.ts` | `PARTICIPANT.bossPhase` = the boss | FINAL | A-lead |
| `src/sim/step.ts` | `updateFields` in step 6 after the statuses | FINAL place | L |
| `src/sim/hitHooks.ts` | `Handle`, `HitCtx`, `HitHook`, `HOOK_ORDER`, `CostKind`, `CostHook`, `HookRegistrar`, `addHitHook`, `addCostHook`, `hitHooksOf`, `costHooksOf`, `abilityParam`, `setAbilityParam`, `createHookRegistrar` | FINAL; pipeline wiring STUB (not consulted) | A-lead |
| `src/sim/items/powers/clock.ts` | `PowerClock`, `createPowerClock`, `powerKey`, `heroPowerClock`, `exportHeroPowerCooldowns`, `HERO_POWER_COOLDOWNS_KEY`, `POWER_CLOCK_KEY` | FINAL | A-lead |
| `src/sim/items/powers/index.ts` | `PowerInstallCtx`, `PowerImpl`, `POWER_IMPLS`, `powerImpl`, `powerSource`, `powerInstallCtx`, `powerOfItem` | FINAL | A-lead |
| `src/sim/items/powers/index.ts` | `installPowers`, `installedPowers` | STUB (nothing installed) | A-lead |
| `src/sim/items/powers/kit.ts` | `PerTargetCooldown`, `PowerHitOpts`, `dealPowerDamage`, `fortify`, `addBarrier`, `BEHIND_FRONT_HALF_ANGLE`, `isBehind`, `weaponAverage` | FINAL | A-lead |
| `src/sim/items/powers/kit.ts` | `tempMore` | STUB (no effect) | A-lead |
| `src/sim/items/powers/<file>.ts` × 15 | `<file>: PowerImpl` | STUB (installs nothing) | A1 / A2 / A3 |
| `src/sim/fields.ts` | `FieldKind`, `FieldShape`, `FieldDef`, `FieldView`, `FieldHandle`, `addField`, `fieldsView`, `inField` | FINAL | A-lead |
| `src/sim/fields.ts` | `updateFields` | STUB (expiry only; no damage, no pull) | A-lead |
| `src/sim/stealth.ts` | `UNSEEN_KEY`, `setUnseen`, `unseenUntil`, `isUnseen` (boss viewers ignore), `clearUnseen` | FINAL | A-lead |
| `src/sim/hero/create.ts` | `heroCarry` power cooldowns via the clock export; `HERO_POWER_COOLDOWNS_KEY` re-export | FINAL seam | C |
| `src/sim/loot/types.ts` | `LootContext.pool?` | FINAL | A-lead |
| `src/sim/loot/runtime.ts` | passes `ctx.pool` to `rollDrops` | FINAL | A-lead |
| `src/content/items/pools.ts` | `ACTIVE_POOL` 'inc2' (unchanged, R2), `NAMED_POOL`, `worldLootPool` | FINAL | A-lead |
| `src/content/loot/rules.ts` | `LEGENDARY_ANCHOR_MODE` 'playedTime' (record only); `ANCHORS_LIVE` false | FINAL / data | A-lead |
| `src/sim/dungeon/generate.ts` | `GEN_VERSION` 1 (R1), `VIGIL_GEN_VERSION` 2 | decision; B bumps | B |
| `src/sim/dungeon/types.ts` | `RoomStart.vigil?`, `RoomInstance.vigil?`, floor-3 conventions (header), `RoomStart.bossPhase` doc | FINAL | B |
| `src/sim/enemies/behaviours/bossVigil.ts` | `tickBossVigil`, `initBossVigil` (wired in ai.ts) | STUB (holds ground) | B |
| `src/content/dungeons/ossuary/boss.ts` | `VIGIL_*` ids, texts, phases, timings, rig look, XP | FINAL | B |
| `src/content/dungeons/ossuary/recipe.ts` | `OSSUARY_VIGIL_GRID` | FINAL | B |
| `src/content/dungeons/ossuary/fallback.ts` | `OSSUARY_VIGIL_FALLBACK_FLOOR`, `vigilFallbackLayout` (+ `h`, `cellsH`, `genVersion` in the floor description; Inc 2 floors byte-identical) | fixture / fallback | B |
| `src/meta/expedition.ts` | `recordBossPhase`, `recordBossDeath`, `vigilKillProgress` | W0 bodies (rules) | C |
| `src/app/profile/types.ts` | `ProfileService.recordVigilKill?`, `VigilKillInfo` | optional member; STUB = absent | C |
| `src/ui/types.ts` | `UiCallbacks.onTryReveal`, `StairsSummary.runEnd?` | FINAL (types) | L |
| `src/ui/callbackStubs.ts` | `onTryReveal` no-op | STUB | E (F wires) |
| `src/ui/screens/PauseScreen.ts` | `ROLE_NAMES.boss_vigil` | compile-driven | E |
| `src/audio/synth/recipes/m2stubs.ts` | `boss_choir`, `ember_lane` stub recipes | STUB | F |
| `src/app/features.ts` | `vigil`, `named` 'off' (documented) | lead values | F (file) |

**Fixtures:** `tests/fixtures/items/sampleNamed.ts` (15 named items, frozen from the real roller; A-lead),
`tests/fixtures/layouts/floor3-vigil.json` + `vigilFixtureLayout` (B), `tests/fixtures/dungeonHud.ts` Vigil states (B),
`tests/fixtures/saves/inc2/profile-floor3.json` (FROZEN; C), `tests/helpers/powers.ts` (lead).

## 4. Lead decisions already taken (owner ruling 2026-12-01, STATUS "Decisions")

- **Item 5 — floor-3 gate "Leave it?": yes, the same rule as the stairs** → R5 (F: the flow and the summary call with
  `runEnd`; E: the "Leave it?"-only step; B: the exits it comes from).
- **Item 6 — trapdoor re-arm only after the hero leaves the room** → R16 (B; SPEC §6.9 r2.8).
- **Item 7 — floor view stays `preview`** → R17 (D; PLAN §4.9 cut 1 taken).
- **Q2 / Q3 defaults** → R18 (A-lead; ROADMAP C8 *M2 note*).
- **Item 4 — P(interesting Rare by 30 min)** is re-measured with the anchors live: the A-lead's harness v2.

## 5. Open questions (each with the default the streams use)

1. **Arena exit position** (R5): "the arena's far side" — B places the open gate with the arena template (default: the
   `K` boss-start tile's opposite wall centre).
2. **Choir adds and the room HUD:** `remaining` counts the boss plus living choir husks (default, as packs do); the choir
   never registers loot or XP (SPEC §4.1).
3. **`DamageSpec.fromStatus` on ordinary status ticks:** default no (only powers that need to recognise their own drain
   set it); the A-lead may set it in status.ts if a power test needs it.
4. **Power sounds:** no SfxId for thunder / motes / eruption / rift (SPEC lists none); default silent apart from the
   existing impact sounds; F requests ids from the lead if wanted (additive).
5. **`named` off and Inc 4:** `worldLootPool(false)` caps at 'inc2', which would also hide 'inc4' content; revisit at the
   Inc 4 W0 (moot if `named` is 'on' by then).
6. **`'inc3'` flip at integration:** `item-affix-eligibility` / `item-describe` / `ui-tooltip` roll their fixed sets with
   explicit pools since Inc 2; expect only active-pool pins to move (as at the Inc 2 W0, §3 of its hand-off).

## 6. SPEC / PLAN gaps found at W0 (and how they were closed)

- GEN_VERSION: "a saved floor 3 restarts" vs the seed / contentHash hashing GEN_VERSION for every floor → R1.
- PLAN §4.4 puts the GEN_VERSION bump and the 'inc3' pool in W0; both would ship placeholders or mislabelled layouts
  before their streams' work → R1, R2.
- The `vigil` and `named` flags had no defined path into the sim (generator and pool are global) → R2, R3.
- SPEC §6.12 does not say how a Vigil expedition ends after the kill → R5; nor the floor-3 exit role (RoomRole has both
  `'exit'` and `'antechamber'`) → R4.
- SPEC §5.6 "resume at the phase start" vs Inc 2 R7 (deaths rise at the floor entry) → R6.
- Inc 2's "floor 3 unlocks the next Descent until the Vigil ships" vs a hidden Vigil → R7.
- SPEC §3.8: no bridge between the per-hero PowerClock and C's `heroCarry` (a static map) → R9; "pruned on 'killed'"
  for PerTargetCooldown would need an event handle outside the registrar (and a depth-guarded proc misses proc kills) →
  lazy pruning of dead targets; `HookRegistrar.proc(def: ProcDef)` made generic (compatible).
- `progress.vigilKills` "per Descent" had no index convention → index = Descent − 1, zero-filled.
- SPEC §4.3 F's "boss audio (bell, phase, choir)" had no choir SfxId; ember lanes had none → two stub ids (R12).
- Ember lanes are "ground damage, not the Burn status" with no mechanism named; `sim/fields.ts` is the SPEC's "ground
  damage fields" → R10.
- PLAN §4.3 D "floor-view default switch if gated" is moot under the owner ruling → R17.
- PLAN §4.4 lists `LEGENDARY_ANCHOR_MODE` as W0 work; it already existed with the default value → record only (R18).

## 7. Verification (lead, this delta)

- `npx tsc --noEmit`: clean.
- `CI=true npx vitest run` ×2: 231 files, 2 997 tests passed, 6 skipped, 5 todo, on each run (22 new files — 15
  `tests/powers/*`, 7 `*-inc3-w0-stubs`; changed: `audio-w0-stubs` and `audio-synth` for the two SFX ids, `w0-contracts`
  for the lead block; baseline before the delta 209 / 2 888 / 5 / 3).
- `tests/lab-golden.test.ts` and `tests/arch-boundaries.test.ts`: unedited and green. `npm run build`: pass.
- Not run (not required at W0): `npm run sim`, `npm run build:single`, `npm run smoke`.
