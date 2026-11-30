# Loot harness report v1 (M2 Increment 2)

Generated 2026-11-30 by `tests/balance/loot.sim.ts` (`npm run sim`) in 131.4 s.

**What is real:** the game's own `rollDrops` (cascade, gates, TF, floors, keyed streams, the first-runs urn), the hero's
ledger, the game's drop keys, C's `isInterestingRare` / `estimate`, A's equip rules, the XP curve, and the floors:
generateFloor (GEN_VERSION 1, contentHash 'w0' = the W0 stub: the three authored fallback floors; 300 cached run seeds × 3 floors × 5 Descents), walked room by room with their encounter rosters, chests, the opening urn and the secret reliquary.
**What is a model:** the clock (per-role seconds: fallback (SPEC §4.13 constants)), skill (LogNormal 0.25), the secret-find chances
(0.6 first visit, 0.85 later [est]), deaths (5 % of floors × 1.5 time), no bag (items above the hero's level are
discarded), a greedy equip policy, and the C7 decision PROXY (mixed-delta item or two competing Magic+ upgrades for one
slot on a floor; navigation never counts). Inc 2 build: pool `inc2` (no named item exists yet, so no Legendary),
played-time anchors OFF (they go live with Inc 3), no Vigil (floor 3 ends at the sealed gate; completing it unlocks the
next Descent). C2 is decided by harness v2 (Inc 3); these rates are the Inc 2 evidence (rolls/h, Rare/h, Ash/h, the
session guarantees, the C7 proxy).

Pace constants (SPEC §4.13): {"skillSigma":0.25,"combatBase":6,"combatPerBudget":3.5,"combatNoise":0.2,"combatMinFactor":0.6,"combatBudget":6.5,"eliteSec":45,"treasureSec":12,"treasureGuardSec":20,"treasureGuardChance":0.5,"transitSec":8,"transitStragglerSec":2,"transitStragglers":1,"entrySec":4,"exitSec":6,"fontSec":6,"vigilBaseSec":8,"vigilSec":85,"vigilRetryChance":0.15,"vigilRetryMult":1.6,"doorSec":1,"backtrackSec":2.9,"floorSummarySec":6,"secretDetourSec":11,"deathChance":0.05,"deathMult":1.5,"chapelSec":90,"courtyardIntroSec":3,"courtyardBetweenSec":4,"courtyardChestWalkSec":6,"courtyardEndSec":2.5}

## Verdicts (profile `ossuary`, anchors off; generated)

- Floor time P50 4.5 / P90 6.0 min: meets ≤ 5.0 / ≤ 6.5 (pace model; dungeon.sim owns this gate).
- 2-minute guarantee (drop + equipped upgrade ≤ 120 s): 100.0 % — meets every player.
- 5-minute floor, ≥ 1 elite and ≥ 1 chest: 100.0 % — meets every floor.
- C7 decision proxy: 30.4 % of floors — **MISSES** ≥ 80 %.
- 15-minute session: ≥ 2 elites 100.0 %, Enhance +1 from its own Ash 100.0 % — meets (always / ≥ 90 %).
- P(interesting Rare by 30 min): 60.0 % — **MISSES** ≥ 80 % (anchors off; the anchors-on sensitivity below).
- First interesting Rare P50 23.6 min (C2 band 17–23 with anchors, harness v2): **MISSES** the band.
- Items above the hero's level at pickup: 29.2 % of all items (18.2 % of the first-30-min Rares): the highest-Descent policy (a new Descent every expedition in Inc 2) outruns the XP curve, which lowers the upgrade, interesting-Rare and C7 numbers above.
- Grave Ash 484 per hour of play (SPEC §4.12 estimate ≈ 240; the rate is unchanged pending the owner).
- Anchor fallbacks 0 (anchors off); suppressed duplicates: not modelled (the runtime counts them; expected 0).

Sensitivity, anchors on: P(interesting Rare by 30 min) 77.1 %, first interesting Rare P50 23.0 / P90 87.5 min, Rare anchors 434 with 189 fallbacks (target 0).

## Profile `ossuary` · pool `inc2` · anchors off · Vigil none · 1000 players × 3 h

| Measure (min of play) | P10 | P50 | P90 | Target (SPEC §1.2 / §4.13) |
|---|---|---|---|---|
| floor | 3.5 | 4.5 | 6.0 | P50 ≤ 5.0 · P90 ≤ 6.5 (dungeon.sim gates it) |
| firstDrop | 0.5 | 0.7 | 0.9 | ≤ 2 (the opening urn) |
| firstUpgrade | 0.5 | 0.7 | 0.9 | ≤ 2 |
| firstRare | 10.5 | 15.4 | 27.8 | — |
| firstInterestingRare | 11.8 | 23.6 | 111.3 | C2: 8.4–11.4 · **17–23** · 24.3–32.9 (anchors on, harness v2) |
| firstLegendary | > horizon | > horizon | > horizon | C2: 23–31 · **46–62** · 59.5–80.5 (Inc 3) |
| laterLegendary | > horizon | > horizon | > horizon | — |
| level10 | 48.8 | 59.0 | 73.4 | — |
| level20 | 172.4 | > horizon | > horizon | — |

**Session guarantees (SPEC §1.2)**

| Guarantee | Measured | Target |
|---|---|---|
| 2 min: an item drop and an equipped upgrade within 120 s of play | 100.0 % of players | every run (the urn) |
| 5 min: floors with ≥ 1 elite and ≥ 1 chest | 100.0 % of 40209 floors | 100 % |
| 5 min: floors with a C7 decision candidate (proxy) | 30.4 % (mixed 28.0 % · competing 4.1 %) | ≥ 80 % |
| 15 min (floors 1–2, median 9.6 min): ≥ 2 elites | 100.0 % | always |
| 15 min: the session's own Grave Ash ≥ Enhance +1 (10 Ash) | 100.0 % (both: 100.0 %) | ≥ 90 % [est] |
| 30 min: P(an interesting Rare by 30 min of play) | 60.0 % | ≥ 80 % |

| Source | item rolls / h |
|---|---|
| chest | 25.8 |
| elite | 25.8 |
| kill | 24.8 |
| secret | 19.5 |
| urn | 4.3 |
| **all** | **100.3** |

Rarity histogram: common 49.38 % · magic 42.73 % · rare 7.89 %
Rare per hour 7.91 · Legendary per hour 0.00 · Legendary-eligible item rolls per hour (Ossuary, area ≥ 4, ≥ 20 min; the pool decides) 89.5
Items above the hero's level at pickup: 29.2 % of all items, 18.2 % of the Rares found in the first 30 min (they cannot be equipped yet, so they are neither upgrades nor interesting; required level = item level − 3, and the highest-Descent policy unlocks a Descent per expedition)
Pity triggers per 10 h: 0.00 (0.0 % of Legendaries; target < 12 %)
Anchors: Rare 0, Legendary 0, fallbacks 0 (target 0)
Grave Ash per hour 484.1 · Oath Embers per hour 11.48 · Martyr's Tears per hour 0.00

## Profile `courtyardFirst` · pool `inc2` · anchors off · Vigil none · 1000 players × 3 h

| Measure (min of play) | P10 | P50 | P90 | Target (SPEC §1.2 / §4.13) |
|---|---|---|---|---|
| floor | 3.5 | 4.5 | 6.0 | P50 ≤ 5.0 · P90 ≤ 6.5 (dungeon.sim gates it) |
| firstDrop | 0.3 | 0.4 | 0.6 | ≤ 2 (the opening urn) |
| firstUpgrade | 0.3 | 0.4 | 0.6 | ≤ 2 |
| firstRare | 22.4 | 28.0 | 40.5 | — |
| firstInterestingRare | 24.4 | 38.1 | 111.4 | C2: 8.4–11.4 · **17–23** · 24.3–32.9 (anchors on, harness v2) |
| firstLegendary | > horizon | > horizon | > horizon | C2: 23–31 · **46–62** · 59.5–80.5 (Inc 3) |
| laterLegendary | > horizon | > horizon | > horizon | — |
| level10 | 52.5 | 62.4 | 78.2 | — |
| level20 | 177.7 | > horizon | > horizon | — |

**Session guarantees (SPEC §1.2)**

| Guarantee | Measured | Target |
|---|---|---|
| 2 min: an item drop and an equipped upgrade within 120 s of play | 100.0 % of players | every run (the urn) |
| 5 min: floors with ≥ 1 elite and ≥ 1 chest | 100.0 % of 37668 floors | 100 % |
| 5 min: floors with a C7 decision candidate (proxy) | 34.8 % (mixed 32.7 % · competing 4.0 %) | ≥ 80 % |
| 15 min (floors 1–2, median 9.6 min): ≥ 2 elites | 100.0 % | always |
| 15 min: the session's own Grave Ash ≥ Enhance +1 (10 Ash) | 100.0 % (both: 100.0 %) | ≥ 90 % [est] |
| 30 min: P(an interesting Rare by 30 min of play) | 29.6 % | ≥ 80 % |

| Source | item rolls / h |
|---|---|
| chest | 25.6 |
| elite | 25.6 |
| kill | 25.6 |
| secret | 18.1 |
| urn | 5.0 |
| **all** | **99.9** |

Rarity histogram: common 50.95 % · magic 41.73 % · rare 7.32 %
Rare per hour 7.32 · Legendary per hour 0.00 · Legendary-eligible item rolls per hour (Ossuary, area ≥ 4, ≥ 20 min; the pool decides) 88.1
Items above the hero's level at pickup: 17.2 % of all items, 0.0 % of the Rares found in the first 30 min (they cannot be equipped yet, so they are neither upgrades nor interesting; required level = item level − 3, and the highest-Descent policy unlocks a Descent per expedition)
Pity triggers per 10 h: 0.00 (0.0 % of Legendaries; target < 12 %)
Anchors: Rare 0, Legendary 0, fallbacks 0 (target 0)
Grave Ash per hour 472.2 · Oath Embers per hour 10.74 · Martyr's Tears per hour 0.00

## Profile `ossuary` · pool `inc2` · anchors on · Vigil none · 1000 players × 3 h

| Measure (min of play) | P10 | P50 | P90 | Target (SPEC §1.2 / §4.13) |
|---|---|---|---|---|
| floor | 3.5 | 4.5 | 6.0 | P50 ≤ 5.0 · P90 ≤ 6.5 (dungeon.sim gates it) |
| firstDrop | 0.5 | 0.7 | 0.9 | ≤ 2 (the opening urn) |
| firstUpgrade | 0.5 | 0.7 | 0.9 | ≤ 2 |
| firstRare | 10.5 | 15.4 | 26.0 | — |
| firstInterestingRare | 11.8 | 23.0 | 87.5 | C2: 8.4–11.4 · **17–23** · 24.3–32.9 (anchors on, harness v2) |
| firstLegendary | > horizon | > horizon | > horizon | C2: 23–31 · **46–62** · 59.5–80.5 (Inc 3) |
| laterLegendary | > horizon | > horizon | > horizon | — |
| level10 | 48.8 | 59.0 | 73.4 | — |
| level20 | 172.4 | > horizon | > horizon | — |

**Session guarantees (SPEC §1.2)**

| Guarantee | Measured | Target |
|---|---|---|
| 2 min: an item drop and an equipped upgrade within 120 s of play | 100.0 % of players | every run (the urn) |
| 5 min: floors with ≥ 1 elite and ≥ 1 chest | 100.0 % of 40209 floors | 100 % |
| 5 min: floors with a C7 decision candidate (proxy) | 30.5 % (mixed 28.0 % · competing 4.2 %) | ≥ 80 % |
| 15 min (floors 1–2, median 9.6 min): ≥ 2 elites | 100.0 % | always |
| 15 min: the session's own Grave Ash ≥ Enhance +1 (10 Ash) | 100.0 % (both: 100.0 %) | ≥ 90 % [est] |
| 30 min: P(an interesting Rare by 30 min of play) | 77.1 % | ≥ 80 % |

| Source | item rolls / h |
|---|---|
| chest | 25.8 |
| elite | 25.8 |
| kill | 24.8 |
| secret | 19.5 |
| urn | 4.3 |
| **all** | **100.3** |

Rarity histogram: common 49.32 % · magic 42.67 % · rare 8.02 %
Rare per hour 8.04 · Legendary per hour 0.00 · Legendary-eligible item rolls per hour (Ossuary, area ≥ 4, ≥ 20 min; the pool decides) 89.5
Items above the hero's level at pickup: 29.2 % of all items, 19.0 % of the Rares found in the first 30 min (they cannot be equipped yet, so they are neither upgrades nor interesting; required level = item level − 3, and the highest-Descent policy unlocks a Descent per expedition)
Pity triggers per 10 h: 0.00 (0.0 % of Legendaries; target < 12 %)
Anchors: Rare 434, Legendary 0, fallbacks 189 (target 0)
Grave Ash per hour 484.1 · Oath Embers per hour 11.48 · Martyr's Tears per hour 0.00

