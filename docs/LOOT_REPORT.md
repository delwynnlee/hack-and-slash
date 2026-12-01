# Loot harness report v2 (M2 Increment 3)

Generated 2026-12-01 by `tests/balance/loot.sim.ts` (`npm run sim`) in 647.7 s.

**What is real:** the game's own `rollDrops` (cascade, gates, TF, floors, keyed streams, the first-runs urn, the
played-time anchors, pity, the named pick with its discovery weight, the Vigil's first-kill bonus and Tears), the hero's
ledger, the game's drop keys, C's `isInterestingRare` / `estimate`, A's equip rules, the XP curve, and the floors:
generateFloor (GEN_VERSION 1, contentHash '1510ouu15z5up8'; 300 cached run seeds × 3 floors × 5 Descents), walked room by room with their encounter rosters, chests, the opening urn and the secret reliquary.
**What is a model:** the clock (per-role seconds: calibrated (dungeon.sim DUNGEON_PACE: bot seconds × humanPace 1.3; combat measured at budget 5.80, the generator sample's mean)), skill (LogNormal 0.25), the secret-find chances
(0.6 first visit, 0.85 later [est]), deaths (5 % of floors × 1.5 time), no bag (items above the hero's level are
discarded; the bag sensitivity keeps them), the highest-Descent policy (the parity sensitivity holds the Descent at the
hero's level), a greedy equip policy, the C7 decision PROXY (mixed-delta item or two competing Magic+ upgrades for one
slot on a floor; navigation never counts), and **the Ashen Vigil**: fought after floor 3 (8 s + 85 s × skill, 15 % need
a second attempt × 1.6) at area min(16, area(d, 3) + 1); its drops are the game's (`ossuaryVigilKey`, source `boss`); its
first kill per Descent unlocks the next one. Floor 3 is this build's generator floor (the GEN_VERSION stated above): B's
GEN_VERSION 2 floor 3 with its antechamber and arena lands at the Inc 3 integration, so re-run after it.
**Settings (harness v2):** pool `inc3` passed explicitly (all 14 Legendaries and the Mythic; the build's ACTIVE_POOL
stays `inc2` until the lead flips it at the integration, R2), anchors live (`ANCHORS_LIVE`, LEGENDARY_ANCHOR_MODE
`playedTime`), the Vigil modelled. The powers do not matter here (eligibility and selection only).

Pace constants (SPEC §4.13): {"skillSigma":0.25,"combatBase":6,"combatPerBudget":3.5,"combatNoise":0.2,"combatMinFactor":0.6,"combatBudget":6.5,"eliteSec":45,"treasureSec":12,"treasureGuardSec":20,"treasureGuardChance":0.5,"transitSec":8,"transitStragglerSec":2,"transitStragglers":1,"entrySec":4,"exitSec":6,"fontSec":6,"vigilBaseSec":8,"vigilSec":85,"vigilRetryChance":0.15,"vigilRetryMult":1.6,"doorSec":1,"backtrackSec":2.9,"floorSummarySec":6,"secretDetourSec":11,"deathChance":0.05,"deathMult":1.5,"chapelSec":90,"courtyardIntroSec":3,"courtyardBetweenSec":4,"courtyardChestWalkSec":6,"courtyardEndSec":2.5}

## C2 (M2_PLAN §4.7): profile `ossuary` · pool `inc3` · anchors live · Vigil modelled · 1000 players × 3 h — **PASS**

| Measure (min of play) | P10 | P50 | P90 | Band P10 · P50 · P90 (± 15 %) | In band |
|---|---|---|---|---|---|
| First interesting Rare | 11.1 | 19.0 | 30.4 | 8.4–11.4 · 17–23 · 24.3–32.9 | yes |
| First Legendary | 28.8 | 48.2 | 65.5 | 23–31 · 46–62 · 59.5–80.5 | yes |

- Pity triggers: 0.3 % of Legendaries (0.04 per 10 h) — meets < 12 %.
- Anchor fallbacks 0 of 287 interesting-Rare anchors (target 0); Legendary anchors 366 (players 1000).
- P(an interesting Rare by 30 min of play): 88.6 % — meets ≥ 80 % (SPEC §1.2).
- Courtyard-first sensitivity (reported, does not gate C2): first interesting Rare 21.6 / 26.5 / 31.5 min, first Legendary 29.7 / 49.1 / 67.4 min, P(interesting Rare by 30 min) 81.2 %.

### Tuning record (SPEC §4.13 knob order: P10 movers, then P90, then P50)

| Step | Knob | Change | First interesting Rare P10 / P50 / P90 | First Legendary P10 / P50 / P90 | Anchor fallbacks |
|---|---|---|---|---|---|
| r2 values | — | anchors live, Vigil modelled, pool inc3 (before any knob) | 7.3 / 15.7 / 29.9 | 24.4 / 45.5 / 65.2 | 14 |
| anchor build (not a knob) | interesting-Rare anchor construction | item level ≤ hero level + 3; bases able to reach +3 %; 8th attempt on the best reference | 7.3 / 15.7 / 29.7 | 24.4 / 45.5 / 65.2 | 0 |
| 1 (P10) | rareMinArea (Ossuary) | 4 → 5 (the courtyard keeps 4) | 11.1 / 19.0 / 30.3 | 24.3 / 45.5 / 65.2 | 0 |
| 1 (P10) | legendaryMinPlaySec | 20 → 25 min | 11.1 / 19.0 / 30.4 | 28.8 / 48.2 / 65.5 | 0 |

Measured on: the A-lead's tuning runs (tests/balance/loot.sim.ts TUNING: 1 000 players, seeds 1–1 000, 2.5 h, the gating profile, C7 off); each row after its step, in the SPEC §4.13 order. Knobs live in src/content/loot/rules.ts and are written back to GAME_BALANCE §8.

## Other verdicts (SPEC §1.2 session guarantees, C7 proxy, rates)

### Verdicts (profile `ossuary`, anchors on, Descent highest; generated)

- Floor time P50 2.9 / P90 3.6 min: meets ≤ 5.0 / ≤ 6.5 (pace model; dungeon.sim owns this gate).
- 2-minute guarantee (drop + equipped upgrade ≤ 120 s): 100.0 % — meets every player.
- 5-minute floor, ≥ 1 elite and ≥ 1 chest: 100.0 % — meets every floor.
- C7 decision proxy: 41.5 % of floors — **MISSES** ≥ 80 %.
- 15-minute session: ≥ 2 elites 100.0 %, Enhance +1 from its own Ash 100.0 % — meets (always / ≥ 90 %).
- P(interesting Rare by 30 min): 88.6 % — meets ≥ 80 %.
- First interesting Rare P50 19.0 min (C2 band 17–23): meets the band.
- Items above the hero's level at pickup: 8.5 % of all items (39.3 % of the first-30-min Rares): the highest-Descent policy (a new Descent after every first Vigil kill) outruns the XP curve, which lowers the upgrade, interesting-Rare and C7 numbers above.
- Grave Ash 911 per hour of play (SPEC §4.12 estimate ≈ 240; the rate is unchanged pending the owner).
- Anchor fallbacks 0; suppressed duplicates: not modelled (the runtime counts them; expected 0).

Sensitivity, anchors off: P(interesting Rare by 30 min) 74.5 %, first interesting Rare P10 / P50 / P90 11.1 / 19.0 / 47.8 min, first Legendary 28.8 / 49.9 / 92.4 min, pity 0.5 % of Legendaries, Rare anchors 0 with 0 fallbacks.

**Model sensitivities** (is the C7 / 30-minute miss a model artefact?): the same profile with the Descent held at hero-level parity and / or a bag that keeps above-level items and offers them again on level-up.

| Run | C7 proxy (mixed · competing) | P(interesting Rare by 30 min) | first interesting Rare P50 | items above level | median Descent, first 30 min | bag kept / offered per player |
|---|---|---|---|---|---|---|
| Descent highest | 41.5 % (39.0 % · 4.4 %) | 88.6 % | 19.0 min | 8.5 % | 2 | — |
| Descent parity | 41.8 % (39.5 % · 3.9 %) | 80.2 % | 25.8 min | 1.7 % | 1 | — |
| Descent highest + bag | 43.2 % (40.9 % · 4.8 %) | 94.6 % | 16.1 min | 8.5 % | 2 | 43.9 / 43.9 |
| Descent parity + bag | 41.9 % (39.8 % · 3.7 %) | 84.2 % | 23.9 min | 1.7 % | 1 | 8.9 / 8.9 |

Reading (generated): the model variants move the C7 proxy from 41.5 % to at most 43.2 % (Descent highest + bag), still below 80 %: the miss is not the Descent policy or the missing bag alone but the per-floor item stream (9.5 item rolls per floor over 10 slots; mixed-delta items 40.9 %, competing upgrades 4.8 % of floors at best); P(interesting Rare by 30 min) reaches 94.6 % in a model variant.

## Profile `ossuary` · pool `inc3` · anchors on · Descent highest · Vigil modelled · 1000 players × 3 h

| Measure (min of play) | P10 | P50 | P90 | Target (SPEC §1.2 / §4.13) |
|---|---|---|---|---|
| floor | 2.4 | 2.9 | 3.6 | P50 ≤ 5.0 · P90 ≤ 6.5 (dungeon.sim gates it) |
| firstDrop | 0.2 | 0.4 | 0.5 | ≤ 2 (the opening urn) |
| firstUpgrade | 0.2 | 0.4 | 0.5 | ≤ 2 |
| firstRare | 8.9 | 11.8 | 18.7 | — |
| firstInterestingRare | 11.1 | 19.0 | 30.4 | C2: 8.4–11.4 · **17–23** · 24.3–32.9 |
| firstLegendary | 28.8 | 48.2 | 65.5 | C2: 23–31 · **46–62** · 59.5–80.5 |
| laterLegendary | 3.7 | 22.4 | 68.1 | — |
| level10 | 26.7 | 32.4 | 40.5 | — |
| level20 | 90.8 | 109.2 | 135.5 | — |

**Session guarantees (SPEC §1.2)**

| Guarantee | Measured | Target |
|---|---|---|
| 2 min: an item drop and an equipped upgrade within 120 s of play | 100.0 % of players | every run (the urn) |
| 5 min: floors with ≥ 1 elite and ≥ 1 chest | 100.0 % of 52875 floors | 100 % |
| 5 min: floors with a C7 decision candidate (proxy) | 41.5 % (mixed 39.0 % · competing 4.4 %) | ≥ 80 % |
| 15 min (floors 1–2, median 5.7 min): ≥ 2 elites | 100.0 % | always |
| 15 min: the session's own Grave Ash ≥ Enhance +1 (10 Ash) | 100.0 % (both: 100.0 %) | ≥ 90 % [est] |
| 30 min: P(an interesting Rare by 30 min of play) | 88.6 % | ≥ 80 % |

| Source | item rolls / h |
|---|---|
| boss | 24.4 |
| chest | 35.2 |
| elite | 34.6 |
| kill | 40.7 |
| secret | 26.6 |
| urn | 5.7 |
| **all** | **167.2** |

Rarity histogram: common 43.01 % · magic 46.99 % · rare 9.04 % · legendary 0.89 % · mythic 0.07 %
Rare per hour 15.11 · Legendary per hour 1.49 · Legendary-eligible item rolls per hour (Ossuary, area ≥ 4, ≥ 25 min; the pool decides) 144.9
Items above the hero's level at pickup: 8.5 % of all items, 39.3 % of the Rares found in the first 30 min (they cannot be equipped yet, so they are neither upgrades nor interesting; required level = item level − 3, and the highest-Descent policy unlocks a Descent per expedition)
Pity triggers per 10 h: 0.04 (0.3 % of Legendaries; target < 12 %)
Anchors: Rare 287, Legendary 366, fallbacks 0 (target 0)
Grave Ash per hour 911.3 · Oath Embers per hour 31.40 · Martyr's Tears per hour 0.65

## Profile `courtyardFirst` · pool `inc3` · anchors on · Descent highest · Vigil modelled · 1000 players × 3 h

| Measure (min of play) | P10 | P50 | P90 | Target (SPEC §1.2 / §4.13) |
|---|---|---|---|---|
| floor | 2.4 | 2.9 | 3.6 | P50 ≤ 5.0 · P90 ≤ 6.5 (dungeon.sim gates it) |
| firstDrop | 0.3 | 0.4 | 0.6 | ≤ 2 (the opening urn) |
| firstUpgrade | 0.3 | 0.4 | 0.6 | ≤ 2 |
| firstRare | 20.3 | 23.8 | 28.8 | — |
| firstInterestingRare | 21.6 | 26.5 | 31.5 | C2: 8.4–11.4 · **17–23** · 24.3–32.9 |
| firstLegendary | 29.7 | 49.1 | 67.4 | C2: 23–31 · **46–62** · 59.5–80.5 |
| laterLegendary | 3.4 | 22.0 | 67.9 | — |
| level10 | 34.7 | 40.9 | 49.7 | — |
| level20 | 99.3 | 117.6 | 144.1 | — |

**Session guarantees (SPEC §1.2)**

| Guarantee | Measured | Target |
|---|---|---|
| 2 min: an item drop and an equipped upgrade within 120 s of play | 100.0 % of players | every run (the urn) |
| 5 min: floors with ≥ 1 elite and ≥ 1 chest | 100.0 % of 49440 floors | 100 % |
| 5 min: floors with a C7 decision candidate (proxy) | 42.5 % (mixed 40.9 % · competing 3.1 %) | ≥ 80 % |
| 15 min (floors 1–2, median 5.7 min): ≥ 2 elites | 100.0 % | always |
| 15 min: the session's own Grave Ash ≥ Enhance +1 (10 Ash) | 100.0 % (both: 100.0 %) | ≥ 90 % [est] |
| 30 min: P(an interesting Rare by 30 min of play) | 81.2 % | ≥ 80 % |

| Source | item rolls / h |
|---|---|
| boss | 23.0 |
| chest | 34.4 |
| elite | 33.8 |
| kill | 40.6 |
| secret | 24.7 |
| urn | 6.3 |
| **all** | **162.8** |

Rarity histogram: common 43.97 % · magic 46.25 % · rare 8.80 % · legendary 0.91 % · mythic 0.07 %
Rare per hour 14.32 · Legendary per hour 1.48 · Legendary-eligible item rolls per hour (Ossuary, area ≥ 4, ≥ 25 min; the pool decides) 144.8
Items above the hero's level at pickup: 3.8 % of all items, 0.0 % of the Rares found in the first 30 min (they cannot be equipped yet, so they are neither upgrades nor interesting; required level = item level − 3, and the highest-Descent policy unlocks a Descent per expedition)
Pity triggers per 10 h: 0.06 (0.4 % of Legendaries; target < 12 %)
Anchors: Rare 545, Legendary 432, fallbacks 0 (target 0)
Grave Ash per hour 870.6 · Oath Embers per hour 29.32 · Martyr's Tears per hour 0.65

## Profile `ossuary` · pool `inc3` · anchors off · Descent highest · Vigil modelled · 1000 players × 3 h

| Measure (min of play) | P10 | P50 | P90 | Target (SPEC §1.2 / §4.13) |
|---|---|---|---|---|
| floor | 2.4 | 2.9 | 3.6 | P50 ≤ 5.0 · P90 ≤ 6.5 (dungeon.sim gates it) |
| firstDrop | 0.2 | 0.4 | 0.5 | ≤ 2 (the opening urn) |
| firstUpgrade | 0.2 | 0.4 | 0.5 | ≤ 2 |
| firstRare | 8.9 | 11.8 | 18.7 | — |
| firstInterestingRare | 11.1 | 19.0 | 47.8 | C2: 8.4–11.4 · **17–23** · 24.3–32.9 |
| firstLegendary | 28.8 | 49.9 | 92.4 | C2: 23–31 · **46–62** · 59.5–80.5 |
| laterLegendary | 3.5 | 21.8 | 66.6 | — |
| level10 | 26.7 | 32.4 | 40.5 | — |
| level20 | 90.8 | 109.2 | 135.5 | — |

**Session guarantees (SPEC §1.2)**

| Guarantee | Measured | Target |
|---|---|---|
| 2 min: an item drop and an equipped upgrade within 120 s of play | 100.0 % of players | every run (the urn) |
| 5 min: floors with ≥ 1 elite and ≥ 1 chest | 100.0 % of 52875 floors | 100 % |
| 5 min: floors with a C7 decision candidate (proxy) | 41.5 % (mixed 39.0 % · competing 4.3 %) | ≥ 80 % |
| 15 min (floors 1–2, median 5.7 min): ≥ 2 elites | 100.0 % | always |
| 15 min: the session's own Grave Ash ≥ Enhance +1 (10 Ash) | 100.0 % (both: 100.0 %) | ≥ 90 % [est] |
| 30 min: P(an interesting Rare by 30 min of play) | 74.5 % | ≥ 80 % |

| Source | item rolls / h |
|---|---|
| boss | 24.4 |
| chest | 35.2 |
| elite | 34.6 |
| kill | 40.7 |
| secret | 26.6 |
| urn | 5.7 |
| **all** | **167.2** |

Rarity histogram: common 43.05 % · magic 47.04 % · rare 8.99 % · legendary 0.85 % · mythic 0.07 %
Rare per hour 15.04 · Legendary per hour 1.42 · Legendary-eligible item rolls per hour (Ossuary, area ≥ 4, ≥ 25 min; the pool decides) 144.9
Items above the hero's level at pickup: 8.5 % of all items, 40.4 % of the Rares found in the first 30 min (they cannot be equipped yet, so they are neither upgrades nor interesting; required level = item level − 3, and the highest-Descent policy unlocks a Descent per expedition)
Pity triggers per 10 h: 0.07 (0.5 % of Legendaries; target < 12 %)
Anchors: Rare 0, Legendary 0, fallbacks 0 (target 0)
Grave Ash per hour 911.3 · Oath Embers per hour 31.40 · Martyr's Tears per hour 0.65

## Profile `ossuary` · pool `inc3` · anchors on · Descent parity · Vigil modelled · 1000 players × 3 h

| Measure (min of play) | P10 | P50 | P90 | Target (SPEC §1.2 / §4.13) |
|---|---|---|---|---|
| floor | 2.4 | 2.9 | 3.6 | P50 ≤ 5.0 · P90 ≤ 6.5 (dungeon.sim gates it) |
| firstDrop | 0.2 | 0.4 | 0.5 | ≤ 2 (the opening urn) |
| firstUpgrade | 0.2 | 0.4 | 0.5 | ≤ 2 |
| firstRare | 9.1 | 15.4 | 26.3 | — |
| firstInterestingRare | 19.0 | 25.8 | 31.8 | C2: 8.4–11.4 · **17–23** · 24.3–32.9 |
| firstLegendary | 29.2 | 49.4 | 66.2 | C2: 23–31 · **46–62** · 59.5–80.5 |
| laterLegendary | 3.6 | 22.9 | 69.0 | — |
| level10 | 30.5 | 36.8 | 46.0 | — |
| level20 | 96.5 | 116.5 | 144.3 | — |

**Session guarantees (SPEC §1.2)**

| Guarantee | Measured | Target |
|---|---|---|
| 2 min: an item drop and an equipped upgrade within 120 s of play | 100.0 % of players | every run (the urn) |
| 5 min: floors with ≥ 1 elite and ≥ 1 chest | 100.0 % of 52827 floors | 100 % |
| 5 min: floors with a C7 decision candidate (proxy) | 41.8 % (mixed 39.5 % · competing 3.9 %) | ≥ 80 % |
| 15 min (floors 1–2, median 5.7 min): ≥ 2 elites | 100.0 % | always |
| 15 min: the session's own Grave Ash ≥ Enhance +1 (10 Ash) | 100.0 % (both: 100.0 %) | ≥ 90 % [est] |
| 30 min: P(an interesting Rare by 30 min of play) | 80.2 % | ≥ 80 % |

| Source | item rolls / h |
|---|---|
| boss | 24.4 |
| chest | 35.2 |
| elite | 34.5 |
| kill | 40.6 |
| secret | 26.6 |
| urn | 5.7 |
| **all** | **167.0** |

Rarity histogram: common 43.17 % · magic 47.18 % · rare 8.71 % · legendary 0.88 % · mythic 0.06 %
Rare per hour 14.54 · Legendary per hour 1.47 · Legendary-eligible item rolls per hour (Ossuary, area ≥ 4, ≥ 25 min; the pool decides) 144.5
Items above the hero's level at pickup: 1.7 % of all items, 15.7 % of the Rares found in the first 30 min (they cannot be equipped yet, so they are neither upgrades nor interesting; required level = item level − 3, and the highest-Descent policy unlocks a Descent per expedition)
Pity triggers per 10 h: 0.03 (0.2 % of Legendaries; target < 12 %)
Anchors: Rare 492, Legendary 399, fallbacks 0 (target 0)
Grave Ash per hour 890.7 · Oath Embers per hour 30.65 · Martyr's Tears per hour 0.65

## Profile `ossuary` · pool `inc3` · anchors on · Descent highest + bag · Vigil modelled · 1000 players × 3 h

| Measure (min of play) | P10 | P50 | P90 | Target (SPEC §1.2 / §4.13) |
|---|---|---|---|---|
| floor | 2.4 | 2.9 | 3.6 | P50 ≤ 5.0 · P90 ≤ 6.5 (dungeon.sim gates it) |
| firstDrop | 0.2 | 0.4 | 0.5 | ≤ 2 (the opening urn) |
| firstUpgrade | 0.2 | 0.4 | 0.5 | ≤ 2 |
| firstRare | 8.9 | 11.7 | 18.7 | — |
| firstInterestingRare | 9.5 | 16.1 | 27.7 | C2: 8.4–11.4 · **17–23** · 24.3–32.9 |
| firstLegendary | 28.8 | 48.1 | 65.5 | C2: 23–31 · **46–62** · 59.5–80.5 |
| laterLegendary | 3.8 | 22.5 | 68.1 | — |
| level10 | 26.7 | 32.4 | 40.5 | — |
| level20 | 90.8 | 109.2 | 135.5 | — |

**Session guarantees (SPEC §1.2)**

| Guarantee | Measured | Target |
|---|---|---|
| 2 min: an item drop and an equipped upgrade within 120 s of play | 100.0 % of players | every run (the urn) |
| 5 min: floors with ≥ 1 elite and ≥ 1 chest | 100.0 % of 52875 floors | 100 % |
| 5 min: floors with a C7 decision candidate (proxy) | 43.2 % (mixed 40.9 % · competing 4.8 %) | ≥ 80 % |
| 15 min (floors 1–2, median 5.7 min): ≥ 2 elites | 100.0 % | always |
| 15 min: the session's own Grave Ash ≥ Enhance +1 (10 Ash) | 100.0 % (both: 100.0 %) | ≥ 90 % [est] |
| 30 min: P(an interesting Rare by 30 min of play) | 94.6 % | ≥ 80 % |

| Source | item rolls / h |
|---|---|
| boss | 24.4 |
| chest | 35.2 |
| elite | 34.6 |
| kill | 40.7 |
| secret | 26.6 |
| urn | 5.7 |
| **all** | **167.2** |

Rarity histogram: common 43.03 % · magic 46.99 % · rare 9.02 % · legendary 0.89 % · mythic 0.07 %
Rare per hour 15.08 · Legendary per hour 1.49 · Legendary-eligible item rolls per hour (Ossuary, area ≥ 4, ≥ 25 min; the pool decides) 144.9
Items above the hero's level at pickup: 8.5 % of all items, 39.7 % of the Rares found in the first 30 min (they cannot be equipped yet, so they are neither upgrades nor interesting; required level = item level − 3, and the highest-Descent policy unlocks a Descent per expedition)
Pity triggers per 10 h: 0.04 (0.3 % of Legendaries; target < 12 %)
Anchors: Rare 154, Legendary 365, fallbacks 0 (target 0)
Grave Ash per hour 911.3 · Oath Embers per hour 31.40 · Martyr's Tears per hour 0.65

## Profile `ossuary` · pool `inc3` · anchors on · Descent parity + bag · Vigil modelled · 1000 players × 3 h

| Measure (min of play) | P10 | P50 | P90 | Target (SPEC §1.2 / §4.13) |
|---|---|---|---|---|
| floor | 2.4 | 2.9 | 3.6 | P50 ≤ 5.0 · P90 ≤ 6.5 (dungeon.sim gates it) |
| firstDrop | 0.2 | 0.4 | 0.5 | ≤ 2 (the opening urn) |
| firstUpgrade | 0.2 | 0.4 | 0.5 | ≤ 2 |
| firstRare | 9.1 | 15.4 | 26.3 | — |
| firstInterestingRare | 9.7 | 23.9 | 31.1 | C2: 8.4–11.4 · **17–23** · 24.3–32.9 |
| firstLegendary | 29.2 | 49.4 | 66.2 | C2: 23–31 · **46–62** · 59.5–80.5 |
| laterLegendary | 3.6 | 23.0 | 69.1 | — |
| level10 | 30.5 | 36.8 | 46.0 | — |
| level20 | 96.5 | 116.5 | 144.3 | — |

**Session guarantees (SPEC §1.2)**

| Guarantee | Measured | Target |
|---|---|---|
| 2 min: an item drop and an equipped upgrade within 120 s of play | 100.0 % of players | every run (the urn) |
| 5 min: floors with ≥ 1 elite and ≥ 1 chest | 100.0 % of 52827 floors | 100 % |
| 5 min: floors with a C7 decision candidate (proxy) | 41.9 % (mixed 39.8 % · competing 3.7 %) | ≥ 80 % |
| 15 min (floors 1–2, median 5.7 min): ≥ 2 elites | 100.0 % | always |
| 15 min: the session's own Grave Ash ≥ Enhance +1 (10 Ash) | 100.0 % (both: 100.0 %) | ≥ 90 % [est] |
| 30 min: P(an interesting Rare by 30 min of play) | 84.2 % | ≥ 80 % |

| Source | item rolls / h |
|---|---|
| boss | 24.4 |
| chest | 35.2 |
| elite | 34.5 |
| kill | 40.6 |
| secret | 26.6 |
| urn | 5.7 |
| **all** | **167.0** |

Rarity histogram: common 43.18 % · magic 47.19 % · rare 8.69 % · legendary 0.88 % · mythic 0.06 %
Rare per hour 14.51 · Legendary per hour 1.46 · Legendary-eligible item rolls per hour (Ossuary, area ≥ 4, ≥ 25 min; the pool decides) 144.5
Items above the hero's level at pickup: 1.7 % of all items, 16.1 % of the Rares found in the first 30 min (they cannot be equipped yet, so they are neither upgrades nor interesting; required level = item level − 3, and the highest-Descent policy unlocks a Descent per expedition)
Pity triggers per 10 h: 0.03 (0.2 % of Legendaries; target < 12 %)
Anchors: Rare 390, Legendary 397, fallbacks 0 (target 0)
Grave Ash per hour 890.7 · Oath Embers per hour 30.65 · Martyr's Tears per hour 0.65

