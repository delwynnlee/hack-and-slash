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

**Defaults.** attackSpeed 1, castSpeed 1, critChance 0.05, critMulti 1.5, moveSpeed 5, dodgeRecharge 1.6, staggerPower 1, knockback 1, damageTaken 1. Everything else is 0.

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
| Hit-stop | light 0 ms (crit +25 ms), heavy 45–80 ms, cap 120 ms |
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
| Ichor Flask | 3 charges. Heals 40 % max life: 50 % instantly, the rest over 1.2 s. 0.35 s drink at moveMult 0.6. Kills refill a charge: husk 0.12, others 0.25, elite 1.0 |

| Tier | Lv | Weapon | Life | Armor | AtkSpd | Crit | CritMulti | Other |
|---|---|---|---|---|---|---|---|---|
| Hollow | 1 | 9–15 | 120 | 20 | +0 % | 5 % | 1.5 | — |
| Risen | 15 | 28–44 | 420 | 220 | +25 % | 12 % | 1.8 | CDR 15 %, area +15 %, rageOnHit 8 |
| Ascendant | 40 | 80–125 | 1300 | 700 | +55 % | 25 % | 2.4 | CDR 35 %, area +40 %, lifeOnHit 6, move +12 % |

## 4. Enemies, elites, waves [A]

| Enemy | Role | Life | Armor | Speed | Poise | Attacks |
|---|---|---|---|---|---|---|
| Husk | swarmer | 34 | 5 | 2.4 ±15 % | 35 | Claw lunge: wind-up 0.45 s (cone 1.4), 12 dmg, CD 1.6 s. A Grave Cleave sweep (stagger 15) makes it flinch but does not cancel its wind-up; sweep + sweep + slam (75) does |
| Grave Knight | guardian | 120 | 30 | 1.9 | 90 | Guard 70°/−80 %. Turns 2.2 rad/s. Bash: 0.5 s wind-up, 14 dmg + knock. Overhead Cleave: 1.0 s wind-up, line 3×1.2, 26 dmg, 0.9 s recovery with guard down. Stagger drops guard 2 s. **Shield riposte:** for 0.8 s after a blow lands on the raised guard, a ready Bash starts at once against an attacker anywhere in the bash cone (50°) — still with its 0.5 s telegraph and a melee token |
| Ash Cultist | caster | 55 | 10, fire res 50 % | 2.8 | 25 | Keeps 6–9 u away, backs off < 4 u. Ember Bolt: 0.7 s cast, 9 u/s, 12 fire, burn 2 s. Ash Ring about every 8 s: r 1.8, 1.2 s, 18 fire |
| Gorehound | charger | 80 | 20 | 3.6 | 40 | Circles at 5–7 u. Charge: 0.8 s wind-up, 14 u/s up to 9 u, 18 dmg + knock 9. Wall hit → stunned 1.5 s. Bite 6 |
| Bone Caller | summoner | 70 | 8 | 2.2 | 20 | Every 7 s channels 1.2 s to raise 2 husks (max 6 alive). Stagger cancels the channel |
| Training Dummy | dummy | ∞ | 0 | 0 | ∞ | 5 s rolling DPS meter |

**Elites** (wave 6+): +150 % life, +30 % damage, +20 % speed, plus one modifier:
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
10. **The Ashen Vigil**: elite Knight captain + 2 Gorehounds + 2 Cultists + Bone Caller + 4 Husks

Intro 3 s, intermission 4 s.

## 5. Player damage and time-to-kill [D]

**Model.**
- Grave Cleave held continuously: total coefficient 3.85 per cycle of 1.66 s ÷ AS, so **2.319 × AS coefficient per second**.
- Expected hit E[h] = (1 − c)·f(W·k) + c·f(W·k·m), where f(x) = x·(1 − DR(A, x)) and W = average weapon roll.
- "Cold" = 0 Rage. "Hot" = 100 Rage: Wrath +20 % damage and +20 % AS, assumed to add to the tier's increased attack speed.
- No damage pools exist at the lab tiers.

| Tier | W | Crit factor 1 + c(m − 1) | Raw sustained DPS cold | Raw DPS hot |
|---|---|---|---|---|
| Hollow | 12 | 1.025 | 12 × 2.319 × 1.00 × 1.025 = **28.5** | 12 × 2.319 × 1.20 × 1.025 × 1.2 = **41.1** |
| Risen | 36 | 1.096 | 36 × 2.319 × 1.25 × 1.096 = **114.4** | **159.2** |
| Ascendant | 102.5 | 1.350 | 102.5 × 2.319 × 1.55 × 1.35 = **497.4** | **674.0** |

Worked example, Hollow vs Husk (A = 5):
- Hit 1: 12 → DR 5/(5 + 120) = 4.0 % → 11.5, crit-weighted **11.8**.
- Hit 2: 12.6 → 3.8 % → **12.4**.
- Hit 3: 21.6 → 2.3 % → **21.7**.
- Σ = 45.9 ≥ 34, so it dies on hit 3, at 0.48 + 0.46 + 0.55 × 0.72 = **1.34 s**.

**TTK from first swing, single target** (expected hits / seconds, cold → hot) [D, S].

Balance pass 1 recomputed this table with an explicit model of the roll distributions (tests/balance/model.ts: uniform weapon rolls, Bernoulli crits, armour on the post-crit hit, guard and poise cycling, Vulnerable after Earthsplitter, 0.1 rounding; continuous time). The previous table used the *average* roll only, which is wrong wherever the kill threshold sits inside the roll range — e.g. an Ascendant non-crit (80–125 × 0.97) cannot one-shot a 120-life Knight, so "Knight flanked = 1 hit / 0.14 s" was really 1.7 hits / 0.35 s. The harness measures the real simulation against this table (docs/SIM_REPORT.md): **54/54 cells within ±10 %** (worst −9 %, Risen husk hot), DPS within +4 %.

| Enemy (life / armour) | Hollow | Risen | Ascendant |
|---|---|---|---|
| Husk (34/5) | 3.0 / 1.33 → 1.06 | 1.4 / 0.30 → 0.16 | 1.0 / 0.14 → 0.12 |
| Ash Cultist (55/10) | 4.4 / 2.07 → 1.38 | 1.9 / 0.50 → 0.43 | 1.0 / 0.14 → 0.12 |
| Bone Caller (70/8) | 5.6 / 2.73 → 1.80 | 2.2 / 0.68 → 0.44 | 1.0 / 0.14 → 0.12 |
| Gorehound (80/20) | 6.3 / 3.15 → 2.28 | 2.7 / 0.92 → 0.55 | 1.0 / 0.15 → 0.12 |
| Grave Knight, flanked (120/30) | 9.7 / 5.01 → 3.47 | 3.1 / 1.12 → 0.87 | 1.7 / 0.35 → 0.22 |
| Grave Knight, frontal (guard cycles) | 21.4 / **11.49** → 7.27 | 9.1 / 3.76 → 3.21 | 4.3 / 1.30 → 0.95 |
| Knight, Earthsplitter opener then frontal | 12.7 / **6.68** → 3.21 | 3.4 / 1.33 → 0.79 | 1.0 / 0.30 → 0.30 |
| Elite Husk (85/5) | 6.1 / 3.07 → 2.24 | 2.8 / 0.94 → 0.59 | 1.1 / 0.17 → 0.12 |
| Elite Ironclad Knight (300/60), flanked | 26.8 / 14.49 → 9.61 | 7.4 / 2.98 → 2.10 | 2.6 / 0.69 → 0.57 |

How the frontal Knight rows work:
- Guarded hits deal 20 % damage and half poise damage. Hollow needs 8 guarded hits (stagger 7.5/7.5/22.5) to break 90 poise.
- The stagger opens a 2 s window of full damage. Poise refills when the 1.2 s stagger ends.
- Earthsplitter ignores the guard and deals 80 stagger, so 2 more guarded hits break the Knight while Vulnerable (+20 %) is active. The Earthsplitter row starts with exactly 35 Rage; Grave Cleave takes over at the slam's cancel point (0.54 s).
- Design intent confirmed: at Hollow, Earthsplitter (6.7 s) or flanking (5.0 s) roughly **halves** the frontal Knight TTK (11.5 s).
- Hot Rage (Wrath +20 %/+20 %) cuts every multi-hit TTK by ~30 %; the frontal Hollow Knight (11.5 → 7.3 s) gains the most, because extra damage also breaks the guard sooner.

**Ability burst** (expected hit, one target):

| Ability | Hollow | Risen | Ascendant |
|---|---|---|---|
| Ruinous Leap (Knight / Husk) | 24.4 / 26.6 | 83.9 / 86.3 | 301.5 / 303.9 |
| Earthsplitter (Knight) | 29.2 | 99.7 | 356.8 |
| Gale tick / tap (Husk) | 6.3 / 14.3 | 21.2 / 46.9 | 75.6 / 165.6 |

**Rotation** (30 s, single target, raw):
- Weaving Leap and Earthsplitter on cooldown adds only **+5 %** DPS at Hollow and Risen (31.7 vs 28.5; 120.0 vs 114.4), and nothing at Ascendant.
- Abilities are justified by AoE, guard-breaking, mobility and i-frames, not single-target DPS. This is intended.
- Cooldowns are assumed to use recovery-rate semantics: effective CD = base / (1 + cooldownRecovery). See watch list #6.

**Multi-target.** Grave Cleave's cone (r 2.3, 150° arc) typically catches 2–3 husks in a ring, so Hollow kills a 3-husk ring in about 1.3–2.7 s. Ascendant one-shots every husk, cultist, caller and gorehound with any step (a minimum roll of 80 beats 80 life / 20 armour); Knights take 1–2 hits (1.7 expected) and elite Knights 2–3. That delivers the "annihilate whole waves" target: the harness clears wave 7 in 7–10 s at Ascendant (§10).

## 6. Damage taken and effective HP [D]

**Physical EHP vs a hit of size H:** `EHP(H) = Life / ((1 − min(0.85, A/(A + 10H))) × takenMult)`. EHP is **hit-size dependent**: armour protects against swarms, not against heavies.

**Elemental EHP:** `EHP = Life / ((1 − (min(res, 0.75) − pen)) × takenMult)`.

**Block-weighted:** multiply the denominator by (1 − blockChance × blockReduction).

**Fight EHP with flasks:** `Life × (1 + 0.4 × charges)` plus refills from kills. That is 2.2 × Life with 3 charges.

| Tier | EHP vs 12 | vs 14 | vs 18 | vs 26 | vs 50 | vs 100 | Fire (0 res) | With 3 flasks |
|---|---|---|---|---|---|---|---|---|
| Hollow (120 / A 20) | 140 | 137 | 133 | 129 | 125 | 122 | 120 | 264 |
| Risen (420 / A 220) | 1190 | 1080 | 933 | 775 | 605 | 512 | 420 | 924 |
| Ascendant (1300 / A 700) | 8667 | 7800 | 6356 | 4800 | 3120 | 2210 | 1300 | 2860 |

**Hits to die** (per hit after armour, % of max life):

| Attack (raw) | Hollow | Risen | Ascendant |
|---|---|---|---|
| Husk claw 12 | 10.3 (8.6 %) · 12 | 4.2 (1.0 %) · 100 | 1.8 (0.1 %, at the cap) · 723 |
| Elite husk claw 15.6 | 13.8 (11.5 %) · 9 | 6.5 (1.5 %) · 65 | 2.8 · 465 |
| Knight bash 14 | 12.2 (10.2 %) · 10 | 5.4 (1.3 %) · 78 | 2.3 · 566 |
| Gorehound charge 18 | 16.2 (13.5 %) · 8 | 8.1 (1.9 %) · 52 | 3.7 · 354 |
| Knight cleave 26 | 24.1 (20.1 %) · 5 | 14.1 (3.4 %) · 30 | 7.0 · 185 |
| Elite Knight cleave 33.8 | 31.9 (26.6 %) · 4 | 20.5 (4.9 %) · 21 | 11.0 · 119 |
| Ember Bolt 12 fire | 12 (10 %) · 10 | 12 (2.9 %) · 35 | 12 (0.9 %) · 109 |
| Ash Ring 18 fire | 18 (15 %) · 7 | 18 (4.3 %) · 24 | 18 (1.4 %) · 73 |

**Incoming DPS, three husks holding all melee tokens.** Each claw cycles every 2.55 s (0.45 wind-up + 0.2 strike + 0.3 recovery + 1.6 CD), so raw DPS is 3 × 12 / 2.55 = 14.1. (The pre-pass table used 0.55 + 1.6 = 2.15 s and ignored strike and recovery.)

| Tier | Net DPS after armour and 1/s regen | Time to die without dodging or flasks |
|---|---|---|
| Hollow | 11.1 | **11 s** (24 s with flasks) |
| Risen | 3.9 | 1.8 min |
| Ascendant | 1.1 (before lifeOnHit 6) | effectively immune |

**Finding.** Ascendant has no fail state against the fixed M1 roster. That is acceptable for the lab ("feel the curve"), but from M2 on, enemies scale with area level (§7) so threat returns. The danger budget at Ascendant comes from fire and other elemental damage, which armour ignores, and from elites and bosses.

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

This targets a 14 h campaign to Lv 45 and about 16 h of endgame to Lv 60, around 30 h of meaningful progression. After Lv 60, progression continues only through items, inscriptions and Abyss depth. There is no infinite stat treadmill.

## 8. Loot-rate model [H]

### 8.1 Sources

| Source | Item rolls | Rarity floor | Notes |
|---|---|---|---|
| Normal kill | 8 % chance of 1 | — | Glyph 0.4 %, Grave Ash 25 % |
| Elite / champion | 1.5 avg (1 + 50 % second) | — | Glyph 5 % |
| Chest | 1.5 avg | — | Secret reliquary chest: 3 rolls, floor Rare |
| Boss | 4 | Magic | First kill of each boss: +1 guaranteed Rare-or-better |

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

### 8.5 Activity profiles (assumptions to validate)

| Phase | Area | Kills/min | Elites/h | Chests/h | Bosses/h | TF | Item rolls/h |
|---|---|---|---|---|---|---|---|
| Early campaign | 1–16 | 9 | 12 | 15 | 0.6 | 0 | 86 |
| Late campaign | 16–45 | 11 | 15 | 12 | 0.8 | 30 % | 97 |
| Endgame | 45–60 | 16 | 25 | 10 | 1.5 | 50 % | 135 |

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
| 4 | Ascendant lab invulnerability | Intended for the lab. M2 area scaling restores threat (§6 finding) |
| 5 | Knight frontal TTK at Hollow (11.5 s) | Teaches flanking and Earthsplitter; the shield riposte (§4) now also punishes hitting the shield. Keep; watch playtest frustration notes |
| 6 | `cooldownRecovery` semantics | Assumed to be a rate (CD / (1 + r)), as the stat id implies. If it is implemented as a reduction (CD × (1 − r)), Ascendant cooldowns are 0.65 × base instead of 0.74 × base. The abilities workstream should confirm |
| 7 | Husk claw wind-up at the 0.45 s fairness floor (balance pass 1) | Readable only if the cone decal is strong on a phone (creative note 8). If playtests call husk claws unfair, returning to 0.55 s costs the skilled wave-4 target ~5 points that damage alone does not buy back (claw 13 or 14 at 0.55 s: 22 %, 32 seeds); the next lever would then be wave 4's composition |
| 8 | Hollow skilled wave-4 margin is thin (26 % mean vs the 25 % target, per-seed range 17–38 %) | The skilled bot reads telegraphs with zero reaction time and flanks perfectly, so it is an upper bound on player skill; humans will take more. Recheck with the playtest log before tuning further |
| 9 | Hollow naive bot "wall" is wave 8 (2 Gorehounds + 2 Cultists + elite Knight): 28/32 seeds die there | Intended difficulty spike for button-mashing; waves 6–7 already cost a naive player ~1 life bar each. Watch for frustration in playtests |
| 10 | Risen and Ascendant have almost no threat in the lab (≤ 13 % life per wave for the naive bot at Risen) | As designed for "feel the curve" (finding in §6). M2 area scaling restores threat |

## 10. Simulation harness and balance pass 1 [S]

**Harness.** `npm run sim` (vitest config `vitest.sim.config.ts`, code in `tests/balance/`, kept out of `npm test`). It runs the real `startLab` + `stepWorld` at 60 Hz with scripted bots driving `InputIntent`, plus controlled TTK and DPS scenarios, and writes `docs/SIM_REPORT.md` (generated; seeds and date in its header). Defaults: 3 tiers × 2 bots × 32 seeds (192 full 10-wave labs) and 160 trials per TTK cell, ~20 s wall time. Environment: `SIM_SEEDS`, `SIM_TIERS`, `SIM_BOTS`, `SIM_TTK_TRIALS`, `SIM_OUT` (`-` = no file), `SIM_PATCH` (try enemy-definition changes without editing content, e.g. `SIM_PATCH='{"husk.maxPoise":15}'`; patched runs are labelled in the report).

- **naive bot:** walks to the nearest enemy, holds attack, never dodges or uses abilities, drinks below 35 % life.
- **skilled bot:** dodges (or walks) out of heavy telegraphs and charge lanes, rolls out of stacked light attacks when hurt, side-steps bolts out of melee, prioritises callers and cultists, flanks guarded knights, Earthsplitter on frontal guards or lines of ≥ 3, Leap onto casters / clusters, Reaping Gale into ≥ 3 enemies (keeping 35 Rage for Earthsplitter while a knight lives), drinks below 45 %. It has perfect information and no reaction time: an upper bound on a human.

**Feel targets (32 seeds per tier × bot):**

| Target | Result |
|---|---|
| Hollow: naive defeated in most seeds in waves 4–8 | 28/32 (all at wave 8; 4 reach wave 10 and die there) ✓ |
| Hollow: waves 1–2 winnable by naive | 32/32 cleared (25 % / 36 % of life taken, mean) ✓ |
| Hollow: skilled clears wave 10 in ≥ 50 % | 32/32 ✓ |
| Hollow: skilled takes ≥ 25 % of life in wave 4 ("careful fight") | 26 % mean (range 17–38 %) ✓, narrow — see watch list #8 |
| Risen: skilled clears comfortably | 32/32, ≤ 4 % life per wave on average (worst single wave 13 %) ✓ |
| Risen: naive usually reaches wave 8+ | 32/32 reach it; 32/32 win ✓ |
| Ascendant: never dies | 0/64 deaths ✓ |
| Ascendant: wave 7 cleared in < 20 s (ROADMAP M1 criterion 8) | worst case 9.4 s (from the wave banner, including the ~2.3 s staggered arrival) ✓ |
| TTK within ±10 % of §5 (criterion 7) | 54/54 cells ✓; DPS +0…+4 % ✓ |
| Survival: Hollow, 3 husks, no dodges or flasks, vs §6 (TEST_PLAN §2.3, ±20 %) | median 10.2 s vs 10.8 s (−5 %) ✓ |
| Sim cost: 60 enemies, 10 000 steps (TEST_PLAN §2.3, ≤ 1.0 ms/step) | 0.43 ms/step on the dev container (peak 100 entities) — not an iPhone figure |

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
