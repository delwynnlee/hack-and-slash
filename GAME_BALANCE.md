# Hollow Covenant — Game Balance

Source of truth for every gameplay number. Labels on each section:

- **[A] Authoritative.** Restates `docs/M1_COMBAT_SPEC.md` exactly. Implemented as authored in `src/sim/damage.ts`, `stats.ts`, `status.ts`, `combat.ts` and `procs.ts`. Change the spec first, then the code, then this file.
- **[D] Derived.** Arithmetic from [A] numbers. Recompute whenever [A] changes.
- **[H] Hypothesis.** Proposed model for Milestone 2 and later. Every [H] number needs validation by the headless simulation harness (`npm run sim`, tests/balance/, see §10 and TEST_PLAN.md §2.3) before it is called tuned.
- **[S] Simulated.** Measured by the harness (`npm run sim` → docs/SIM_REPORT.md). Rerun after any change to [A] numbers.

Conventions: percentages are fractions in code (0.25 = 25 %). Times are seconds. "u" is a world unit (1 tile, about 1 m).

---

## 1. Stat model [A]

`final = (base + Σflat) × (1 + Σincreased) × Π(1 + more)`

| Family | Stats | `get()` returns |
|---|---|---|
| Scalar | maxLife, lifeRegen, armor, blockReduction, maxPoise, damageTaken, maxResource, resourceRegen, rageOnHit, weaponMin/Max, attackSpeed, castSpeed, critMulti, staggerPower, knockback, moveSpeed, dodgeCharges, dodgeRecharge | full formula |
| Pool (additive) | resFire/Cold/Lightning/Void/Poison, blockChance, critChance, damage, `<type>Damage`, meleeDamage, aoeDamage, dotDamage, damageVsStaggered, areaOfEffect, penPhysical, penElemental, cooldownRecovery, lifeOnHit, lifeOnKill, lifeSteal, potionEffect, treasureFind, resourceGen | base + Σflat + Σincreased. `more` mods are applied separately by the damage pipeline |

**M2 stat ids** (ITEM_DESIGN.md §4.3; appended to `STAT_IDS` in the M2 W0 step, never reordered; consumers in docs/M2_SPEC.md §3.6, from M2 Increment 2):

| Family | Stats |
|---|---|
| Pool (additive) | damageVsElites, bleedChance, burnChance, poisonChance, chillChance, shockChance, statusDuration, xpGain, summonDamage, summonLife, spellDamage, trapDamage, guardPierce, resourceCostReduction, projectileSpeed |
| Scalar | addedFire, addedCold, addedLightning, addedVoid, addedPoison, addedBlood (flat added damage per type), thorns, potionCharges (whole charges), knockbackTaken (a multiplier) |

**Defaults.** attackSpeed 1, castSpeed 1, critChance 0.05, critMulti 1.5, moveSpeed 5, dodgeRecharge 1.6, staggerPower 1, knockback 1, damageTaken 1, knockbackTaken 1 (M2). Everything else is 0.

**Clamps.** These apply to the final value only, so breakdowns can still show uncapped numbers:

| Stat | Clamp |
|---|---|
| attackSpeed, castSpeed | ≥ 0.2 |
| critChance | 0–1 |
| critMulti | ≥ 1 |
| moveSpeed | ≥ 0.5, or 0 if base + flat ≤ 0 |
| resistances | ≥ −1 (damage uses a 0.75 cap) |
| blockChance | 0–0.75 |
| blockReduction | 0–1 |
| damageTaken | ≥ 0.1 |
| dodgeRecharge | ≥ 0.1 |
| life, armour, poise, resource, weapon, charges, staggerPower, knockback | ≥ 0 |
| bleedChance, burnChance, poisonChance, chillChance, shockChance (M2) | 0–1 |
| resourceCostReduction (M2) | 0–0.8 |
| potionCharges (M2) | 0–3, whole charges (floor) |
| knockbackTaken (M2) | ≥ 0 |

## 2. Damage pipeline [A]

Order: i-frames → attacker scaling → crit → guard/block → armour → resistance → taken multipliers → barrier → life → poise → knockback → statuses → fx/events → death.

| Step | Formula / rule |
|---|---|
| I-frames | `world.time < invulnerableUntil` → evaded, nothing applied |
| Attacker scaling (per type) | `amount × (1 + Σ increased pools) × Π(1 + more)`. Pools: `damage` + `<type>Damage` + `meleeDamage` (tag melee) + `aoeDamage` (tag aoe) + `dotDamage` (tag dot) + `damageVsStaggered` (target staggered) + Wrath. Then × status factor (enrage +0.2, weaken −0.2 by default). Skipped when `spec.unscaled` |
| Crit | chance = critChance + spec.critBonus. Multiplier = critMulti. DoTs never crit |
| Frontal guard | Attacker within guard half-angle of defender facing → damage × (1 − reduction). Knight: half-angle 70°, reduction 80 %. Not applied for `ignoreGuard` or DoT. Poise damage is halved when guarded |
| Block roll | Used only if not guarded and not DoT: P = blockChance, damage × (1 − blockReduction) |
| Armour (physical) | reduction = A / (A + 10 × rawPhysicalHit), cap 0.85, minus penPhysical. rawHit is the scaled, post-crit physical amount, so big hits pierce armour. DoT ticks bypass armour |
| Resistance | multiplier = 1 − (min(res, 0.75) − pen), res ≥ −1. penElemental applies to fire, cold and lightning only. Physical and blood have no resistance |
| Taken multipliers | `damageTaken` stat × Vulnerable (+20 %) × Fortify (−20 %) × Shock (+10 %) |
| Rounding | Each type rounded to 0.1. Total ≥ 0. Floating damage numbers show whole numbers (half up; a landed hit below 0.5 shows "1") |
| Barrier | Absorbs before life. Decays 10 %/s |
| Poise | stagger × attacker staggerPower. At 0 → staggered 1.2 s (player 0.6 s), action interrupted unless superArmor. Poise refills when the stagger ends, or after 2.5 s without hits |
| Knockback | impulse / mass. Decays at rate 10/s. Halved if blocked. Ignored by superArmor |
| Death fling | min(14, (3 + 0.5 × knockback) × (1.5 if overkill)) / √max(1, mass). Overkill = overkill ≥ 50 % of max life, which bursts the corpse (`bone`/`blood`). Corpse fades after 6 s |

**M2 pipeline additions** (docs/M2_SPEC.md §3.3, §3.6, §3.8; the lab is unchanged: no lab entity has these stats or
hooks, and `tests/lab-golden.test.ts` proves it):
- **Added damage** per type (`added*`) applies to **attack hits only**: `lerp(v/2, v, t) × skill coefficient`, where t is
  the weapon roll's own fraction (no extra RNG draw). Converted damage scales only as its new type.
- **Conversion** happens after added damage and before the type pools; it keeps the attack / melee / slam tags.
- **damageVsElites** is an attacker pool, applied when the target's `rank` is elite or boss.
- **guardPierce** at the guard step: guard reduction × (1 − guardPierce).
- **Status chances** (bleed, poison, burn …) roll after a landed attack hit, drawing `world.rng` only when the chance
  is > 0. Default magnitudes for Grave Cleave: Bleed 3 s at 20 %/s of the hit, Burn 3 s at 15 %/s, Poison 3 s at
  10 %/s per stack.
- **Thorns** on the defender side: physical, unscaled, `proc` tag, depth 1, only against melee hits that dealt damage.
  The reflection grants no attacker sustain: `lifeOnHit` and `lifeSteal` skip proc hits (procDepth > 0), as on-hit Rage does.
- **knockbackTaken** multiplies the knockback impulse.
- **Hit-hook order** (item powers, Inc 3): outgoing conversion 100 → more 200 → crit 300, before attacker scaling;
  incoming reduce 100 → defer 200, before the guard step; `lethal` runs before lethal damage is applied (survive at 1
  life); `commit` after the events. `previewHitTotal` runs the hooks with `preview = true`: nothing changes and no
  RNG is drawn.

**Statuses [A].**

| Status | Effect | Stacking |
|---|---|---|
| bleed | physical DoT, magnitude = dps per stack | +stack (max 5), refresh, keep max magnitude |
| burn | fire DoT, magnitude = dps | refresh, keep max magnitude |
| poison | poison DoT, dps per stack | +stack (max 10) |
| chill | 30 % slow | refresh |
| slow | slow = magnitude | strongest slow applies, slows capped 90 % |
| stun | no movement or actions, interrupts on apply | refresh |
| shock | +10 % damage taken | refresh |
| vulnerable / fortify | ±20 % damage taken (default) | keep max |
| enrage / weaken | ±20 % damage dealt (default) | keep max |

DoTs tick every **0.5 s**, unscaled, cannot crit, deal no stagger, and credit kills to the applier.

**Procs [A].** Resolution order: participant → depth guard (`procDepth ≥ maxDepth`, default 1, is ignored) → per-step budget of 64 firings → internal cooldown → condition → chance (world.rng). The event bus nesting cap is 8. Every item power in ITEM_DESIGN.md declares its ICD and maxDepth against these rules.

**Feel numbers [A].**

| Item | Value |
|---|---|
| Input buffer | 0.2 s |
| Telegraphs | Required for any enemy attack ≥ 10 damage. Wind-up ≥ 0.45 s; heavy attacks ≥ 0.8 s |
| Attack tokens | Melee ≤ 3, ranged casts ≤ 2 |
| Hit-stop | light 0 ms (crit +25 ms; a Grave Cleave sweep's killing blow 18 ms, at most once per 0.25 s), heavy 45–80 ms, Riposte +30 ms, cap 120 ms |
| Shake | slam 0.35, leap 0.5 |
| Hit flash | 0.08 s |
| Flinch | 0.2 s |

## 3. Revenant and power tiers [A]

**Base (Hollow tier, Lv 1).**

| Stat | Value |
|---|---|
| maxLife | 120 |
| lifeRegen | 1/s |
| armor | 20 |
| maxPoise | 60 |
| Rage max | 100 |
| Weapon | 9–15 (Rusted Greatsword) |
| attackSpeed | 1.0 |
| critChance | 0.05 |
| critMulti | 1.5 |
| moveSpeed | 5.0 |
| dodgeCharges | 2 |
| dodgeRecharge | 1.6 s/charge |
| rageOnHit | 6 |

**Wrath.** Each 10 Rage gives +2 % attack speed and +2 % damage, up to +20 %/+20 %.

**Rage.**
- +6 per hit landed, +2 per extra target, cap +12 per swing.
- +1 per 2 % of max life lost.
- Decays 8/s after 3 s without dealing or taking damage.

| Grave Cleave step | Anim | Dur | Hit at | Shape | Coef | Stagger | Knock |
|---|---|---|---|---|---|---|---|
| Rising Sweep | attack1 | 0.48 s | 0.45 | cone r 2.3, half-angle 75° | ×1.00 | 15 | 3 |
| Return Sweep | attack2 | 0.46 s | 0.42 | cone r 2.3, 75° | ×1.05 | 15 | 3 |
| Sundering Slam | attack3 | 0.72 s | 0.55 | circle r 2.0, centred 1.2 ahead | ×1.80 | 45 | 7, hit-stop 70 ms, shake 0.35 |

**Grave Cleave rules.**
- The combo resets 0.6 s after an attack ends.
- Dodge-cancel is allowed from the hit marker + 0.05.
- The next attack can be buffered from 50 % of the swing.
- moveMult 0.25 while swinging, auto-facing the target.
- Melee magnetism: a target 2.0–3.5 u away is reached by a lunge of up to 1.5 u.

| Ability | Numbers |
|---|---|
| Ruinous Leap | Location aim, range 7, CD 7 s, no cost, +20 Rage on hit. 0.70 s action, arc 1.8, i-frames in flight. Lands at 0.65: circle r 2.6, ×2.2, stagger 60, knock 8 outward, hit-stop 80 ms, shake 0.5. Tap = onto target (stop 0.8 u short) or 5 u forward |
| Reaping Gale | Channel, CD 0.5 s, min 15 Rage. Every 0.25 s ÷ attack speed: circle r 2.4, ×0.55, 35 % Bleed (3 s, 20 % of hit per second). Drains 18 Rage/s, moveMult 0.75, superArmor. Tap: one 0.45 s spin at ×1.2 |
| Earthsplitter | Direction aim, range 8, CD 9 s, 35 Rage. 0.60 s slam. At 0.5 a fissure runs 8 u (half-width 0.9) in 4 segments over 0.3 s: ×2.6, stagger 80, ignoreGuard, side knock 5, hit-stop 60 ms, shake 0.55, Vulnerable (+20 %, 4 s) |
| Grave Step | 0.36 s roll, 4.2 u, i-frames 0–75 %, 2 charges |
| Riposte (perfect dodge) | An enemy hit (melee / projectile / area, not DoT) that would deal ≥ 1 damage negated by Grave Step i-frames — including a strike whose shape holds the roll's start point while the i-frames run — once per dodge: +12 Rage and a 1.2 s window; the next Grave Cleave step that lands is a guaranteed crit with +50 % stagger and +30 ms hit-stop. Leap i-frames never count |
| Ichor Flask | 3 charges. Heals 40 % max life: 50 % instantly, the rest over 1.2 s. 0.35 s drink at moveMult 0.6. Kills refill a charge: husk 0.12, others 0.25, elite 1.0 |

| Tier | Lv | Weapon | Life | Armor | AtkSpd | Crit | CritMulti | Other |
|---|---|---|---|---|---|---|---|---|
| Hollow | 1 | 9–15 | 120 | 20 | +0 % | 5 % | 1.5 | — |
| Risen | 15 | 20–32 | 160 | 30 | +20 % | 12 % | 1.8 | CDR 15 %, area +15 %, rageOnHit 8, lifeOnHit 5 |
| Ascendant | 40 | 80–125 | 1300 | 700 | +55 % | 25 % | 2.4 | CDR 35 %, area +40 %, lifeOnHit 6, move +12 % |

Risen row changed in polish round 2 (was 28–44 / 420 / 220 / +25 % / no lifeOnHit): see §10.

## 4. Enemies, elites, waves [A]

| Enemy | Role | Life | Armor | Speed | Poise | Attacks |
|---|---|---|---|---|---|---|
| Husk | swarmer | 34 | 5 | 2.4 ±15 % | 35 | Claw lunge: wind-up 0.55 s (cone 1.4), 12 dmg, CD 1.6 s. A Grave Cleave sweep (stagger 15) makes it flinch but does not cancel its wind-up; sweep + sweep + slam (75) does |
| Grave Knight | guardian | 120 | 30 | 1.9 | 90 | Guard 70°/−80 %. Turns 2.2 rad/s. Bash: 0.5 s wind-up, 14 dmg + knock. Overhead Cleave: 1.0 s wind-up (heavy), line 3×1.2, **56 dmg**, 0.9 s recovery with guard down. Stagger drops guard 2 s. **Shield riposte:** for 0.8 s after a blow lands on the raised guard, a ready Bash starts at once against an attacker anywhere in the bash cone (50°) — still with its 0.5 s telegraph and a melee token |
| Ash Cultist | caster | 55 | 10, fire res 50 % | 2.8 | 25 | Keeps 6–9 u away, backs off < 4 u. Ember Bolt: 0.7 s cast, 9 u/s, 12 fire, burn 2 s. Ash Ring about every 8 s: r 1.8, 1.2 s (heavy), 18 fire. Last stand: 3.5–5 u, casts only within 5 u, no backing off. Stuck (no line of fire, no cast for 2 s): Ash Ring if ready, else a reachable firing spot (7.5 / 6 / 4.5 / 3.2 u rings) or skirt the obstacle |
| Gorehound | charger | 80 | 20 | 3.6 | 40 | Circles at 5–7 u. Charge: 0.8 s wind-up (heavy), 14 u/s up to 9 u, 18 dmg + knock 9. Wall hit → stunned 1.5 s. Bite 6 |
| Bone Caller | summoner | 70 | 8 | 2.2 | 20 | Every 7 s channels 1.2 s to raise 2 husks (max 6 alive). Stagger cancels the channel. Last stand: no fleeing, walks in to 4.5 u |
| Training Dummy | dummy | ∞ | 0 | 0 | ∞ | 5 s rolling DPS meter |

**Elites** (wave 6+): +150 % life, +60 % damage, +20 % speed, plus one modifier:
- *Ironclad*: +100 % armour and poise.
- *Frenzied*: +35 % attack and move speed.

**Waves:**
1. 3 Husks
2. 6 Husks
3. 4 Husks + Cultist
4. Knight + 3 Husks
5. 2 Gorehounds + 2 Husks
6. Bone Caller + 2 Knights + Cultist
7. 8 Husks + 2 Cultists (elite Husk)
8. 2 Gorehounds + 2 Cultists + elite Knight
9. 2 Bone Callers + 2 Knights + 6 Husks
10. **The Last Watch** (renamed in M2 W0; the M2 boss owns "The Ashen Vigil"): elite Knight captain ("Watch Captain") + 2 Gorehounds + 2 Cultists + Bone Caller + 4 Husks

Intro 3 s, intermission 4 s.

**Last stand:** ≤ 2 enemies left (arrivals still due count), all casters / summoners → no backing off or fleeing (above).

**Tier delivery** (lab presentation; enemy stats never scale):

| Tier | Arrival of a wave | Husk rise | Roster |
|---|---|---|---|
| Hollow | 0.3 s after the banner, then over 2.0 s (last at 2.3 s), rotating gates / rise points | 0.9 s | as listed |
| Risen | 0.3 s, then over 0.9 s (all in ≤ 1.2 s) | 0.9 s | as listed |
| Ascendant | one surge: 0.2 s, then over 0.4 s (≤ 0.6 s) from the 2 arrival points nearest the player (≥ 5 u) | 0.45 s | plain husks × 2 |

## 5. Player damage and time-to-kill [D]

**Model.**
- Grave Cleave held continuously: total coefficient 3.85 per cycle of 1.66 s ÷ AS, so **2.319 × AS coefficient per second**.
- Expected hit E[h] = (1 − c)·f(W·k) + c·f(W·k·m), where f(x) = x·(1 − DR(A, x)) and W = average weapon roll.
- "Cold" = 0 Rage. "Hot" = 100 Rage: Wrath +20 % damage and +20 % AS, assumed to add to the tier's increased attack speed.
- No damage pools exist at the lab tiers.

| Tier | W | Crit factor 1 + c(m − 1) | Raw sustained DPS cold | Raw DPS hot |
|---|---|---|---|---|
| Hollow | 12 | 1.025 | 12 × 2.319 × 1.00 × 1.025 = **28.5** | 12 × 2.319 × 1.20 × 1.025 × 1.2 = **41.1** |
| Risen | 26 | 1.096 | 26 × 2.319 × 1.20 × 1.096 = **79.3** | **111.0** |
| Ascendant | 102.5 | 1.350 | 102.5 × 2.319 × 1.55 × 1.35 = **497.4** | **674.0** |

Worked example, Hollow vs Husk (A = 5):
- Hit 1: 12 → DR 5/(5 + 120) = 4.0 % → 11.5, crit-weighted **11.8**.
- Hit 2: 12.6 → 3.8 % → **12.4**.
- Hit 3: 21.6 → 2.3 % → **21.7**.
- Σ = 45.9 ≥ 34, so it dies on hit 3, at 0.48 + 0.46 + 0.55 × 0.72 = **1.34 s**.

**TTK from first swing, single target** (expected hits / seconds, cold → hot) [D, S].

Balance pass 1 recomputed this table with an explicit model of the roll distributions (tests/balance/model.ts: uniform weapon rolls, Bernoulli crits, armour on the post-crit hit, guard and poise cycling, Vulnerable after Earthsplitter, 0.1 rounding; continuous time). The previous table used the *average* roll only, which is wrong wherever the kill threshold sits inside the roll range — e.g. an Ascendant non-crit (80–125 × 0.97) cannot one-shot a 120-life Knight, so "Knight flanked = 1 hit / 0.14 s" was really 1.7 hits / 0.35 s. **Polish round 2 recomputed the Risen column with the same independent model** for the new Risen row (weapon 20–32, +20 % attack speed); Hollow and Ascendant are unchanged (enemy life / armour / poise did not change). The harness measures the real simulation against this table (docs/SIM_REPORT.md): **54/54 cells within ±10 %**, DPS within +5 %.

| Enemy (life / armour) | Hollow | Risen | Ascendant |
|---|---|---|---|
| Husk (34/5) | 3.0 / 1.33 → 1.06 | 1.9 / 0.52 → 0.36 | 1.0 / 0.14 → 0.12 |
| Ash Cultist (55/10) | 4.4 / 2.07 → 1.38 | 2.6 / 0.87 → 0.51 | 1.0 / 0.14 → 0.12 |
| Bone Caller (70/8) | 5.6 / 2.73 → 1.80 | 2.9 / 1.03 → 0.80 | 1.0 / 0.14 → 0.12 |
| Gorehound (80/20) | 6.3 / 3.15 → 2.28 | 3.0 / 1.10 → 0.88 | 1.0 / 0.15 → 0.12 |
| Grave Knight, flanked (120/30) | 9.7 / 5.01 → 3.47 | 4.3 / 1.66 → 1.17 | 1.7 / 0.35 → 0.22 |
| Grave Knight, frontal (guard cycles) | 21.4 / **11.49** → 7.27 | 10.3 / 4.46 → 3.55 | 4.3 / 1.30 → 0.95 |
| Knight, Earthsplitter opener then frontal | 12.7 / **6.68** → 3.21 | 4.0 / 1.63 → 1.36 | 1.0 / 0.30 → 0.30 |
| Elite Husk (85/5) | 6.1 / 3.07 → 2.24 | 3.0 / 1.11 → 0.88 | 1.1 / 0.17 → 0.12 |
| Elite Ironclad Knight (300/60), flanked | 26.8 / 14.49 → 9.61 | 10.3 / 4.46 → 3.13 | 2.6 / 0.69 → 0.57 |

How the frontal Knight rows work:
- Guarded hits deal 20 % damage and half poise damage. Hollow needs 8 guarded hits (stagger 7.5/7.5/22.5) to break 90 poise.
- The stagger opens a 2 s window of full damage. Poise refills when the 1.2 s stagger ends.
- Earthsplitter ignores the guard and deals 80 stagger, so 2 more guarded hits break the Knight while Vulnerable (+20 %) is active. The Earthsplitter row starts with exactly 35 Rage; Grave Cleave takes over at the slam's cancel point (0.54 s).
- Design intent confirmed: at Hollow, Earthsplitter (6.7 s) or flanking (5.0 s) roughly **halves** the frontal Knight TTK (11.5 s).
- Hot Rage (Wrath +20 %/+20 %) cuts every multi-hit TTK by ~30 %; the frontal Hollow Knight (11.5 → 7.3 s) gains the most, because extra damage also breaks the guard sooner.

**Ability burst** (expected hit, one target):

| Ability | Hollow | Risen | Ascendant |
|---|---|---|---|
| Ruinous Leap (Knight / Husk) | 24.4 / 26.6 | 59.8 / 62.2 | 301.5 / 303.9 |
| Earthsplitter (Knight) | 29.2 | 71.2 | 356.8 |
| Gale tick / tap (Husk) | 6.3 / 14.3 | 15.2 / 33.7 | 75.6 / 165.6 |

**Rotation** (30 s, single target, raw):
- Weaving Leap and Earthsplitter on cooldown adds only **+5 %** DPS at Hollow and Risen (31.7 vs 28.5; Risen pass-1 figure 120.0 vs 114.4, ≈ 83 vs 79.3 scaled to the round-2 Risen row, not re-modelled), and nothing at Ascendant.
- Abilities are justified by AoE, guard-breaking, mobility and i-frames, not single-target DPS. This is intended.
- Cooldowns are assumed to use recovery-rate semantics: effective CD = base / (1 + cooldownRecovery). See watch list #6.

**Multi-target.** Grave Cleave's cone (r 2.3, 150° arc) typically catches 2–3 husks in a ring, so Hollow kills a 3-husk ring in about 1.3–2.7 s. Ascendant one-shots every husk, cultist, caller and gorehound with any step (a minimum roll of 80 beats 80 life / 20 armour); Knights take 1–2 hits (1.7 expected) and elite Knights 2–3. With the Ascendant tier delivery (one 0.6 s surge, twice the husks) that delivers "annihilate whole waves": median engagement 3–5 s in waves 1–7 (§10).

## 6. Damage taken and effective HP [D]

**Physical EHP vs a hit of size H:** `EHP(H) = Life / ((1 − min(0.85, A/(A + 10H))) × takenMult)`. EHP is **hit-size dependent**: armour protects against swarms, not against heavies.

**Elemental EHP:** `EHP = Life / ((1 − (min(res, 0.75) − pen)) × takenMult)`.

**Block-weighted:** multiply the denominator by (1 − blockChance × blockReduction).

**Fight EHP with flasks:** `Life × (1 + 0.4 × charges)` plus refills from kills. That is 2.2 × Life with 3 charges.

| Tier | EHP vs 12 | vs 18 | vs 40 | vs 56 | vs 100 | Fire (0 res) | With 3 flasks |
|---|---|---|---|---|---|---|---|
| Hollow (120 / A 20) | 140 | 133 | 126 | 124 | 122 | 120 | 264 |
| Risen (160 / A 30) | 200 | 187 | 172 | 169 | 165 | 160 | 352 |
| Ascendant (1300 / A 700) | 8667 | 6356 | 3575 | 2925 | 2210 | 1300 | 2860 |

Risen row changed in polish round 2 (was 420 / A 220: EHP 1190 vs 12, 775 vs 26). Risen now also heals 5 life per landed hit (lifeOnHit), which no EHP figure includes.

**Hits to die** (per hit after armour, % of max life · hits to die; polish-round-2 numbers):

| Attack (raw) | Hollow | Risen | Ascendant |
|---|---|---|---|
| Husk claw 12 | 10.3 (8.6 %) · 12 | 9.6 (6.0 %) · 17 | 1.8 (0.1 %, at the cap) · 723 |
| Elite husk claw 19.2 | 17.4 (14.5 %) · 7 | 16.6 (10.4 %) · 10 | 4.1 (0.3 %) · 318 |
| Knight bash 14 | 12.2 (10.2 %) · 10 | 11.5 (7.2 %) · 14 | 2.3 (0.2 %) · 566 |
| Elite knight bash 22.4 | 20.6 (17.2 %) · 6 | 19.8 (12.4 %) · 9 | 5.4 (0.4 %) · 241 |
| Gorehound bite 6 | 4.5 (3.8 %) · 27 | 4.0 (2.5 %) · 40 | 0.9 (0.1 %) · 1445 |
| Gorehound charge 18 (heavy) | 16.2 (13.5 %) · 8 | 15.4 (9.6 %) · 11 | 3.7 (0.3 %) · 354 |
| Knight cleave 56 (heavy) | 54.1 (45.1 %) · 3 | 53.2 (33.2 %) · 4 | 24.9 (1.9 %) · 53 |
| Elite knight cleave 89.6 (heavy) | 87.6 (73.0 %) · 2 | 86.7 (54.2 %) · 2 | 50.3 (3.9 %) · 26 |
| Ember Bolt 12 fire | 12 (10 %) · 10 | 12 (7.5 %) · 14 | 12 (0.9 %) · 109 |
| Ash Ring 18 fire (heavy) | 18 (15 %) · 7 | 18 (11.3 %) · 9 | 18 (1.4 %) · 73 |

Design reading: light attacks (claw, bash, bolt, bite) cost 4–17 % of a Hollow life bar and come often; the knight's heavy Overhead Cleave (1.0 s ground telegraph) costs 45 % — 73 % from the elite Watch Captain. Reading that telegraph is the main skill test; a missed elite cleave is the main way a careful player dies late in the lab (§10).

**Incoming DPS, three husks holding all melee tokens.** Each claw cycles every 2.65 s (0.55 wind-up + 0.2 strike + 0.3 recovery + 1.6 CD), so raw DPS is 3 × 12 / 2.65 = 13.6.

| Tier | Net DPS after armour and 1/s regen | Time to die without dodging or flasks |
|---|---|---|
| Hollow | 10.6 | **11.3 s** (25 s with flasks) |
| Risen | 9.9 | 16 s (36 s with flasks; lifeOnHit adds 5 per landed hit) |
| Ascendant | 1.0 (before lifeOnHit 6) | effectively immune |

**The Ashen Vigil (M2 Increment 3, docs/M2_SPEC.md §6.12) [est].** Base damage at area 1, × the area damage factor
only (no elite multiplier). Share of **on-curve life** (the curve harness's hero at level a + 1 with best-of-12 gear:
Descent I Vigil ≈ Lv 6, life ≈ 210, armour ≈ 95, fire res 10 %; Descent V Vigil ≈ Lv 17, life ≈ 400, armour ≈ 210, fire
res 25 %):

| Attack (base, area 1) | Class | Descent I (area 5) | Descent V (area 16) |
|---|---|---|---|
| Shield Bash 18 physical | light, 0.5 s | 11 % | 13 % |
| Overhead Cleave 72 physical | heavy, 1.0 s | 55 % | 62 % |
| Cleave chain 44 per hit (phase 2) | heavy, 1.0 s then 0.8 s | 32 % per hit (64 % both) | 36 % (72 %) |
| Vigil Sweep 52 physical | heavy, 0.9 s | 39 % | 43 % |
| Ember Brand 32 fire + Burn 3 s at 6/s | heavy, 1.1 s | 24 % + 13 % = 37 % | 22 % + 13 % = 35 % |
| Ember lane 8 fire per second (ground) | hazard, 1.2 s | 6 % per second | 6 % per second |
| Choir husk claw 12 (M1) | light, 0.55 s | 7 % | 8 % |
| (reference: M1 knight cleave 56 at the same area) | heavy | 42 % | 47 % |

`tests/boss-data.test.ts` (Inc 3) asserts every light ≤ 20 %, every heavy 25–75 %, a full Cleave chain ≤ 75 % and ground
damage ≤ 8 % per second, at both Descents.

**Finding.** Ascendant has no fail state against the fixed M1 roster (≤ 4 % of life even from an elite cleave). That is intended for the lab ("annihilate whole waves"); from M2 on, enemies scale with area level (§7) so threat returns. Risen is now a real fight: two elite cleaves kill it.

## 7. Levelling 1–60 [H]

**Area-level scaling (M2+).** Enemies use the M1 stats at area level 1 and scale linearly per area level `a`:

| Stat | Scaling |
|---|---|
| Life | × (1 + 0.15 (a − 1)) |
| Damage | × (1 + 0.18 (a − 1)) |
| Armour | × (1 + 0.10 (a − 1)) |
| Resistances | +1 % per 3 levels, max 25 % |

Check at area 40 against on-curve Ascendant gear:
- Husk: 233 life, so 2 hits.
- Knight cleave: 208 raw → 25 % DR → 156 damage, 12 % of life.
- Elite cleave: 215, 16.6 % of life.

The lab fantasy (packs die in one or two hits) survives, and heavies matter again.

**XP formulas.**
- `xpToNext(L) = round10(50 × T(L) × (1 + 0.12 (L − 1)))`
- `T(L) = 3.9 + 0.044 L + 0.0212 L²` minutes at reference pace.
- Monster XP = `baseXp × (1 + 0.12 (a − 1)) × gap`, with `gap = max(0.25, 1 − 0.08 × max(0, |L − a| − 3))`.
- Base XP weights: husk 3, cultist 6, bone caller 7, gorehound 7, knight 10. Elite × 4, mini-boss 150, boss 400.
  **In code since M2 W0** (`src/content/enemies.ts`, `ELITE_XP_MULT` 4 in `src/sim/enemies/elites.ts`; M1 had 4 / 9 / 12 /
  11 / 14 and × 3 — the lab never reads XP). The Ashen Vigil is the mini-boss (150). Summons, choir adds and the
  training dummy give 0. XP is granted where loot rolls, once per source key per run (docs/M2_SPEC.md §5.2).
- Reference pace = **50 base XP per minute** (about 10 kills/min of mixed packs).
- One passive point per level from Lv 2 (59 total), plus 6 from campaign relic shrines.

| Lv | XP to next | Cumulative XP | Min per level | Cumulative hours | Milestone |
|---|---|---|---|---|---|
| 1 | 200 | 0 | 4.0 | 0.00 | Awakening |
| 5 | 340 | 990 | 4.7 | 0.28 | |
| 10 | 670 | 3,280 | 6.5 | 0.72 | First Legendary window |
| 15 | 1,250 | 7,670 | 9.3 | 1.35 | ≈ Risen tier |
| 20 | 2,170 | 15,610 | 13.3 | 2.25 | Weeping Cathedral |
| 25 | 3,540 | 29,020 | 18.3 | 3.51 | |
| 30 | 5,440 | 50,300 | 24.3 | 5.23 | Drowned Kingdom / Iron Sepulchre |
| 35 | 7,980 | 82,320 | 31.4 | 7.48 | Mythics eligible (area 35) |
| 40 | 11,240 | 128,430 | 39.6 | 10.36 | ≈ Ascendant tier |
| 45 | 15,330 | 192,460 | 48.8 | 13.96 | Campaign complete |
| 50 | 20,330 | 278,710 | 59.1 | 18.37 | |
| 55 | 26,350 | 391,970 | 70.4 | 23.66 | |
| 59 | 31,960 | 505,550 | 80.3 | 28.60 | |
| 60 | — | 537,510 | — | **29.94** | Cap |

**M2 rules (written back from docs/M2_SPEC.md §5).**
- **Level growth** per level above 1 (modifier source `lvl`): +12 maxLife, +2 armour, +1 maxPoise (Lv 20: 348 base
  life). Level-up: full life, banner and sound, no flask refill. Tuned only by `tests/balance/curve.sim.ts`: a Grave
  Knight Overhead Cleave takes 25–45 % of on-curve life at area L − 1, an elite cleave ≤ 75 %.
- **Abilities:** in M2 the hero has Grave Cleave, Ruinous Leap, Reaping Gale and Earthsplitter from Lv 1; the MASTER
  §6.1 unlock levels apply from M3.
- **Fixed Descent areas:** `area(d, f) = 3 (d − 1) + f + 1` (Descent I floors 2 / 3 / 4, Vigil 5 … Descent V 14 / 15 /
  16, Vigil 16). Area scaling runs inside `createEnemy` (life, damage, armour factors above; resistances + ⌊a/3⌋ %,
  max 25 %); the lab never calls it. XP × (1 + 0.12 (a − 1)): area 2 × 1.12, 5 × 1.48, 8 × 1.84, 11 × 2.20, 14 × 2.56, 16 × 2.80.
- **Courtyard Spoils** area = `clamp(heroLevel − 1, 2, 4)`, fixed for the run at its start (Rares from hero Lv 5).

This targets a 14 h campaign to Lv 45 and about 16 h of endgame to Lv 60, around 30 h of meaningful progression. After Lv 60, progression continues only through items, inscriptions and Abyss depth. There is no infinite stat treadmill.

## 8. Loot-rate model [H]

### 8.1 Sources

| Source | Item rolls | Rarity floor | Notes |
|---|---|---|---|
| Normal kill | 8 % chance of 1 | — | Glyph 0.4 %, Grave Ash 25 % |
| Elite / champion | 1.5 avg (1 + 50 % second) | — | Glyph 5 % |
| Chest | 1.5 avg | — | Secret reliquary chest: 3 rolls, floor Rare |
| Boss | 4 | Magic | First kill of each boss: +1 guaranteed Rare-or-better |

**M2 source table** (docs/M2_SPEC.md §4.1; the gates of §8.2 apply to every row; Courtyard Spoils uses the kill, elite,
chest and urn rows at its area and never rolls Legendary or Mythic):

| Source | Item rolls | Floor | Mults Magic / Rare / Legendary / Mythic | ilvl bonus | Grave Ash | Oath Embers | Glyph (Inc 4) |
|---|---|---|---|---|---|---|---|
| Normal kill | 8 % chance of 1 | — | 1 / 1 / 1 / 1 | 0 | 25 %: U{1, 1 + ⌊a/4⌋} | — | 0.4 % |
| Elite | 1 + 50 % second | — | 1.5 / 2.5 / 3 / 3 | +1 | U{3, 6} | 10 %: 1 | 5 % |
| Chest (treasure room, courtyard reliquary) | 1 + 50 % second | — | 1 / 1.5 / 1.5 / 1.5 | +1 | U{4, 8} | — | 3 % |
| Opening urn (first clear of every run) | 1 | Magic for the hero's first 5 runs, then — | chest | +1 | U{2, 4} | — | — |
| Secret reliquary chest | 2 | Magic | chest | +2 | U{8, 14} | 1 | 100 % (1) |
| The Ashen Vigil | 4, + 1 bonus roll on the first kill per Descent (I: Magic-or-better; II–V: Rare-or-better) | Magic | 1 / 2.5 / 8 (Descent I: 3) / 10 | +2 | 20 + 4 (d − 1) | 1 + ⌊d/2⌋ | 25 % (1) |

Item level = `min(19, areaLevel + ilvl bonus)`. Martyr's Tears: 2 on the hero's first Vigil kill only. The Vigil uses
elite-level Rare and mini-boss Legendary / Mythic multipliers (it is a mini-boss killed ≈ 3.9 times an hour of M2 play).
Summons, choir adds and dummies are never sources. The Set check is disabled in M2 (every M2 area < 18).

### 8.2 Rarity roll (cascade)

Each item roll checks rarities in order: Mythic → Legendary → Set → Rare → Magic. The first success wins; if none succeeds, the item is Common (boss items fall to Magic instead). The chance for each check is `base × sourceMult × (1 + TF_eff(rarity))`, capped at 0.5 (Magic 0.7). Because it is a cascade, Treasure Find never dilutes the higher rarities.

| | Magic | Rare | Legendary | Set (area ≥ 18) | Mythic (area ≥ 35) |
|---|---|---|---|---|---|
| Base chance | 0.27 | 0.05 | 0.0032 | 0.0026 | 0.00045 |
| Elite × | 1.5 | 2.5 | 3 | 3 | 3 |
| Chest × | 1 | 1.5 | 1.5 | 1.5 | 1.5 |
| Boss × | 1 | 8 | 16 | 12 | 20 |

**Resulting per-item probabilities**, area 40, TF 0:

| Source | Common | Magic | Rare | Legendary | Set | Mythic |
|---|---|---|---|---|---|---|
| Kill (per dropped item) | 68.9 % | 25.5 % | 4.97 % | 0.32 % | 0.26 % | 0.045 % |
| Elite | 51.1 % | 34.8 % | 12.3 % | 0.96 % | 0.77 % | 0.135 % |
| Chest | 66.9 % | 24.7 % | 7.43 % | 0.48 % | 0.39 % | 0.068 % |
| Boss | — | 54.7 % | 36.4 % | 5.07 % | 2.93 % | 0.90 % |

**M2 gates** (docs/M2_SPEC.md §4.3; every gate reads the AREA level, never item level, so source ilvl bonuses cannot
open a gate early; a check is skipped when its eligible pool is empty):
- **Rare:** `areaLevel ≥ rareMinArea`: in the Ossuary `rareMinArea` = **5** (Descent II floor 1 onward, and Descent I's
  Vigil, area 5); in Courtyard Spoils `rareMinArea` = **4** (from hero Lv 5, its "the ash ripens" area, SPEC §6.11).
- **Legendary (natural):** Ossuary only, `areaLevel ≥ legendaryMinArea` = **4**, `playSec ≥ legendaryMinPlaySec` =
  **25 min**, and at least one named item with `minArea ≤ area` in the active pool.
- **Mythic:** Ossuary only, area ≥ 16.
- Anchors and pity bypass the played-time gate but not the Ossuary rule; the interesting-Rare anchor bypasses the
  Rare area gate (it fires on floor ≥ 2). All three are tuning knobs (§8.7).
- **M2 Inc 3 tuning (harness v2, docs/LOOT_REPORT.md; SPEC §4.13 knob 1, the P10 movers):** the Ossuary's `rareMinArea`
  4 → **5** (the courtyard keeps 4: its area is capped at 4, so a global 5 would end its Rares) and `legendaryMinPlaySec`
  20 → **25 min**. With the r2 values the harness measured the first interesting Rare at P10 / P50 /
  P90 7.3 / 15.7 / 29.7 min (P10 and P50 below their bands: Descent I floor 3 is reached at ≈ min 6 with the measured
  2.9-min floors) and the first Legendary at 24.4 / 45.5 / 65.2 min (P50 below 46); with the two knobs every C2 percentile
  was inside its band on the tuning layouts. Section 8.6 records the rerun on generator version 2.
- Legendary pick weight: 1 × source weight (Vigil: Bastion × 4) × 1.5 if not yet found (the discovery weight, §8.4 #7).

### 8.3 Treasure Find (diminishing returns)

`TF_eff(r) = K_r × (1 − e^(−TF / K_r))`, with K_r = Magic 4.0, Rare 2.5, Legendary/Set 1.5, Mythic 0.75. Asymptotic caps are therefore +400 %, +250 %, +150 % and +75 %.

| Raw TF | Magic | Rare | Legendary/Set | Mythic |
|---|---|---|---|---|
| 25 % | +24 % | +24 % | +23 % | +21 % |
| 50 % | +47 % | +45 % | +43 % | +36 % |
| 100 % | +88 % | +82 % | +73 % | +55 % |
| 200 % | +157 % | +138 % | +110 % | +70 % |
| 300 % | +211 % | +175 % | +130 % | +74 % |

TF never affects item quantity, bad-luck protection counters, set-piece choice, glyph drops or boss first-kill guarantees. TF lives only on affix slots (ITEM_DESIGN.md §4, families 68–69), so every point costs power. That is the intended trade.

### 8.4 Bad-luck protection and anchors

1. **Legendary pity (per character, hidden).**
   - *n* counts item rolls since the last Legendary.
   - From n > 150, the Legendary chance is × (1 + (n − 150)/50).
   - At n ≥ 300, the next roll from an elite, chest or boss is upgraded to Legendary.
   - The counter resets on any Legendary or Mythic.
2. **First Legendary anchor.** The first boss of the first dungeon guarantees a Legendary on first kill if none has dropped yet. It favours the `universal` tag.
3. **First interesting Rare anchor.** The first elite pack on dungeon floor 2 drops a Rare for an equipped slot, with at least 2 affixes useful to the class.
4. **First Set anchor.** The Bellkeeper's first kill drops a Set piece if none has dropped yet.
5. **Set duplicate protection.** Pieces the player is missing weigh ×3 against owned pieces.
6. **Essentials.**
   - Glyphs required by a Verse recorded in the journal weigh ×2.
   - Each class's first 3-socket two-hander drops by area 12 (forced on the first Common two-hander rolled after area 10).
7. **Specific items.** The first copy of a named item is always a drop (discovery). Later copies can be targeted through The Hunt and the Reliquary Echo (MASTER_DESIGN.md §8).
8. **Mythic.** No hard pity, because Mythics are never required. A soft ramp applies after 12 eligible hours without one: chance × (1 + 0.1 per further hour).

**M2 reading of §8.4** (docs/M2_SPEC.md §4.5–4.6; Q2 took its default `'playedTime'` under the owner ruling of
2026-12-01; **the anchors are live from M2 Inc 3**, `ANCHORS_LIVE` true in `content/loot/rules.ts`):
- **Played time:** every anchor, every C2 time and every `HeroDoc.firsts` entry uses `playSec` (unpaused gameplay in
  every mode; menus, inventory, Chapel and pause excluded). At hero creation the anchors are drawn once:
  `rareAnchorAtSec ~ U(22, 32) min`, `legendaryAnchorAtSec ~ U(45, 75) min`.
- **#3 First interesting Rare anchor:** the first elite, chest or secret roll on an Ossuary floor ≥ 2 after the anchor
  time becomes a Rare **built to pass `isInterestingRare`** (≤ 8 attempts; fallback logged). Fires once. Inc 3: its item
  level is capped at hero level + 3 (so the hero can wear it), its bases are those of the chosen slot whose reference Rare
  reaches the +3 % gain, and the 8th attempt builds on the best reference (its base and two useful families): the harness
  measures 0 fallbacks (it measured 14 of 223 before).
- **#2 First Legendary anchor:** the first **Ossuary elite, chest, secret or Vigil roll** after `legendaryAnchorAtSec`
  becomes an anchor-eligible Legendary usable with the current loadout (Coil 0.40, Treads 0.35, Bastion 0.25 with a
  one-hander) — instead of the literal "first boss kill", which would land ≈ 16 min in with 5-minute floors.
  `LEGENDARY_ANCHOR_MODE 'firstKill'` keeps the literal rule as a tested one-line fallback until the owner answers Q2.
- **#1 Pity** counts from the hero's first roll (courtyard included); the n ≥ 300 upgrade **waits for an area-eligible
  roll** (Ossuary, area ≥ 4): a courtyard or area < 4 roll never upgrades.
- **Per-Descent first kill:** each Descent's first Vigil kill gives + 1 bonus roll (Descent I Magic-or-better, II–V
  Rare-or-better).
- **#6 Essentials:** 2-socket iron two-hander rule (ITEM_DESIGN.md §10.4) instead of the 3-socket one.
- **#7** is implemented as a × 1.5 pick weight for a named item not yet found.

### 8.5 Activity profiles (assumptions to validate)

| Phase | Area | Kills/min | Elites/h | Chests/h | Bosses/h | TF | Item rolls/h |
|---|---|---|---|---|---|---|---|
| Early campaign | 1–16 | 9 | 12 | 15 | 0.6 | 0 | 86 |
| Late campaign | 16–45 | 11 | 15 | 12 | 0.8 | 30 % | 97 |
| Endgame | 45–60 | 16 | 25 | 10 | 1.5 | 50 % | 135 |
| **Ossuary (M2, r2)** [est] | 2–16 | ≈ 6 | ≈ 15 | ≈ 20 (incl. urns) + ≈ 8.6 secret | ≈ 3.9 (Vigil) | 0 | ≈ 114 (kill 28 · elite 23 · chest/urn 28 · secret 17 · Vigil 17) |

The M2 row is per hour of **played time** (full clear, highest unlocked Descent): an expedition ≈ 3 floors × 4.9 min
+ Vigil ≈ 1.6 min ≈ 15.5 min of play, ≈ 3.9 expeditions per hour; ≈ 29–32 kills per floor (docs/M2_SPEC.md §4.12).

| Rate (per hour) | Early | Late | Endgame |
|---|---|---|---|
| Magic | 24.3 | 33.7 | 53.7 |
| Rare | 7.0 | 10.0 | 16.4 |
| Legendary | 0.54 | 0.81 | 1.40 |
| Set | — | 0.60 | 1.02 |
| Mythic | — | 0.12 | 0.20 |

### 8.6 Expected-time percentiles

Exponential arrivals give P_q = −ln(1 − q)/λ, so P10 = 0.105/λ, P50 = 0.693/λ and P90 = 2.303/λ. Anchors, pity and eligibility gates were simulated by seeded Monte Carlo (20 000 runs).

| Target (directive) | Model | P10 | P50 | P90 |
|---|---|---|---|---|
| First interesting Rare (15–30 min) | Rares from min 8. λ_R × 0.5 "interesting" = 0.058/min. Anchor U(22, 32) min | 9.9 min | **20 min** | **28.6 min** |
| First Legendary (45–90 min) | Eligible from min 15, λ 0.54/h. Anchor U(45, 75) min | 27 min | **54 min** | **70 min** |
| Later Legendaries, campaign (1–3 h) | Late λ 0.81/h with pity | 0.13 h | **0.86 h** | **2.3 h** |
| Later Legendaries, early (same) | λ 0.54/h with pity | 0.20 h | 1.30 h | 2.96 h |
| First Set piece (2–5 h) | Eligible at 1.85 h (area 18), λ 0.60/h. Bellkeeper anchor U(3.4, 4.6) h | 2.0 h | **3.0 h** | **4.1 h** |
| First Mythic (8–20 h+) | Eligible at 7.5 h, λ 0.12/h then 0.20/h after 14 h, soft ramp | 8.4 h | **13.3 h** | **21 h** |
| Specific Legendary, pool 14 (M2) | λ_L / 14 in endgame | 1.1 h | 6.9 h | 23 h |
| Specific Legendary, pool 120 | λ_L / 120 | 9 h | 60 h | 198 h |
| Complete a 4-piece Set (endgame) | With / without duplicate protection | 4.5 / 6.5 h | **9.7** / 14.6 h | **18** / 28.8 h |

**M2 estimates** (docs/M2_SPEC.md §4.12, [est]: an editor Monte Carlo of the Ossuary profile, 20 000 players × 3 h,
interesting share 0.5; **`tests/balance/loot.sim.ts` replaces every number**): first interesting Rare P10 / P50 / P90 ≈
11.5 / **19.0** / 29.9 min (band 8.4–11.4 · 17–23 · 24.3–32.9); first Legendary ≈ 28.7 / **51.9** / 69.7 min (band
23–31 · 46–62 · 59.5–80.5); P(an interesting Rare by 30 min) ≈ 0.90. The P10s sit at the upper band edge because Rares
start on Descent I floor 3 (≈ min 10).

**M2 measured on generator version 2.** On 2026-12-02 the loot harness simulated 1,000 players for three hours of play per profile, using the Increment 3 loot pool and played-time guarantees. The Ossuary-only profile passed C2. Its first interesting Rare arrived at 11.3 / **20.1** / 30.0 minutes (P10 / P50 / P90), and its first Legendary at 29.2 / **48.0** / 66.1 minutes. By 30 minutes, 89.8% of players had found an interesting Rare. Pity supplied 0.4% of Legendaries, and the Rare guarantee used zero fallbacks.

The same profile averaged 166.4 item rolls per hour, including 14.86 Rares and 1.47 Legendaries. Players earned 913.3 Grave Ash, 30.83 Oath Embers and 0.65 Martyr's Tears per hour. The C7 item-decision proxy identified a choice on 41.6% of floors against its 80% target. In the courtyard-first profile, the first interesting Rare arrived at 21.8 / 26.7 / 31.7 minutes, with 79.0% of players finding one within 30 minutes.

The harness counts the floor-3 arena once, models the boss fight duration and budgets 11 seconds for a discovered secret detour, including its keeper fight. The generated report records all six activity profiles and the clock assumptions. [Loot harness report](docs/LOOT_REPORT.md)

**Reading.** Category targets ("a Legendary", "a Set piece", "a Mythic") are met by random drops plus anchors. Specific-item targets are not reachable by drops alone at 120 items (P50 60 h). The Hunt and the Reliquary Echo are therefore **required systems**, not optional ones. Without pity, the campaign Legendary P90 would be 2.9 h; pity cuts it to 2.3 h without moving the median.

### 8.7 Harness validation (exit criteria for [H] → tuned)

- Run 1 000 seeded simulated "players" through scripted activity profiles.
- Each percentile must land within ±15 % of the table above, or the table is updated with the reasons.
- Report rolls/h, the per-rarity histogram and pity triggers per 10 h. Pity should trigger on fewer than 12 % of Legendaries; if it triggers more often, base rates are too low.

## 9. Balance watch list

| # | Risk | Status / proposal |
|---|---|---|
| 1 | Reaping Gale: if every tick (4/s) grants +6 Rage, it gains 24 Rage/s against one target vs an 18/s drain, so it is self-sustaining | Spec is silent. Recommend that Gale ticks grant Rage only through the per-swing cap of +12 per full rotation (1 s). The abilities workstream should confirm |
| 2 | Wrath attack speed stacking | Assumed additive with the tier's increased AS (§5). If it is multiplicative, hot DPS at Ascendant is +4 % |
| 3 | `areaOfEffect` semantics | Proposal: radius × √(1 + areaOfEffect) (area semantics). Risen +15 % → r × 1.072 |
| 4 | Ascendant lab invulnerability | Intended for the lab ("annihilate whole waves"). M2 area scaling restores threat (§6 finding) |
| 5 | Knight frontal TTK at Hollow (11.5 s) | Teaches flanking and Earthsplitter; the shield riposte (§4) also punishes hitting the shield. Keep; watch playtest frustration notes |
| 6 | `cooldownRecovery` semantics | Assumed to be a rate (CD / (1 + r)), as the stat id implies. If it is implemented as a reduction (CD × (1 − r)), Ascendant cooldowns are 0.65 × base instead of 0.74 × base. The abilities workstream should confirm |
| 7 | Husk claw wind-up | **Resolved in polish round 2:** back to 0.55 s (D3) with an on-body pre-tell. Reverting to 0.45 s makes the reactive bot (0.25 s latency) die more often at Hollow (§10 ablation), i.e. 0.55 s is what makes claws reactable |
| 8 | **Elite Overhead Cleave = 73 % of a Hollow life bar** (56 × 1.6 = 89.6 raw) | The Watch Captain's cleave is the late-lab skill check (1.0 s heavy telegraph; the skilled bot never takes it, the reactive bot sometimes does). If playtests call it unfair, lower `elite.damageMore` first, not the normal knight's cleave: at +45 % the reactive bot wins 44/64 (in band) but the skilled bot drops to 57/64 (89 %, just under its floor); at +30 % the reactive bot wins 55/64 (86 %, above the band) |
| 9 | Hollow skilled sits at its 90 % floor (29/32 on the report's seeds 1–32, 60/64 over 64 seeds); reactive is mid-band (15/32, 36/64) | The reactive bot's handicaps (latency, 15 % missed reactions, 11 u sight) matter mostly on heavies, so reactive and skilled move together: anything that makes the late waves harder for one costs the other too. Re-check both after any Hollow change |
| 10 | Risen life 160 relies on lifeOnHit 5 | A Risen player who stops attacking loses the sustain (time to die vs 3 husks without flasks 16 s, §6). Naive bots survive because holding attack heals. Watch playtests for "Risen feels squishy"; the next lever is Risen armour (30 → 60 shifts the reactive bot's mean damage 12 % → ~10 %) |
| 11 | Riposte "ghost" rule generosity | A strike counts as dodged by the i-frames when its shape holds the roll's start point while the 0.27 s of i-frames run. The `duelist` probe (skilled + roll through every light attack) takes ~2 % of its life in Hollow wave 4 vs 20 % for skilled: a very high skill ceiling. If it trivialises Hollow for experts, shorten the ghost window (e.g. only the first 0.15 s of the roll) before touching Riposte's payoff |
| 12 | Hollow naive bot "wall" moved from wave 8 to wave 6 (2 Knights + caller + cultist) | Two knights with 56-damage cleaves end most button-mashing runs at wave 6; waves 1–3 are unchanged for it. Watch first-session frustration in playtests |

## 10. Simulation harness, balance pass 1 and polish round 2 [S]

**Harness.** `npm run sim` (vitest config `vitest.sim.config.ts`, code in `tests/balance/`, kept out of `npm test`). It runs the real `startLab` + `stepWorld` at 60 Hz with scripted bots driving `InputIntent`, plus controlled TTK and DPS scenarios, and writes `docs/SIM_REPORT.md` (generated; seeds and date in its header). Defaults: 3 tiers × 3 bots × 64 seeds (576 full 10-wave labs; 32 until the fix round, where one seed moved a win rate by 3 pp) and 160 trials per TTK cell, ~60 s wall time. Environment: `SIM_SEEDS`, `SIM_TIERS`, `SIM_BOTS` (add `duelist` for the skill-ceiling probe), `SIM_TTK_TRIALS`, `SIM_OUT` (`-` = no file), `SIM_PATCH` (try numbers without editing code; patched runs are labelled in the report): enemy definitions (`{"husk.tuning.clawWindup":0.45}`), tier stat rows as final values (`{"tier.risen.maxLife":420}`), tier delivery (`{"delivery.ascendant.nearest":0}`) and the elite package (`{"elite.damageMore":0.3}`).

- **naive bot:** walks to the nearest enemy, holds attack, never dodges or uses abilities, drinks below 35 % life.
- **skilled bot:** dodges (or walks) out of heavy telegraphs and charge lanes, rolls out of stacked light attacks when hurt, side-steps bolts out of melee, prioritises callers and cultists, flanks guarded knights, Earthsplitter on frontal guards or lines of ≥ 3, Leap onto casters / clusters, Reaping Gale into ≥ 3 enemies (keeping 35 Rage for Earthsplitter while a knight lives), drinks below 45 %, and swings at a foe in reach while a Riposte is armed. It has perfect information and no reaction time: an upper bound on a human.
- **reactive bot (polish round 2):** the skilled policies seen through a human-like filter (`tests/balance/view.ts`): everything it perceives — enemy positions, bolts, decals and how full they are — is 0.25 s old; it misses 15 % of its reactions to threats (seeded per telegraph / bolt); it knows nothing about foes more than 11 u away (it walks the arena, or follows the HUD's edge arrows when ≤ 3 foes remain). It uses Riposte opportunistically (swings at a foe in reach while one is armed).
- **duelist probe** (not in the default matrix): the skilled bot plus a perfect-dodge policy — it rolls *through* every light attack as its decal fills when a charge is spare.
- **Wave engagement time** (new metric): from the first enemy of the wave becoming active (spawn grace / rise over) to the last kill.

**Feel targets, polish round 2** (creative-director brief; docs/SIM_REPORT.md, seeds 1–32; the 64-seed column is seeds 1–64, used for the ablation below):

| Target | Seeds 1–32 (report) | Seeds 1–64 |
|---|---|---|
| Hollow: naive defeated in waves 4–8 in ≥ 75 % and always clears waves 1–2 | 32/32 (W4 7, W6 16, W7 2, W8 7); W1–2 32/32 ✓ | 64/64 ✓ |
| Hollow: reactive clears wave 10 in 25–75 % | 15/32 = 47 % ✓ | 36/64 = 56 % ✓ |
| Hollow: reactive's mean damage in waves 1–4 ≤ 75 % of naive's | 21 % vs 42 % = 49 % ✓ | 52 % ✓ |
| Hollow: skilled clears wave 10 in ≥ 90 %, wave-4 damage 15–40 % | 29/32 = 91 %, 23 % ✓ (at the floor, watch list #9) | 60/64 = 94 %, 22 % ✓ |
| Risen: reactive loses 10–25 % life per wave (mean) in waves 4–8 | 12 % (W4–W8: 4 / 3 / 7 / 13 / 31 %) ✓ | 11 % ✓ |
| Risen: naive defeated in ≤ 25 % of seeds | 0/32 ✓ | 0/64 ✓ |
| Risen: skilled 32/32 | 32/32 ✓ | 64/64 ✓ |
| Ascendant: 0 deaths, all bots | 0/96 ✓ | — |
| Ascendant: engagement median ≤ 6 s in waves 1–7, ≤ 12 s in wave 10 (worst bot) | 4.4 s / 6.9 s ✓ | — |
| Ascendant: ≤ 5 % damage per wave | worst wave mean 1 % ✓ | — |
| TTK within ±10 % of §5 (criterion 7) | 54/54 ✓; DPS +0…+5 % ✓ | — |
| Survival: Hollow, 3 husks, no dodges or flasks, vs §6 (±20 %) | median 10.6 s vs 11.3 s (−6 %) ✓ | — |
| Ascendant wave 7 from the banner (ROADMAP criterion 8, < 20 s) | worst 8.2 s ✓ | — |
| Sim cost: 60 enemies, 10 000 steps (≤ 1.0 ms/step) | 0.44 ms/step on the dev container — not an iPhone figure | — |

Per-wave damage (mean % of life) and median engagement times for every tier × bot are in docs/SIM_REPORT.md ("Tier × bot overview"). Before this round (same harness, round-1 numbers): Hollow reactive cleared wave 10 in 32/32; Risen reactive lost 0–4 % per wave in waves 4–8; Ascendant reactive's wave-7 engagement median was 6.4 s.

**Polish round 2 — changes (before → after) and evidence.** Levers allowed by the brief: enemy numbers, tier-delivery numbers and the Risen / Ascendant tier rows (never Hollow Revenant numbers, fairness floors, token limits or Hollow waves). Ablation: each row reverts ONE change from the final set, 64 seeds (reproduce with e.g. `SIM_PATCH='{"elite.damageMore":0.3}' SIM_SEEDS=64 SIM_TIERS=hollow SIM_OUT=- npm run sim`). Final set, 64 seeds: Hollow reactive 36/64, skilled 60/64, skilled W4 22 %; Risen reactive 11 %, naive 0/64.

| Change | Before → after | Without this change (64 seeds) | Notes |
|---|---|---|---|
| Husk claw wind-up | 0.45 → 0.55 s | Hollow skilled W4 27 % (final 22 %); reactive W1–4 56 % of naive (final 52 %); wins unchanged (reactive 35/64, skilled 60/64) | D3 (readability), not a tuning lever. With the on-body pre-tell and a decal that reads from its first frame |
| Knight Overhead Cleave damage | 26 → 56 | Hollow reactive 62/64 (97 %, above the band); Risen reactive 10 % (9.6, just below) | The heavy, 1.0 s ground-telegraphed attack is where latency and missed reactions cost the reactive bot; the skilled bot never takes it. 54 damage after Hollow armour (45 % of life) |
| Elite damage | +30 % → +60 % | Hollow reactive 55/64 (86 %); +45 %: reactive 44/64 but skilled 57/64 (89 %) | Mostly the Watch Captain (wave 10) and the elite knight (wave 8): elite cleave 87.6 after armour = 73 % of Hollow life (watch list #8) |
| Risen life | 420 → 160 | Risen reactive 4 % | Risen was nearly immune (≤ 4 % per wave in round 1) |
| Risen armour | 220 → 30 | Risen reactive 8 % | 12-damage claws: 9.6 instead of 4.2 |
| Risen weapon / attack speed | 28–44 / +25 % → 20–32 / +20 % | Risen reactive 8 % | Fights last long enough to be dangerous; §5 Risen column recomputed with the independent model (husk 0.30 → 0.52 s cold, knight flanked 1.12 → 1.66 s, DPS 114.4 → 79.3) |
| Risen lifeOnHit | 0 → 5 | Risen naive defeated 42/64 (66 %, target ≤ 25 %) | Lets aggression sustain a squishier Risen (holding attack heals); decouples "damage taken" from "deaths" |
| Risen delivery | ~2.3 s → ≤ 1.2 s | reactive 12 % (no measurable effect) | D4 presentation requirement, not a tuning lever |
| Ascendant delivery | 2.3 s trickle, 0.9 s rise, authored husks, all points → 0.6 s surge, 0.45 s rise, husks × 2, the 2 nearest points | All four reverted: engagement median worst of waves 1–7 skilled 6.9 s, reactive 7.4 s (target ≤ 6) | Alone: rotating through all points 6.4 s (reactive); 2.0 s spread 6.3 s; husks × 1 4.9 s; 0.9 s rise 4.8 s (the rise only moves the "active" start) |

Behaviour changes in the same round (not reverted in the ablation; all unit-tested): Riposte (perfect dodge, D2), caster / summoner last stand and the caster's stuck fallback (D5), the 18 ms sweep kill hit-stop (D7), the player sliding around round props.

**Skill ceiling (duelist probe, Hollow, 32 seeds):** 32/32 wins, 0–2 % of life lost in waves 1–4 (W4 2 %) vs 23 % for skilled and 65 % for naive — rolling through light attacks for Ripostes is a large skill reward (watch list #11).

**Tried and rejected (polish round 2):**
- Gorehound charge 18 → 24 / 30 / 34 / 40 and Ash Ring 18 → 24 / 28 / 30 / 34 (with the cleave change): no measurable effect on the reactive band (with bash 12 at the time: Hollow reactive 42/64 with charge 40 + ring 34 vs 45/64 with both at 18; Risen unchanged). Not shipped.
- Knight Shield Bash 14 → 12 (to protect the skilled bot): with the final set, bash 14 gives skilled 60/64 and centres reactive at 36/64 (bash 12: 45/64). Not shipped.
- Ember Bolt speed 9 → 13 / 14 / 16: no separation between reactive and skilled (reactive 26–29/32).
- Knight cleave wind-up 1.0 → 0.85–0.9 s and Ash Ring delay 1.2 → 1.0 s: no better than damage alone; not needed.
- Risen defensive-only changes (life 160–260, armour 25–60, offence unchanged): reactive ≤ 9 % per wave (Risen kills too fast for enemies to act). Risen life / armour cuts with lower offence but no lifeOnHit: reactive 10–12 % only with naive deaths 11–24/32.
- A perfect-dodge policy for the skilled and reactive bots: both near-invulnerable (skilled W4 2 %), which changes what "skilled" meant when the targets were set; kept as the separate `duelist` probe.

**Not changed:** every Hollow Revenant number, fairness floors, token limits, Hollow waves (rosters and Hollow delivery), the Ascendant tier row, every other enemy number (life, armour, speed, poise, cooldowns, bash, charge, ring, bolt, bite).

**Fix round (after QA and the critic's second playtest) — evidence, 64 seeds (now the harness default).**
- *Heavy lane* (at most one heavy attack against the player at a time; tokens.ts): Hollow reactive 42/64 with it vs 33/64 without (same code otherwise), skilled 59/64 vs 58/64, naive wave-6 deaths 26 vs 32; Risen reactive W4–W8 3 / 4 / 7 / 11 / 27 % (mean 10 %). Reproduce "without" by setting `HEAVY_LIMIT` to 99 in src/sim/enemies/tokens.ts.
- *Routing* around long walls (enemies/route.ts) and the Riposte ghost fix: no measurable change to Hollow waves 1–5; removed the only sim timeout (a husk stuck behind the SE inner wall, Ascendant reactive seed 20 at 32 seeds).
- *Tried and not shipped:* a Gorehound last stand (≤ 2 kiters left → hounds close in to bite instead of circling): Ascendant engagement unchanged (W5 3.6 → 3.8 s skilled), Hollow wave 8 harder (skilled damage 71 → 80 %, wins 59 → 57/64).
- Final (docs/SIM_REPORT.md): Hollow naive defeated in waves 4–8 64/64, reactive 42/64 (66 %), skilled 59/64 (92 %), skilled W4 22 %; Risen reactive 10 %, naive 0/64 defeated; Ascendant 0 deaths, wave 7 ≤ 8.7 s; TTK 54/54.

**Balance pass 1 (history).** Targets then: Hollow naive defeated in most seeds in waves 4–8 (28/32), waves 1–2 winnable (32/32), skilled clears wave 10 (32/32) with ≥ 25 % life lost in wave 4 (26 %); Risen comfortable for both bots; Ascendant never dies, wave 7 < 20 s (9.4 s); TTK 54/54.

**Balance pass 1 — changes (before → after) and evidence.** Baseline (pre-pass numbers): Hollow skilled took 7 % of its life in wave 4 and **0 %** in waves 1–2 (every Grave Cleave sweep, stagger 15, broke a husk's 15 poise and cancelled its wind-up, so a husk under attack never struck back); the naive bot also took 0 % in waves 1–2. Levers were tried in the brief's order (poise/stagger → enemy damage → cadence → tokens → elites). Ablation, Hollow, 24 seeds, each row reverting ONE change from the final set (reproduce with e.g. `SIM_PATCH='{"husk.maxPoise":15}' SIM_SEEDS=24 SIM_TIERS=hollow SIM_OUT=- npm run sim`):

| Change | Before → after | Skilled wave-4 damage without this change (final 27 %) | Notes |
|---|---|---|---|
| Husk maxPoise | 15 → 35 | **8 %** | The spec intent ("light enemies flinch but only lose their wind-up when poise breaks"). Two sweeps (30) no longer cancel a husk; sweep + sweep + slam (75) still does, Leap (60) and Earthsplitter (80) always do, Reaping Gale needs its tap plus two ticks (20 + 8 + 8) |
| Husk claw damage | 7 → 12 | 17 % | Every husk is a duel: 10.3 after Hollow armour (8.6 % of life), 12 claws to kill an un-flasked Revenant (was 23) |
| Husk claw wind-up | 0.55 → 0.45 s | 20 % | At the 0.45 s fairness floor (unchanged); Frenzied elites clamp to it as before |
| Knight Shield Bash damage | 10 → 14 | 23 % | Still a "normal" telegraph (≥ 10 → telegraphed, ≥ 0.45 s) |
| Knight shield riposte | none → 0.8 s window | 25 % | New behaviour (GuardianTuning.riposteWindow): a blow on the raised shield is answered by a ready Bash if the attacker is inside its 50° cone. Small harness effect; kept because it makes "flank him, or break it" (the wave-4 brief) a real choice |

Tried and rejected (no measurable effect or wrong direction, so not shipped): husk claw cooldown 1.6 → 1.4 / 1.2 / 0.3 (husks die before the cooldown matters), knight bash cooldown 2.8 → 2.2, knight poise 90 → 120 / 150 (fewer staggers made the skilled bot flank more and take *less* damage), knight attack arc 20° → 30°, knight cleave cooldown 5.5 → 4.5, husk poise 50 (no better than 35). Attack-token timing and elite numbers were not needed.

Not changed: every Revenant number (hit-stop, combo timings, coefficients, stagger), fairness floors, token limits, spawn timing, wave composition.
