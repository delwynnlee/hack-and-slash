# Hollow Covenant — Item Design

Loot is the heart of the game. This document defines what items are, how they roll, how they are crafted, and the first catalogue of named items for Milestone 2.

- Drop rates, Treasure Find and bad-luck protection live in GAME_BALANCE.md §8.
- Stat ids refer to `STAT_IDS` in `src/sim/types.ts`.
- A **†** marks one of the 24 stats of §4.3. They were added to `STAT_IDS` in the M2 W0 step (2026-11-28); their consumers arrive in M2 Increment 2 (docs/M2_SPEC.md §3.6).
- **Milestone 2 overrides** (every rule docs/M2_SPEC.md decided because this file was silent or contradictory) are collected in **§10** and win over the text above for M2. The single M2 name list (§10.1) is already applied to the tables below.

Every item power ships with a Vitest test (AGENTS.md). Powers are implemented as `ProcDef`s (`src/sim/procs.ts`) or stat modifiers. Each power below states its internal cooldown (ICD) and recursion guard.

---

## 1. Philosophy: why rarity is not a ladder

| Principle | Consequence |
|---|---|
| Rarity describes **kind**, not **rank** | A perfect Rare can out-damage a Legendary. A Common base with five sockets and a sealed Verse can define a build. |
| Commons are canvases | Base type, sockets and grain matter, so a white item can be the best drop of the hour. Only Commons and Magics accept Verses (§7). |
| Magic is focused | 1–2 affixes at ×1.3 potency with an upward tier bias. A Magic item can be the best single-stat piece in the game. |
| Rare is breadth | 4–6 random affixes. Breadth beats depth when the rolls line up, so this is the long-term chase for stat perfection. |
| Legendary changes *how* you play | Every Legendary power alters a decision (when to dodge, what to spend, where to stand). There are no "+20 % damage" Legendaries. |
| Set pieces enable a playstyle | Bonuses unlock a style (guarding, trap-kiting) that no single item gives. Sets are **never mandatory**: every set bonus has a non-set route to similar power. |
| Mythic is build-defining but optional | Extremely rare, and transformative when found. No content is tuned around owning one. |
| Every number is visible | Tooltips show exact values, ranges, ICDs and tiers. No vague tooltips. |
| Anticipation over chores | Only Legendary-class drops are veiled, and the reveal is a ceremony on pickup. There are no identify scrolls. Ruined relics need Restoration (§6). |

### Rarity rules

| Rarity | Affixes | Potency | Sockets (rolled) | Role | UI colour (ART_DIRECTION.md §4) |
|---|---|---|---|---|---|
| Common | 0 | — | 0…max; 55 % roll max | Base, sockets, Verse canvas | Bone grey |
| Magic | 1–2 (≤ 1 prefix, ≤ 1 suffix) | Range × 1.3, tier +1 bias (up to T1) | 0…max − 1 | Focused power | Grave blue |
| Rare | 4 (ilvl < 24), 4–5 (24–39), 4–6 (40+); ≤ 3P/3S | Normal | 0…max − 2 | Breadth, stat perfection | Tarnished gold |
| Legendary | Power + 2–3 random | Normal; the power rolls a range | Fixed per item (0–1) | Gameplay change | Ember |
| Set | Fixed families, rolled values + set bonus | Normal | 1 | Playstyle | Verdigris |
| Mythic | Power + 4 fixed families at T1 | T1 | 1 | Build-defining | Pale void with crimson rim |

**Power-budget check.**
- A T1 Rare ring with crit chance 5.5 %, crit multi 0.36 and attack speed 16 % adds about **+26 % DPS** at Ascendant: crit factor 1.35 → 1.54, AS 1.55 → 1.71 (GAME_BALANCE.md §5 method).
- Penitent's Coil (§8) adds 0 % DPS but +10–30 % EHP, depending on how often heavy hits arrive.
- The choice between them is the design.

---

## 2. Item schema

```ts
type Rarity = 'common' | 'magic' | 'rare' | 'legendary' | 'set' | 'mythic';
type SlotId = 'weapon' | 'offhand' | 'helm' | 'chest' | 'gloves' | 'boots' | 'belt' | 'amulet' | 'ring1' | 'ring2';
type Grain = 'iron' | 'bone' | 'ashwood' | 'hide' | 'cloth' | 'relic';
type ItemTag = 'build-enabling' | 'build-enhancing' | 'universal';

interface BaseDef {
  id: string; family: string; names: [string, string, string]; // base tier I / II / III
  slot: SlotId | 'ring'; category: 'w1' | 'w2' | 'w2ranged' | 'w1caster' | 'w2caster' | 'shield' | 'focus' | 'helm' | 'chest' | 'gloves' | 'boots' | 'belt' | 'amulet' | 'ring';
  classLean: ('revenant' | 'arcanist' | 'nightstalker' | 'gravebinder')[]; // drop weighting only, never a restriction
  grain: Grain; reqLevel: [number, number, number];                         // e.g. [1, 20, 40]
  weapon?: { factor: number; spread: number; attackSpeed: number; feel: WeaponFeel };
  armor?: number; block?: { chance: number; reduction: number };
  implicit: StatMod[]; drawback: StatMod[]; maxSockets: [number, number, number];
  visual: { icon: string; equip: string };   // icon atlas key, EquipmentVisuals texture id
}
interface WeaponFeel { reach: number; arcDeg: number; staggerMult: number; swing: 'sweep' | 'thrust' | 'overhead' | 'spin'; hitstopMs: number }

interface AffixFamilyDef {
  id: string; name: string; kind: 'prefix' | 'suffix'; stat: StatId; modKind: 'flat' | 'increased' | 'more' | 'local';
  slots: string[]; classOnly?: string; weight: number; group: string | null;
  tiers: { tier: 1 | 2 | 3 | 4 | 5; minIlvl: number; min: number; max: number }[]; // T5 weakest
}

interface NamedItemDef {
  id: string; name: string; rarity: 'legendary' | 'set' | 'mythic'; baseId: string; tag: ItemTag;
  power: { text: string; rolls: Record<string, [number, number]>; icd: number; maxDepth: number };
  fixedAffixes: { family: string; tier: number }[]; randomAffixes: number;
  setId?: string; lore: string; sources: Source[]; minIlvl: number; milestone: number;
}

// M2: the implemented contract is src/sim/items/types.ts (docs/M2_SPEC.md §3.1). Differences from this sketch:
// the equipment slot type is `EquipSlot` (persist/save's `SlotId` is the A/B save slot); implicits are NOT
// stored in the item (derived from BaseDef × baseTier, §10.2); `PowerSpec.cooldowns` allows several cooldowns
// per power; `condition: 'ruined'` and `lost` are reserved for M3 (Restore).
interface ItemInstance {
  uid: string; defVersion: number;                       // save-stable id + content version for migrations
  baseId: string; baseTier: 1 | 2 | 3; namedId?: string; rarity: Rarity;
  itemLevel: number; requiredLevel: number;
  implicit: AffixRoll[]; affixes: AffixRoll[];             // AffixRoll = { family, tier, value, kind, reforged? }
  powerRolls?: Record<string, number>;                     // legendary/mythic power values
  sockets: { max: number; glyphs: (GlyphId | null)[]; bored: boolean };
  verse?: { id: string; sealed: true };
  enhance: number;                                         // 0..10
  marks: { left: number; max: number };                    // reroll limit (§6)
  condition: 'sound' | 'ruined';                           // ruined → restoration reveals a Lost property
  lost?: AffixRoll | { socket: true } | { echo: string };  // hidden until restored
  veiled: boolean;                                         // legendary-class reveal ceremony pending
  acquired: { at: number; source: 'kill' | 'elite' | 'chest' | 'boss' | 'secret' | 'hunt' | 'echo' | 'craft'; areaId: string; areaLevel: number; by?: string };
  flags: { favourite: boolean; junk: boolean; seen: boolean };
}
```

- `ItemInstance` is persisted. Each schema change bumps the save version with a migration (AGENTS.md).
- The `acquired` record is what the journal shows on each item's "provenance" line.

---

## 3. Base catalogue (46 families × 3 base tiers = 138 bases)

### Formulas

- **Weapon average damage:** `12 × factor × (1 + 0.1 (i − 1))^1.15`.
  - `i` is the effective base level. It is the item level clamped to the base-tier band: I = 1–19, II = 20–39, III = 40–60.
  - Min/max = avg × (1 ∓ spread).
  - Reference: Rusted Greatsword (factor 1.00, spread 0.25) at i = 1 is **9–15**, the M1 spec value. On-curve Rares reach the lab's Risen and Ascendant weapon tiers at Lv 15 and Lv 40.
- **Armour:** `A1 × (1 + 0.12 (i − 1))`.
- **Base-tier requirements:** Lv 1 / 20 / 40.
- **Sockets:** shown as I/II/III.

Abbreviations: AS = attack speed, CS = cast speed, CC = crit chance, CM = crit multi, MS = move speed, DR = dodge recharge, res = resistance.

### Weapons

| # | Family (I / II / III) | Cat. | Grain | Base | Implicit (+) | Drawback (−) | Sockets | Feel |
|---|---|---|---|---|---|---|---|---|
| 1 | Rusted / Gravesteel / Oathbound Greatsword | 2H | iron | f 1.00, s .25, AS 1.00 | areaOfEffect +8 % | staggerPower −5 % | 3/4/5 | Balanced sweeps (r 2.3, 75° half-angle), the reference |
| 2 | Notched / Reaver's / Headsman's Great Axe | 2H | iron | f 1.05, s .35, AS 0.95 | CM +0.20, bleed chance† +10 % | AS ×0.95 | 3/4/5 | Wide variance, bloody crits, heavier recovery |
| 3 | Grave / Penitent's / Covenant Maul | 2H | iron | f 1.18, s .20, AS 0.85 | staggerPower +30 %, knockback +25 % | AS ×0.85, areaOfEffect −10 % | 3/4/5 | Overhead arcs, +15 ms hit-stop, slams feel enormous |
| 4 | Watch / Sepulchre / Throne Halberd | 2H | ashwood | f 0.98, s .30, AS 1.00 | areaOfEffect +12 % (reach) | CC −2 % | 3/4/5 | Long thrust-sweeps (r +0.4), keeps knights at bay |
| 5 | Harvest / Ossuary / Reaping Scythe | 2H | bone | f 0.92, s .30, AS 1.05 | lifeOnKill +4, dotDamage +8 % | maxPoise −10 % | 3/4/5 | 110° half-angle arc (a 220° sweep), pull-through swings |
| 6 | Hunter's / Moonblade / Eclipse Glaive | 2H | ashwood | f 0.95, s .25, AS 1.10 | MS +4 % | staggerPower −15 % | 3/4/5 | Spinning cuts, mobile |
| 7 | Arming Sword / Knight's Sword / Covenant Blade | 1H | iron | f .62, s .20, AS 1.15 | CC +2 % | staggerPower −10 % | 2/2/3 | Quick, precise thrust-cuts |
| 8 | Hatchet / Bearded Axe / Executioner's Axe | 1H | iron | f .66, s .35, AS 1.10 | bleed chance† +10 % | CC −1.5 % | 2/2/3 | Chopping, uneven damage |
| 9 | Ridged Mace / Iron Morningstar / Saint's Mace | 1H | iron | f .70, s .15, AS 1.00 | staggerPower +20 % | CM −0.10 | 2/2/3 | Dull, reliable, breaks poise |
| 10 | Chain / Penance / Thousand-Link Flail | 1H | iron | f .72, s .40, AS 0.95 | guardPierce† 30 % (ignores 30 % of a frontal guard's reduction) | CM −0.10 | 2/2/3 | Wraps around shields |
| 11 | Bone Knife / Stiletto / Whisper Dagger | 1H | bone | f .48, s .20, AS 1.35 | CC +4 % | staggerPower −20 % | 1/2/2 | Fastest; rewards positioning |
| 12 | Reaping Sickle / Grave Sickle / Ossuary Hook | 1H | bone | f .55, s .25, AS 1.20 | summonDamage† +10 % | armour −10 % | 1/2/2 | Hooked slashes |
| 13 | Iron / Shade / Night Talon | 1H | iron | f .52, s .25, AS 1.30 | poison chance† +10 % | areaOfEffect −10 % | 1/2/2 | Paired-claw flurries (dual-wield look) |
| 14 | Hunting Bow / Yew Warbow / Covenant Longbow | 2H ranged | ashwood | f .85, s .30, AS 1.10 | projectileSpeed† +15 % | MS −15 % while attacking | 2/3/4 | Draw-and-loose, 9 u range |
| 15 | Arbalest / Siege Crossbow / Iron Saint's Arbalest | 2H ranged | iron | f 1.05, s .15, AS 0.80 | penPhysical +8 %, knockback +30 % | AS ×0.80 | 2/3/4 | Heavy bolts, pierce 1 |
| 16 | Ashwood / Pilgrim's / Covenant Staff | 2H caster | ashwood | f .70, s .20, AS 1.00 | CS +10 %, maxResource +15 | armour −15 % | 3/4/5 | Two-handed casting, staff slams |
| 17 | Knucklebone / Ember / Saint's Wand | 1H caster | bone | f .45, s .20, AS 1.20 | CS +8 %, projectileSpeed† +10 % | maxPoise −10 % | 1/2/2 | Flick casts |
| 18 | Iron / Choir / Throne Scepter | 1H caster | iron | f .55, s .20, AS 1.00 | resourceRegen +1/s, penElemental +4 % | CS −4 % | 2/2/3 | Liturgical gestures, weighty |

### Off-hands

| # | Family (I / II / III) | Cat. | Grain | Base | Implicit (+) | Drawback (−) | Sockets |
|---|---|---|---|---|---|---|---|
| 19 | Parrying Buckler / Duelist's Targe / Saint's Rondache | shield | iron | block 12 % / 40 %, armour 4 | DR −8 % | low block | 1/2/2 |
| 20 | Heater / Knight's Heater / Oathkeeper Heater | shield | iron | block 20 % / 55 %, armour 8 | maxPoise +10 | — (reference) | 2/2/3 |
| 21 | Pavise / Bastion Tower / Rampart Tower | shield | iron | block 28 % / 65 %, armour 12 | maxPoise +20 | MS −6 % | 2/3/3 |
| 22 | Clouded / Storm / Eclipse Orb | focus | relic | — | maxResource +20, CS +5 % | no block, no armour | 1/2/2 |
| 23 | Hide / Hunter's / Shade Quiver | focus | hide | — | projectileSpeed† +10 %, CC +1.5 % | no block | 1/2/2 |
| 24 | Grave / Wailing / Soul Lantern | focus | bone | — | summonLife† +15 % | resVoid −10 % | 1/2/2 |

### Armour

Weights are H (heavy), M (medium), L (light) and C (caster).

| # | Family (I / II / III) | Slot | Wt | Grain | A1 | Implicit (+) | Drawback (−) | Sockets |
|---|---|---|---|---|---|---|---|---|
| 25 | Bucket / Great / Covenant Greathelm | helm | H | iron | 10 | maxPoise +8 | DR +6 % slower | 1/2/2 |
| 26 | Kettle Hat / Sallet / Gravewarden Sallet | helm | M | iron | 6 | CC +1 % | — | 1/2/2 |
| 27 | Hollow Hood / Shade Cowl / Nightveil Cowl | helm | L | cloth | 3 | DR −6 % | armour low | 1/1/2 |
| 28 | Bone / Choir Circlet / Ashen Diadem | helm | C | relic | 2 | cooldownRecovery +5 % | maxPoise −5 | 1/1/2 |
| 29 | Scrap / Grave / Covenant Plate | chest | H | iron | 18 | maxPoise +20 | MS −4 % | 2/3/3 |
| 30 | Studded Jack / Brigandine / Warden's Brigandine | chest | M | hide | 11 | all res +5 % | MS −2 % | 2/2/3 |
| 31 | Hunter's Leathers / Shadowhide / Nightweave | chest | L | hide | 6 | DR −10 %, MS +3 % | maxLife −5 % | 2/2/3 |
| 32 | Pilgrim Robe / Choir Vestment / Covenant Raiment | chest | C | cloth | 3 | resourceRegen +1/s, all res +8 % | maxPoise −10 | 2/2/3 |
| 33 | Burial / Mourner's / Deathless Shroud | chest | C | cloth | 4 | lifeOnKill +5, summonLife† +10 % | resFire −10 % | 2/2/3 |
| 34 | Iron / Grave / Covenant Gauntlets | gloves | H | iron | 7 | staggerPower +8 % | AS −3 % | 1/1/1 |
| 35 | Leather Bracers / Vambraces / Warden's Vambraces | gloves | M | hide | 4 | AS +3 % | — | 1/1/1 |
| 36 | Linen / Shade / Saint's Wraps | gloves | L | cloth | 2 | CC +1.5 %, CS +4 % | armour low | 1/1/1 |
| 37 | Iron / Grave / Covenant Sabatons | boots | H | iron | 7 | maxPoise +10, knockback taken −25 %† | MS −3 % | 1/1/1 |
| 38 | Riding Boots / Warden's / Pilgrim's Greaves | boots | M | hide | 4 | MS +3 % | — | 1/1/1 |
| 39 | Soft / Shade / Ghost Treads | boots | L | cloth | 2 | DR −10 % | armour low | 1/1/1 |
| 40 | Leather / Plated / Covenant Girdle | belt | H | hide | 3 | maxLife +10/30/60 | potionEffect −5 % | 0/1/1 |
| 41 | Cord / Choir / Saint's Sash | belt | C | cloth | 1 | maxResource +10/18/26 | maxLife −5 % | 0/1/1 |
| 42 | Flask / Alchemist's / Martyr's Bandolier | belt | M | hide | 2 | potionEffect +15 % | — | 0/1/1 |

### Jewellery

| # | Family (I / II / III) | Slot | Grain | Implicit (+) | Drawback (−) | Sockets |
|---|---|---|---|---|---|---|
| 43 | Bone / Oath / Covenant Talisman | amulet | relic | resFire, resCold, resLightning +5/8/12 % | — | 0/0/1 |
| 44 | Tin Locket / Silver Reliquary / Saint's Reliquary | amulet | relic | always 1 socket | no stat implicit | 1/1/1 |
| 45 | Iron / Silver / Covenant Band | ring | relic | maxLife +6/14/24 | — | 0/0/1 |
| 46 | Wax / Oath / King's Signet | ring | relic | CC +1/1.5/2 % | lifeRegen −0.5/s | 0/0/1 |

**Class lean** only weights drops (×1.5 for the active class's families); it never restricts use. Each class's signature bases:
- Revenant: 1–4, 20, 21, 25, 29.
- Arcanist: 16–18, 22, 28, 32.
- Nightstalker: 6, 11, 13, 14, 15, 23, 27, 31.
- Gravebinder: 5, 12, 24, 33.

---

## 4. Affix families (74)

### 4.1 Tier rules

- Tiers unlock at item level: **T5 1 · T4 12 · T3 24 · T2 36 · T1 48**.
- Weights are relative within the eligible pool for the slot.
- Within a tier, values roll uniformly; the tooltip shows the tier and range.
- **Exclusive groups:** at most one family per group on an item.
  - `ADDED`: flat added damage types.
  - `STATUS`: status chance.
  - `SUSTAIN`: lifeSteal vs lifeOnHit.
  - `TF`: Treasure Find.
  - `MOBILITY`: move speed vs extra dodge charge.
  - `CLASS`: one class-only affix.
- A family appears at most once per item.
- Local modifiers (weapon damage %, armour %) apply to the item's base only.
- Slot codes: W1 one-hand weapon, W2 two-hand weapon, Sh shield, Fo focus/quiver/lantern, He, Ch, Gl, Bo, Be, Am, Ri.

### 4.2 Table

| # | Family | P/S | Stat | Slots | T5 · T4 · T3 · T2 · T1 | Wt | Group |
|---|---|---|---|---|---|---|---|
| 1 | Whetted | P | physicalDamage % | W1 W2 Gl Am Ri | 6–10 · 11–17 · 18–26 · 27–37 · 38–50 | 1000 | — |
| 2 | Grave-forged | P | weapon damage % (local) | W1 W2 | 15–25 · 26–40 · 41–60 · 61–85 · 86–115 | 900 | — |
| 3 | Sawtoothed | P | weaponMin/Max flat (local; W2 × 1.6) | W1 W2 | 1–3 · 3–7 · 6–14 · 10–22 · 15–33 | 900 | — |
| 4 | Smouldering | P | addedFire† (W2 × 1.6) | W1 W2 Gl Ri | 1–3 · 3–7 · 7–14 · 14–24 · 24–38 | 600 | ADDED |
| 5 | Rimebound | P | addedCold† | W1 W2 Gl Ri | 1–3 · 3–7 · 7–14 · 14–24 · 24–38 | 600 | ADDED |
| 6 | Galvanic | P | addedLightning† | W1 W2 Gl Ri | 1–5 · 2–11 · 3–22 · 5–38 · 7–58 | 600 | ADDED |
| 7 | Umbral | P | addedVoid† | W1 W2 Gl Ri | 1–3 · 3–7 · 7–14 · 14–24 · 24–38 | 400 | ADDED |
| 8 | Venomous | P | addedPoison† | W1 W2 Gl Ri | 1–3 · 3–7 · 7–14 · 14–24 · 24–38 | 400 | ADDED |
| 9 | Vein-drawn | P | addedBlood† | W1 W2 Gl Ri | 1–3 · 3–7 · 7–14 · 14–24 · 24–38 | 400 | ADDED |
| 10 | Blazing | P | fireDamage % | W1 W2 Fo Am Ri | 8–12 · 13–20 · 21–30 · 31–42 · 43–56 | 700 | — |
| 11 | Glacial | P | coldDamage % | W1 W2 Fo Am Ri | 8–12 · 13–20 · 21–30 · 31–42 · 43–56 | 700 | — |
| 12 | Thundering | P | lightningDamage % | W1 W2 Fo Am Ri | 8–12 · 13–20 · 21–30 · 31–42 · 43–56 | 700 | — |
| 13 | Abyssal | P | voidDamage % | W1 W2 Fo Am Ri | 8–12 · 13–20 · 21–30 · 31–42 · 43–56 | 500 | — |
| 14 | Virulent | P | poisonDamage % | W1 W2 Fo Am Ri | 8–12 · 13–20 · 21–30 · 31–42 · 43–56 | 500 | — |
| 15 | Exsanguinating | P | bloodDamage % | W1 W2 Fo Am Ri | 8–12 · 13–20 · 21–30 · 31–42 · 43–56 | 500 | — |
| 16 | Mauling | P | meleeDamage % | W1 W2 Gl Am | 6–10 · 11–16 · 17–24 · 25–33 · 34–44 | 800 | — |
| 17 | Sweeping | P | aoeDamage % | W2 He Am | 6–10 · 11–16 · 17–24 · 25–33 · 34–44 | 600 | — |
| 18 | Festering | P | dotDamage % | W1 W2 Gl Am | 8–12 · 13–20 · 21–30 · 31–42 · 43–55 | 600 | — |
| 19 | Executioner's | P | damageVsStaggered % | W1 W2 He Gl | 10–15 · 16–24 · 25–35 · 36–48 · 49–62 | 500 | — |
| 20 | Dire | P | damage % | Am Ri | 4–6 · 7–9 · 10–13 · 14–17 · 18–22 | 400 | — |
| 21 | Crownbreaker's | P | damageVsElites† % (elites and bosses) | W1 W2 Am | 6–9 · 10–14 · 15–20 · 21–27 · 28–35 | 300 | — |
| 22 | of the Flurry | S | attackSpeed % (local on weapons) | W1 W2 Gl Am Ri | 3–5 · 6–8 · 9–11 · 12–14 · 15–18 | 800 | — |
| 23 | of Litanies | S | castSpeed % | W1 W2 Fo Gl Am Ri | 4–6 · 7–10 · 11–14 · 15–18 · 19–23 | 700 | — |
| 24 | of the Keen Eye | S | critChance + | W1 W2 He Gl Am Ri | 1–1.5 · 1.6–2.5 · 2.6–3.5 · 3.6–4.5 · 4.6–6.0 % | 800 | — |
| 25 | of Slaughter | S | critMulti + | W1 W2 Gl Am Ri | .05–.08 · .09–.14 · .15–.22 · .23–.30 · .31–.40 | 700 | — |
| 26 | of Sundering | S | penPhysical | W1 W2 Am | 2–3 · 4–5 · 6–8 · 9–11 · 12–15 % | 400 | — |
| 27 | of Unmaking | S | penElemental | W1 W2 Fo Am Ri | 2–3 · 4–5 · 6–8 · 9–11 · 12–15 % | 400 | — |
| 28 | of the Breaker | S | staggerPower % | W1 W2 Gl Bo | 5–8 · 9–13 · 14–19 · 20–26 · 27–35 | 600 | — |
| 29 | of Force | S | knockback % | W2 Sh Gl | 10–15 · 16–24 · 25–35 · 36–48 · 49–60 | 400 | — |
| 30 | of the Wide Arc | S | areaOfEffect % | W2 He Am | 3–5 · 6–8 · 9–11 · 12–15 · 16–20 | 500 | — |
| 31 | of Turning Hours | S | cooldownRecovery % | He Gl Fo Am Ri | 3–4 · 5–6 · 7–9 · 10–12 · 13–15 | 500 | — |
| 32 | of Swift Flight | S | projectileSpeed† % | W1c W2r Fo Gl | 8–12 · 13–18 · 19–25 · 26–33 · 34–42 | 300 | — |
| 33 | of Bleeding | S | bleedChance† | W1 W2 Gl | 4–6 · 7–9 · 10–13 · 14–17 · 18–22 % | 500 | STATUS |
| 34 | of Kindling | S | burnChance† | W1 W2 Gl Fo | 4–6 · 7–9 · 10–13 · 14–17 · 18–22 % | 500 | STATUS |
| 35 | of Contagion | S | poisonChance† | W1 W2 Gl | 4–6 · 7–9 · 10–13 · 14–17 · 18–22 % | 500 | STATUS |
| 36 | of Rime | S | chillChance† | W1 W2 Fo | 4–6 · 7–9 · 10–13 · 14–17 · 18–22 % | 500 | STATUS |
| 37 | of Static | S | shockChance† | W1 W2 Fo | 4–6 · 7–9 · 10–13 · 14–17 · 18–22 % | 500 | STATUS |
| 38 | of Lingering | S | statusDuration† % | He Gl Am | 6–9 · 10–14 · 15–20 · 21–27 · 28–35 | 400 | — |
| 39 | Hale | P | maxLife flat (Ch/Sh × 1.4) | He Ch Gl Bo Be Sh Am Ri | 6–12 · 13–28 · 29–55 · 56–90 · 91–130 | 1000 | — |
| 40 | Iron-bound | P | armor flat (local; Ch × 1.5) | He Ch Gl Bo Be Sh | 6–15 · 16–40 · 41–90 · 91–150 · 151–220 | 900 | — |
| 41 | Reinforced | P | armor % (local) | He Ch Gl Bo Sh | 15–25 · 26–40 · 41–60 · 61–80 · 81–100 | 700 | — |
| 42 | Unbowed | P | maxPoise flat | He Ch Bo Be Sh | 4–8 · 9–14 · 15–22 · 23–32 · 33–45 | 500 | — |
| 43 | Steadfast | P | blockReduction + | Sh | 4–6 · 7–9 · 10–12 · 13–16 · 17–20 % | 500 | — |
| 44 | Shriven | P | damageTaken − | Ch Sh Am | 1–2 · 2–3 · 3–4 · 4–5 · 5–6 % | 150 | — |
| 45 | Thorned | P | thorns† (flat to melee attackers) | He Ch Sh | 2–5 · 6–14 · 15–30 · 31–55 · 56–85 | 300 | — |
| 46 | of the Undying | S | maxLife % | Ch Be Sh Am | 3–4 · 5–6 · 7–8 · 9–10 · 11–13 | 600 | — |
| 47 | of Renewal | S | lifeRegen /s | He Ch Be Am Ri | .5–1 · 1.1–2.5 · 2.6–5 · 5.1–8 · 8.1–12 | 700 | — |
| 48 | of the Bulwark | S | blockChance + | Sh | 3–4 · 5–6 · 7–8 · 9–10 · 11–13 % | 600 | — |
| 49 | of Cinderward | S | resFire | He Ch Gl Bo Be Sh Am Ri | 6–10 · 11–16 · 17–24 · 25–32 · 33–40 % | 800 | — |
| 50 | of Winter | S | resCold | He Ch Gl Bo Be Sh Am Ri | 6–10 · 11–16 · 17–24 · 25–32 · 33–40 % | 800 | — |
| 51 | of the Grounded | S | resLightning | He Ch Gl Bo Be Sh Am Ri | 6–10 · 11–16 · 17–24 · 25–32 · 33–40 % | 800 | — |
| 52 | of the Veil | S | resVoid | He Ch Gl Bo Be Sh Am Ri | 6–10 · 11–16 · 17–24 · 25–32 · 33–40 % | 500 | — |
| 53 | of Purity | S | resPoison | He Ch Gl Bo Be Sh Am Ri | 6–10 · 11–16 · 17–24 · 25–32 · 33–40 % | 500 | — |
| 54 | of the Covenant | S | resFire + resCold + resLightning | Ch Sh Am Ri | 3–5 · 6–8 · 9–12 · 13–16 · 17–20 % | 300 | — |
| 55 | Wrathful | P | rageOnHit (Revenant only) | W2 He Gl | 1 · 1 · 2 · 2–3 · 3–4 | 400 | CLASS |
| 56 | of Fervour | S | resourceGen % | W1 W2 He Gl Fo Am Ri | 4–6 · 7–9 · 10–13 · 14–17 · 18–22 | 500 | — |
| 57 | of the Deep Well | S | maxResource flat | He Fo Am Ri | 4–6 · 7–10 · 11–15 · 16–21 · 22–28 | 500 | — |
| 58 | of Flow | S | resourceRegen /s | He Fo Am Ri | .3–.5 · .6–.9 · 1.0–1.4 · 1.5–2.0 · 2.1–2.8 | 500 | — |
| 59 | of Austerity | S | resourceCostReduction† % | He Am Ri | 2–3 · 4–5 · 6–7 · 8–9 · 10–12 | 300 | — |
| 60 | Vampiric | P | lifeSteal | W1 W2 Am Ri | .4–.6 · .7–1.0 · 1.1–1.5 · 1.6–2.1 · 2.2–2.8 % | 500 | SUSTAIN |
| 61 | of Feasting | S | lifeOnHit | W1 W2 Gl Ri | 1 · 1–2 · 2–3 · 3–5 · 5–7 | 500 | SUSTAIN |
| 62 | of the Reaper | S | lifeOnKill | W1 W2 Be Am Ri | 2–4 · 5–9 · 10–16 · 17–25 · 26–36 | 600 | — |
| 63 | Distilled | P | potionEffect % | Be Am | 6–9 · 10–14 · 15–20 · 21–27 · 28–35 | 500 | — |
| 64 | of the Deep Flask | S | potionCharges† +1 (T1 also potionEffect +5 %) | Be | +1 at all tiers | 100 | — |
| 65 | Fleet | P | moveSpeed % (Am at weight 100) | Bo Am | 3–4 · 5–6 · 7–8 · 9–10 · 11–13 | 800 | MOBILITY |
| 66 | of the Second Step | S | dodgeCharges +1 (ilvl ≥ 24) | Bo | — · — · +1 · +1 · +1 | 60 | MOBILITY |
| 67 | of the Restless | S | dodgeRecharge − % | Bo Gl Be | 4–6 · 7–9 · 10–12 · 13–15 · 16–18 | 500 | — |
| 68 | of Gleaning | S | treasureFind % | He Gl Bo Am Ri | 5–8 · 9–13 · 14–19 · 20–26 · 27–35 | 500 | TF |
| 69 | Gilded | P | treasureFind % | Am Ri | 4–6 · 7–10 · 11–15 · 16–21 · 22–28 | 300 | TF |
| 70 | of Remembrance | S | xpGain† % (not rolled at ilvl ≥ 55) | He Am | 3–4 · 5–6 · 7–8 · 9–10 · 11–12 | 300 | — |
| 71 | Necrotic | P | summonDamage† % (Gravebinder) | W1 W2 Fo He Am | 8–12 · 13–20 · 21–30 · 31–42 · 43–55 | 500 | CLASS |
| 72 | of the Legion | S | summonLife† % (Gravebinder) | Fo He Ch | 8–12 · 13–20 · 21–30 · 31–42 · 43–55 | 400 | CLASS |
| 73 | Snaring | P | trapDamage† % (Nightstalker) | W1 W2 Gl Am | 8–12 · 13–20 · 21–30 · 31–42 · 43–55 | 500 | CLASS |
| 74 | Arcane-threaded | P | spellDamage† % (Arcanist) | W1 W2 Fo He Am | 8–12 · 13–20 · 21–30 · 31–42 · 43–55 | 500 | CLASS |

### 4.3 Stat additions (added in M2 W0)

Appended to `STAT_IDS` on 2026-11-28 (never reordered; `tests/content-ids.test.ts` freezes the order); no existing id changes. Pool / scalar rules and clamps are in GAME_BALANCE.md §1, consumers in docs/M2_SPEC.md §3.6:

`addedFire, addedCold, addedLightning, addedVoid, addedPoison, addedBlood, damageVsElites, projectileSpeed, bleedChance, burnChance, poisonChance, chillChance, shockChance, statusDuration, thorns, resourceCostReduction, potionCharges, xpGain, summonDamage, summonLife, trapDamage, spellDamage, guardPierce, knockbackTaken`.

- Added damage is attack-only and multiplied by the skill coefficient, like weapon damage (M2 roll semantics: §10.2).
- Status-chance stats apply on hit, with the default status magnitude of the skill. Grave Cleave has none, so M2 sets them (§10.2).
- Caps (M2): `resourceCostReduction` ≤ 0.8, `potionCharges` 0–3 (whole charges).

---

## 5. Currencies (three, plus glyphs)

| Currency | Source | Used for |
|---|---|---|
| **Grave Ash** | Salvage any item (Common 2–4, Magic 5–8, Rare 8–12, Legendary/Set 25, Mythic 40). 25 % of kills | Enhance, glyph removal, sealing |
| **Oath Embers** | Salvage Rare (1, 50 % chance of 2), Legendary/Set (4). Elites 10 % | Reforge, Bore, Ascend Base |
| **Martyr's Tears** | Salvage Legendary/Set (1), duplicate named item (+1), Mythic (5). Bosses (first kill 2) | Ascend Base III, Unseal, Rekindle, Reliquary Echo |
| Glyphs (§7) | Drops (GAME_BALANCE.md §8.1), Hunt bounties, secrets | Sockets and Verses |

- Currencies live in an account-wide wallet and use no stash space.
- There is no gold and no vendor economy; merchants sell bases only, for Ash.

## 6. Crafting at the Eternal Forge

| Operation | Allowed on | Cost | Limit | Effect |
|---|---|---|---|---|
| **Salvage** | All but favourites | — | — | Returns currency (§5) and any socketed glyphs. Unsealed Verse glyphs are returned |
| **Enhance** +1…+10 | All | 10 × n² Ash; Embers from +6 (n − 5) | Max +10. Never fails or destroys | Base damage/armour and implicit +3 % per level (+30 % at +10). At +10 the item gains a Hallowed rim (cosmetic) |
| **Temper** (reroll value) | Magic, Rare, Legendary random affixes, Set | 20 Ash + 1 Ember | Consumes 1 Mark | Rerolls one affix's value within its tier |
| **Reforge** (reroll family) | Magic, Rare, Legendary random affixes | 3 Embers | Consumes 1 Mark. Once an affix is Reforged, only that affix can be Reforged again | Rerolls one affix into another eligible family of the same kind, keeping the tier cap from item level |
| Marks | Per item | — | Magic 6, Rare 3, Legendary 2, Set 2, Mythic 0 | At 0 Marks the item is **Settled**: enhance, sockets and Verses still work |
| **Socket / unsocket** | All with sockets | Insert free. Remove 5 Ash × glyph depth | — | Glyph returned intact |
| **Bore** (create socket) | Common, Magic, Rare. Legendary only if its definition allows | 2 / 4 / 6 Embers for depth I/II/III bases | Once per item (`bored`), never above base max | +1 socket |
| **Ascend Base** I→II→III | All but Mythic | II: 6 Embers (char Lv 20). III: 10 Embers + 2 Tears (char Lv 40) | Twice | Keeps affixes and power. Base stats use the new band floor (i = 20 / 40) and max sockets rise. Keeps beloved items relevant |
| **Seal Verse** | Common or Magic with a matching glyph set | 30 Ash + 2 Embers | One Verse per item | Glyphs fuse; the Verse power activates (§7) |
| **Unseal** | Sealed item | 1 Tear | — | Returns the glyphs; the Verse is removed |
| **Rekindle** | Legendary / Mythic | 2 Tears | Once per item | Rerolls the power's numeric range |
| **Restore** | Ruined items | 15 Ash + 1 Ember | — | Reveals the **Lost** property (see below) |

**Ruined relics** are 4 % of non-Legendary drops from secret chests and bosses at area ≥ 10. Restoring one reveals:
- 60 %: an extra affix beyond the normal count, at T1–T2.
- 30 %: +1 socket above base max.
- 10 %: a Saint-mark, which is a random universal Legendary power at 50 % strength. These items cannot be Reforged.

**Veiled** Legendary, Set and Mythic drops show their beam colour but not their name. They reveal on pickup with a 1.2 s bell-and-light ceremony.

## 7. Glyphs and Verses (relic inscriptions)

Glyphs are shards of the broken Covenant tablet. Each one socketed gives a bonus by slot class.

| Glyph | Sign | Depth (area) | Weapon | Armour | Jewellery |
|---|---|---|---|---|---|
| **Vael** | Vow | I (1+) | physicalDamage +12 % | armour +30 | damage +4 % |
| **Morrah** | Grave | I | lifeOnKill +6 | maxLife +4 % | dotDamage +8 % |
| **Kindre** | Ember | I | fireDamage +12 %, burnChance† +6 % | resFire +12 % | fireDamage +8 % |
| **Haemra** | Vein | I | lifeSteal +1.2 % | lifeRegen +1.5/s | bloodDamage +8 % |
| **Anvar** | Anvil | I | staggerPower +12 % | maxPoise +12 | blockChance +3 % |
| **Toloth** | Storm | II (20+) | lightningDamage +15 % | resLightning +14 % | attackSpeed +4 % |
| **Hrime** | Frost | II | coldDamage +15 %, chillChance† +6 % | resCold +14 % | castSpeed +4 % |
| **Ossuar** | Ossuary | II | damageVsStaggered +18 % | maxPoise +20 | areaOfEffect +6 % |
| **Lirre** | Tide | II | resourceGen +10 % | potionEffect +10 % | cooldownRecovery +5 % |
| **Shen** | Hush | II | critChance +2 % | dodgeRecharge −6 % | resVoid +12 % |
| **Ordu** | Crown | III (40+) | critMulti +0.20 | maxLife +7 % | damage +8 % |
| **Nihl** | Void | III | penElemental +6 %, voidDamage +12 % | damageTaken −3 % | voidDamage +12 % |
| **Tollan** | Bell | III | staggerPower +15 %, knockback +20 % | all res +6 % | moveSpeed +5 % |
| **Aureth** | Saint | III | lifeOnHit +3 | resPoison +15 %, resVoid +10 % | treasureFind +10 % |

### How Verses differ from socket words in other games

- Glyph order does not matter.
- Glyphs can be removed freely until the Verse is **sealed**.
- The base must have the right **grain** and **category**, and must be Common or Magic. **Magic affixes are kept**, so a Magic item can carry a sealed Verse.
- The Verse sits on top of the socket bonuses; the glyphs still give their per-slot bonuses.
- Verses are found as lore tablets (secrets) or by experimentation. Once discovered, a Verse is recorded in the journal.

### Verses

Socket count must equal the glyph count. All triggered damage carries `procDepth = depth` and the `proc` tag; with maxDepth 1 it can never re-trigger any power.

| # | Verse | Glyphs | Base requirement | Power (sealed) | ICD / guard |
|---|---|---|---|---|---|
| 1 | **Verse of Cinders** | Kindre · Vael | 2H melee, iron | `slam` hits ignite the ground (r 2.0, 3 s): burn 25 % of weapon avg/s. One field per cast | ICD 1.5 s |
| 2 | **Litany of the Anvil** | Anvar · Vael | Shield, iron | Guarding or blocking grants Fortify 2 s and stores 50 % of the blocked amount as Barrier (cap 15 % max life) | Fortify ICD 4 s |
| 3 | **Psalm of the Vein** | Haemra · Morrah | Any melee weapon, bone or iron | Your Bleed ticks heal you for 15 % of their damage (cap 2 % max life/s) | No proc (heal on tick) |
| 4 | **Dirge of Hollow Bells** | Tollan · Shen | Helm, iron (base tier II+) | Every 10 s your next poise-break also Stuns enemies within 3 u for 1.0 s (bosses: Shock 3 s) | ICD 10 s, maxDepth 1 |
| 5 | **Canticle of the Drowned** | Lirre · Lirre · Hrime | Chest, cloth or hide | Drinking a flask releases a tide: r 3.5, knockback 6, Chill 3 s. Flask heal +10 % | Per drink |
| 6 | **Hymn of the Ossuary** | Ossuar · Morrah · Anvar | Scythe, bone | +1 maximum summon†; summons gain +20 % life | Passive |
| 7 | **Antiphon of Storms** | Toloth · Toloth · Vael · Kindre | 2H, ashwood | Every 4th hit calls a bolt (r 1.5): 60 % weapon avg as lightning, Shock 3 s | ICD 0.8 s |
| 8 | **Vesper of Ash** | Kindre · Shen | Focus or quiver (base tier II+) | burnChance† +15 %; Burning enemies take +8 % damage from you | Passive |
| 9 | **Requiem of the Second Step** | Shen · Lirre | Chest, hide or cloth | +1 dodge charge. Dodging through an enemy deals 50 % weapon avg physical | Per-enemy ICD 0.5 s |
| 10 | **Credo of the Unbroken** | Anvar · Morrah | Chest, iron | −12 % damage taken while at full poise. When your poise breaks: Fortify 3 s | Fortify ICD 15 s |
| 11 | **Lament of the Void** | Nihl · Shen · Ordu | 2H caster, ashwood | Kills have 20 % chance to open a rift (r 2.5, 1.5 s): pulls, 40 % weapon avg void per 0.5 s | ICD 3 s, 1 rift |
| 12 | **Benediction of the Saint** | Aureth · Vael · Morrah · Haemra | 2H melee, iron | Killing blows heal 3 % max life. Overkill bursts also add 0.1 flask fill | ICD 0.25 s |
| 13 | **Verse of the Crowned Hunter** | Ordu · Toloth | Bow or crossbow, ashwood or iron | Crits ricochet once to a target within 5 u for 50 % of the hit | maxDepth 1 (ricochets cannot ricochet) |
| 14 | **Hymn of Kindled Thought** | Kindre · Hrime · Toloth | Scepter, iron (base tier III) | Spells that hit ≥ 3 enemies refund 4 % max mana | ICD 1 s |

M2 ships Verses 1, 2, 3 and 10: they use only depth-I glyphs and fit tier-I bases. The others arrive with the deeper regions and their classes.

---

## 8. Named items, Milestone 2 catalogue

### Format and safety rules

Every entry lists:
- **Tag**: build-enabling (creates a build), build-enhancing (deepens a build), or universal (useful to anyone).
- Bracketed numbers are **rolled ranges**.
- Random affixes follow §4.

Safety rules shared by every power (GAME_BALANCE.md §2 Procs):
- Default `maxDepth 1`.
- Every power-spawned hit sets `procDepth = depth` and carries the `proc` tag.
- No power spawns a hit with the tag that triggers it.
- Every timer is sim time.

### 8.1 Legendaries (14)

**Oath of the Storm-Sworn**
- **Base:** Penitent's Maul (#3).
- **Tag:** build-enabling (lightning Revenant). M2.
- **Power:** Every `slam` hit calls down Thunder at the impact point:
  - r 2.2, dealing [120–160] % of weapon average as lightning, and Shocks for 3 s.
  - 50 % of the physical damage of your `slam` hits is converted to lightning.
  - Each enemy Shocked by Thunder grants +3 Rage, up to +12 per strike.
- **Safety:** ICD 0.6 s, so Earthsplitter's four segments call one bolt. Thunder carries the `proc` and `aoe` tags and **no** `slam` tag.
- **Lore:** *"He swore by a god of storms. The god kept the oath; the man did not."*
- **Source:** World drop, area 12+. ×4 from The Bellkeeper.

**The Sanguine Pact**
- **Base:** Oath Signet (#46).
- **Tag:** build-enabling (life-cost). M2.
- **Power:** Abilities cost Life instead of Rage or Mana, at [0.5–0.7] % max life per point of resource.
  - Life-paid abilities deal **+[30–40] % more** damage, 30 % of it converted to blood.
  - Life-paid abilities gain +6 % lifeSteal.
  - Costs cannot reduce you below 1 life; an ability you cannot afford does not start.
- **Safety:** No triggers. Lifesteal heals do not refund costs.
- **Lore:** *"Signed in the only ink that never fades."*
- **Source:** World drop, area 8+. ×4 from The Widow of Ash.

**The Last Bastion**
- **Base:** Bastion Tower (#21).
- **Tag:** universal (defensive). M2.
- **Power:** When your life drops below 35 %, the Bastion rises for 4 s:
  - −60 % damage from the front (180°).
  - Cannot be staggered.
  - Melee attackers are knocked back 4.
  - Cooldown [40–30] s. While the Bastion is ready: blockChance +10 %.
- **Safety:** Trigger is `damageTaken` with a life threshold check. Knockback deals no damage.
- **Lore:** *"Every wall falls. This one falls last."*
- **Source:** World drop, area 5+. ×4 from The Ashen Vigil. Eligible for the first-Legendary anchor.

**The King's Betrayal**
- **Base:** Knight's Sword (#7).
- **Tag:** build-enhancing (positioning / crit). M2.
- **Power:**
  - Hits from behind a target (outside its front 120°) are guaranteed critical hits (`critBonus 1`) and deal **+[30–50] % more** to elites and bosses.
  - Killing an enemy from behind makes you unseen for 1.5 s: enemies lose their target and cancel their wind-ups against you. Bosses ignore this.
- **Safety:** Unseen ICD 8 s. The crit bonus is applied in the spec, not as a proc.
- **Lore:** *"The crown was heavy. The knife was light."*
- **Source:** World drop, area 15+. ×4 from The Drowned Monarch.

**The Listening Heart**
- **Base:** Silver Reliquary (#44).
- **Tag:** build-enabling (void). M2.
- **Power:**
  - Converts [35–50] % of all non-void damage you deal to void.
  - Enemies killed by void damage collapse into a Void Mote: it pulls enemies within 3 u for 0.8 s, then explodes in r 2 for 25 % of the killing hit as void.
- **Safety:** ICD 0.25 s, max 3 motes alive. Mote kills cannot create motes (depth).
- **Lore:** *"It does not beat. It listens."*
- **Source:** World drop, area 20+. ×4 from The Deathless King.

**Toll of the Last Vespers**
- **Base:** Grave Maul (#3).
- **Tag:** build-enhancing (slam / stagger). M2.
- **Power:**
  - Every Sundering Slam tolls: enemies within 5 u are Stunned for 0.6 s. Bosses are Shocked for 3 s instead.
  - `slam` hits deal **+[25–35] % more** to Stunned enemies.
  - staggerPower +25 %.
- **Safety:** Per-enemy ICD 6 s on the Stun. No damage proc.
- **Lore:** *"The bell rang for the dead. Now it rings for you."*
- **Source:** The Bellkeeper (×6), world drop, area 18+.

**Ninefold Hunger**
- **Base:** Reaver's Great Axe (#2).
- **Tag:** build-enabling (bleed). M2.
- **Power:**
  - bleedChance +25 %.
  - Each of your Bleed applications onto a target that already has 5 stacks adds +20 % to that Bleed's magnitude, up to +80 % (the equivalent of 9 stacks). This needs no status-contract change.
  - Hitting a target at the +80 % cap consumes the Bleed: it deals all remaining Bleed damage instantly ×[1.2–1.4].
- **Safety:** Consume ICD 1 s per target. The instant burst is `dot`-tagged and unscaled, so it cannot crit or apply Bleed.
- **Lore:** *"Eight mouths were fed. The ninth is still waiting."*
- **Source:** World drop, area 10+. ×4 from elite Reliquary Wolf packs (Forest of Broken Saints).

**Faultline**
- **Base:** Gravesteel Greatsword (#1).
- **Tag:** build-enhancing (Earthsplitter). M2.
- **Power:**
  - Earthsplitter's fissure is 50 % longer (8 → 12 u).
  - It leaves a rift for 3 s that deals [25–35] % of weapon average physical per 0.5 s to enemies inside (`dot`, `aoe`).
  - Kills inside the rift refund 1 s of Earthsplitter's cooldown, up to 3 s per cast.
- **Safety:** Rift ticks carry `proc` and depth 1. The refund is per cast, not per hit.
- **Lore:** *"The ground remembers every grave. It is tired of holding them."*
- **Source:** The Iron Saint (×5), world drop, area 25+.

**Mantle of the Ceaseless Gale**
- **Base:** Brigandine (#30).
- **Tag:** build-enabling (perpetual Gale). M2.
- **Power:**
  - When Rage runs out, Reaping Gale keeps channelling by draining 1.5 % max life per second.
  - Gale's radius grows +0.15 u per second channelled, up to +0.9 u.
  - Gale's Bleed applications add 2 stacks instead of 1.
- **Safety:** Life drain is a cost, not damage, so it triggers no `damageTaken`. Gale stops at 10 % life.
- **Lore:** *"She spun until the wind forgot her name."*
- **Source:** World drop, area 14+. ×3 from The Unbroken Saint.

**Pyre-Penitent's Grasp**
- **Base:** Grave Gauntlets (#34).
- **Tag:** build-enabling (fire attacks). M2.
- **Power:**
  - Converts 50 % of attack physical damage to fire.
  - Attack hits have [20–30] % chance to Burn (3 s, 15 % of the hit per second).
  - Burning enemies you kill erupt in r 1.8 for 20 % of their max life as fire.
- **Safety:** Eruption ICD 0.3 s and depth 1, so eruption kills cannot erupt.
- **Lore:** *"He asked the fire for forgiveness. It answered."*
- **Source:** World drop, area 8+. ×4 from The Widow of Ash.

**Reliquary Helm of the Iron Saint**
- **Base:** Great Helm (#25).
- **Tag:** build-enhancing (stagger). M2.
- **Power:** When you break an enemy's poise:
  - Fortify for 3 s.
  - All ability cooldowns recover [0.8–1.2] s.
- **Safety:** Fortify ICD 4 s. Cooldown ICD 1 s (bosses 3 s).
- **Lore:** *"Inside: a skull, a nail, and a prayer scratched backwards."*
- **Source:** The Iron Saint (×6), world drop, area 22+.

**Gravewalker's Treads**
- **Base:** Shade Treads (#39).
- **Tag:** universal. M2.
- **Power:** After you dodge:
  - Your next attack or ability within 1.5 s deals **+[50–70] % more** damage and +40 stagger.
  - moveSpeed +15 % for 2 s.
- **Safety:** Implemented as a temporary `more` damage modifier, removed when the empowered action ends. It is not a proc, so there is no chaining.
- **Lore:** *"Walk where the dead walk, and they will not see you coming."*
- **Source:** World drop, area 3+. Eligible for the first-Legendary anchor.

**Girdle of the Drowned Monarch**
- **Base:** Plated Girdle (#40).
- **Tag:** universal. M2.
- **Power:**
  - +1 Ichor Flask charge.
  - Drinking grants Barrier equal to [25–40] % of the flask's heal for 6 s, and Fortify 2 s.
- **Safety:** Per drink. Barrier decays per the pipeline (10 %/s).
- **Lore:** *"The king drank the sea to save his city. Both were lost."*
- **Source:** The Drowned Monarch (×6), world drop, area 18+.

**Penitent's Coil**
- **Base:** Iron Band (#45).
- **Tag:** universal. M2.
- **Power:** Penance: every 8 s, the next hit you take is reduced by [40–60] % and grants 15 Rage (or 10 % max mana). If that hit would have dealt ≥ 20 % of your max life, the attacker is also Weakened for 4 s.
- **Safety:** ICD 8 s. Weaken is a status, not damage.
- **Lore:** *"Wear the coil, and every wound becomes a confession."*
- **Source:** World drop, area 1+. Eligible for the first-Legendary anchor.

### 8.2 Mythics (3)

Each Mythic has 4 fixed affix families at T1, has 0 Marks, and can be Rekindled once. Mythics are never required.

**Armour of the Last Martyr**
- **Base:** Covenant Plate (#29).
- **Tag:** build-defining. Ships in M2 (the M2 Mythic).
- **Power:**
  - *Martyrdom:* 30 % of damage you take is deferred as Martyrdom (cap 100 % max life) and bleeds into you over 5 s.
  - Your next ability consumes all Martyrdom. It deals **+1 % more damage per 1 % max life consumed** (max +100 %), and the consumed Martyrdom is never taken.
  - *Last Rite:* once per [120–90] s, lethal damage instead leaves you at 1 life with 2 s of invulnerability and full Martyrdom.
- **Safety:** The Martyrdom drain is unscaled `dot` at depth 1, so it never counts as damage taken for deferral. Last Rite uses the item's own cooldown.
- **Fixed affixes:** Hale, Iron-bound, of the Undying, Unbowed.
- **Lore:** *"She took every blow meant for the city, and kept them."*
- **Source:** Mythic drop, area 35+. ×3 from The Deathless King.

**Crown of the Forgotten God**
- **Base:** Ashen Diadem (#28).
- **Tag:** build-defining. M4.
- **Power:** *Spoken Name:* every 12 s (not affected by cooldownRecovery), your next ability is **Spoken**:
  - It ignores cooldown and cost.
  - Its area and range are doubled.
  - It deals **+[130–170] % more** damage.
  - Abilities that are not Spoken have +50 % longer cooldowns.
- **Safety:** The Spoken state is consumed at cast, so there is no recursion path. Spoken hits trigger other powers normally (depth 0).
- **Fixed affixes:** of Turning Hours, of the Keen Eye, Sweeping, of the Covenant.
- **Lore:** *"Its worshippers are gone. It will settle for you."*
- **Source:** Mythic drop, area 40+. ×3 from The Forgotten Gods (endgame).

**The Unwritten Second**
- **Base:** Covenant Band (#45).
- **Tag:** build-defining. M4.
- **Power:** Every [20–16] s, your next ability breaks time for one unwritten second:
  - Enemies within 12 u are frozen (stun) for 1.0 s; bosses for 0.5 s.
  - Damage you deal to frozen enemies is withheld, then lands as a single hit when time resumes, **+100 % more**.
- **Safety:** The released hit cannot crit again, counts as one hit at depth 1, and cannot trigger the Second.
- **Fixed affixes:** of the Flurry, of Slaughter, Dire, of the Restless.
- **Lore:** *"Between one heartbeat and the next, a second no one wrote down."*
- **Source:** Mythic drop, area 45+. ×3 in the Abyss, depth 20+.

### 8.3 Sets

Pieces drop at area 18+. Duplicate protection applies (GAME_BALANCE.md §8.4). Non-set routes to similar play: the Ashen Choir maps to Litany of the Anvil (Verse 2) plus The Last Bastion; the Hunter's Tithe maps to Requiem of the Second Step (Verse 9) plus Gravewalker's Treads.

**Vigil of the Ashen Choir** (3 pieces: Ashen Choir's Visor helm #25, Hauberk chest #29, Pavise shield #21). *Guard-and-riposte.*

| Bonus | Effect |
|---|---|
| 2 pc | While not attacking, you hold a frontal guard (`Guard`: half-angle 60°, −40 %). Guarded hits deal half poise damage |
| 3 pc | Damage absorbed by your guard stores Hymn: 1 stack per 2 % max life absorbed, max 20. Your next `slam` releases a shockwave (r 4) for 15 % weapon avg per stack (`proc`, depth 1). Guard reduction rises to −60 % |

Lore: *"They sang until the fire reached the choir loft. Then they sang louder."*

**The Hunter's Tithe** (4 pieces: Tithe-Taker's Grips gloves #36, Striders boots #39, Cincture belt #42, Signet ring #46). *Snare-kiting.*

| Bonus | Effect |
|---|---|
| 2 pc | +1 dodge charge |
| 3 pc | Dodging leaves a Tithe snare at your start point: roots enemies 1.5 s (slow 0.9). 1 active; ICD 2 s |
| 4 pc | Enemies rooted by a snare take +30 % damage from you. Killing one refunds 1 dodge charge (ICD 3 s) |

Lore: *"Every hunter owes the forest. The forest collects."*

---

## 9. Inventory, stash, journal

- **Inventory:** 40 slots, 1 slot per item (no shape puzzles). Auto-sort. Junk-marking salvages everything marked in one tap. The loot filter hides Commons and Magics below a chosen item level or base-tier threshold, but never hides a max-socket Common.
- **Shared stash:** account-wide, 6 tabs × 48 slots. Search by stat, tag or affix family. The wallet and glyph pouch do not use slots.
- **Discovery journal** (per account): bases seen, affix families with the best tier seen, glyphs, Verses (silhouettes until found), named items (silhouette plus source hint), bestiary and bosses. Rewards are cosmetic: banners, Forge visuals and a stash tab at 50 % completion. The journal never grants power.
- **Reliquary Echo** (endgame): any discovered named item can be re-forged as a fresh random-roll copy for Hunt Marks plus Tears. This is the deterministic route to a specific item (MASTER_DESIGN.md §8).

---

## 10. Milestone 2 overrides (written back from docs/M2_SPEC.md, 2026-11-28)

These rules were decided by the M2 spec because this document was silent or contradictory. They win for M2;
the numeric ones are checked against code by `tests/content-docparity.test.ts` from Increment 2.

### 10.1 Names (one list, fixed before content is authored; SPEC §3.10)

| Kind | Old name | M2 name | Reason |
|---|---|---|---|
| Affix 1 | Honed | **Whetted** | resembles a PoE mod tier |
| Affix 2 | Cruel | **Grave-forged** | D2/PoE prefix |
| Affix 3 | Jagged | **Sawtoothed** | D2 prefix |
| Affix 16 | Brutal | **Mauling** | D2 prefix |
| Affix 20 | Ruinous | **Dire** | clashes with Ruinous Leap |
| Affix 21 | Kingslayer's | **Crownbreaker's** | D2 runeword |
| Affix 39 | Sturdy | **Hale** | D2 prefix |
| Affix 44 | Hallowed | **Shriven** | clashes with the Hallowed rim (Enhance +10) |
| Affix 49 | of the Furnace | **of Cinderward** | PoE suffix tier |
| Affix 68 | of Fortune | **of Gleaning** | D2 magic-find suffix |
| Legendary | Oath of the Thunder God | **Oath of the Storm-Sworn** | echoes a D2 unique (lore unchanged) |
| Legendary | Heart of the Void | **The Listening Heart** (from its own lore) | echoes a D2 runeword (lore unchanged) |
| Base #17 (tier I) | Bone Wand | **Knucklebone Wand** | exact D2 base |
| Base #9 (tier I) | Flanged Mace | **Ridged Mace** | exact D2 base |

Generic historical nouns stay (Arbalest, Hatchet, Pavise, Buckler, Glaive, Circlet, Vambraces). Tier II/III names
are not displayed in M2 and are reviewed before M3. `tests/content-names.test.ts` enforces the bitmap-font
charset, a lead-maintained denylist (the old names above that resemble external games, plus well-known item and
rune names; the internal-clash rows Ruinous and Hallowed are renamed but not denylisted) and uniqueness.

### 10.2 Items and rolling

- **Implicits are derived, not stored:** `ItemInstance` keeps rolled values only (affixes, power rolls); implicits
  and drawbacks come from `BaseDef × baseTier`, so balance patches reach existing items.
- **Hand rules:** every item is equippable by the Revenant (class lean never restricts use). A two-hander (`w2`,
  `w2ranged`, `w2caster`) blocks the off-hand: equipping one moves the off-hand item to the bag, and a full bag
  refuses the equip with the reason. A one-hander allows a shield or focus (orb, quiver, lantern); no dual
  wielding. Ranged and caster weapons are swung by Grave Cleave as "haft" implements with their own numbers.
  Shields block passively through `blockChance` / `blockReduction`; the Revenant rig does not draw a shield in M2.
  The weapon slot is never empty (swap, never unequip or salvage the equipped weapon).
- **Slot drop weights:** weapon 16, offhand 6, helm 10, chest 10, gloves 9, boots 9, belt 8, amulet 8, ring 16.
  Within a slot: family `dropWeight` (1) × 1.5 for Revenant-lean families 1–4, 20, 21, 25, 29, × 0.5 for
  off-lean weapon categories (`w1caster`, `w2caster`, `w2ranged`).
- **WeaponFeel** (`arcDeg` is the cleave cone **half-angle**; the M1 greatsword is 75°):

| Families | reach | arcDeg (half-angle) | staggerMult | swing | hitstopMs | moveMult |
|---|---|---|---|---|---|---|
| 1 Greatsword (reference, = M1) | 2.3 | 75 | 1.00 | sweep | 0 | 0.25 |
| 2 Great Axe | 2.3 | 70 | 1.05 | sweep | 5 | 0.25 |
| 3 Maul | 2.1 | 65 | 1.00 | overhead | 15 | 0.20 |
| 4 Halberd | 2.7 | 60 | 1.00 | thrust | 0 | 0.25 |
| 5 Scythe | 2.4 | 110 (a 220° sweep) | 0.90 | sweep | 0 | 0.25 |
| 6 Glaive | 2.5 | 90 | 1.00 | spin | 0 | 0.45 |
| 7–10, 12, 13 one-handers | 1.9 | 60 | 1.00 | thrust (7), sweep (8, 10, 12, 13), overhead (9) | 0 | 0.35 |
| 11 Bone Knife | 1.7 | 50 | 1.00 | thrust | 0 | 0.40 |
| 14–18 ranged and caster ("haft") | 1.8 | 70 | 0.80 | sweep | 0 | 0.30 |

  Step 3 (Sundering Slam) uses radius `2.0 × reach / 2.3`, centred `1.2 × reach / 2.3` ahead; the AS drawbacks are
  already in the AS column and are not applied twice. Feel lands in M2 Increment 2.
- **Required level** = `max(base.reqLevel[tier − 1], itemLevel − 3, 1)`. Every M2 drop is base tier I.
- **Magic tier bias:** the highest unlocked tier gets × 2 weight for Magic items; a Magic never exceeds the
  item-level unlock (resolves "tier +1 bias (up to T1)" vs "tiers unlock at item level").
- **Range families:** families 3 (flat weapon damage) and 4–9 (added damage) roll one value v inside the tier
  (× slotMult, W2 × 1.6). Family 3 adds `round(v/2)` to weapon min and `v` to weapon max (local; "Adds 2–4 weapon
  damage"). Families 4–9 add `lerp(v/2, v, t) × skill coefficient` per attack hit, where t is the weapon roll's own
  fraction (no extra RNG draw; "Adds 3–7 fire damage to attacks").
- **Magic potency:** rolled value × 1.3, rounded to `step`; its tooltip range is the tier range × 1.3.
- **Default status magnitudes for Grave Cleave** (it has none of its own): Bleed 3 s at 20 %/s of the hit, Burn
  3 s at 15 %/s, Poison 3 s at 10 %/s per stack. A status chance draws `world.rng` only when it is > 0.
- **Caps:** `resourceCostReduction` ≤ 0.8; `potionCharges` 0–3 (whole charges, `potionMax = 3 + n`).
- **Powers** may have several cooldowns (`PowerSpec.cooldowns`: Reliquary Helm, Last Bastion); item-power cooldowns
  are kept per hero (keyed by item uid) and survive world swaps, unequip / re-equip and resume.
- **Affix count:** Common 0; Magic 1 (55 %) or 2 (45 %), ≤ 1 prefix and ≤ 1 suffix; Rare 4; **Legendary 2 random
  affixes** (not 2–3) and **0 sockets**, except The Listening Heart, whose Tin Locket base always has 1 socket (the
  base's defining property wins over the rarity rule); Mythic: its 4 fixed families and **1 socket**.
- **Sockets:** Common max with 55 %, else uniform 0…max−1; Magic uniform 0…max−1; Rare uniform 0…max(0, max−2).

### 10.3 Named items in M2 (owner question Q3, default yes)

- Every named item rolls on the **tier-I base of its family** (base stats at `i = clamp(ilvl, 1, 19)`), power,
  rolls, tag and lore unchanged; `designBaseTier` is kept for M3 Ascend.
- **Area gate** `minArea = clamp(round(0.6 × doc gate), 1, 15)`; all Legendaries are also gated by
  `legendaryMinArea` 4, ≥ 20 min of play and the Ossuary (GAME_BALANCE.md §8.2).
- **The Mythic** (Armour of the Last Martyr) is eligible at area ≥ 16 only; its fixed affixes roll at the highest
  tier unlocked by item level (T4 at ilvl ≥ 12), not T1. It is practically out of reach in M2 (≈ 7–12 h of
  Descent V play [est]) and the journal does not count it.
- Boss sources that do not exist in M2 are inert; the Vigil keeps The Last Bastion × 4.

### 10.4 Currencies, Forge, glyphs and Verses (§5–§7)

- **Secret reliquary chest:** 2 item rolls with a Magic floor (not 3 with a Rare floor).
- **Martyr's Tears:** 2 on the hero's **first Vigil kill only** (not per Descent); no M2 sink (wallet line "kept for
  rites not yet known").
- **Salvaging a sealed item destroys its glyphs** (the confirmation says "The sealed glyphs are lost"). Unseal is M3.
- **Glyph slot classes:** weapon slots → weapon; helm, chest, gloves, boots, belt and shield → armour; amulet, rings
  and foci → jewellery.
- **Glyph type weights** when a source drops a glyph: Vael 1.5, Kindre 1.5 (the Ashen Marches' signature glyphs),
  Morrah 1, Haemra 1, Anvar 1; × 2 for a glyph required by a Verse recorded in the journal. TF never changes them.
- **Essentials:** the first Common two-hander rolled on floor ≥ 2 of Descent I by a hero who owns no 2-socket iron
  two-hander is forced to iron (families 1–3) with 2 sockets (the §8.4 #6 "3 sockets" fits no M2 Verse).
- **Verse 2** "guarding or blocking" means **blocking** in M2 (the Revenant has no guard); **Verse 3** "any melee
  weapon" excludes the caster categories.
- Seal (Forge): Common or Magic; glyph set matches (order free); grain and category match; sockets = glyphs = 2;
  30 Ash + 2 Embers; two-press confirm "Sealing cannot be undone in this version".

### 10.5 Inventory, stash, journal (§9)

- **Loot filter as implemented:** Commons with `itemLevel < Settings.lootHideCommonBelow` and Magics with
  `itemLevel < Settings.lootHideMagicBelow` are hidden (no beam, label, gather or walk-over pickup); a max-socket
  Common is never hidden. Base-tier thresholds are inert in M2 (all tier I). The filter and its two Settings
  steppers ship together (Increment 1).
- **Journal completion denominator in M2 = 136:** 46 bases + 61 affix families (66 "of the Second Step" needs
  ilvl ≥ 24 and is shown as "arrives in a later build") + 5 glyphs + 4 Verses + 14 Legendaries + 6 bestiary entries;
  the Mythic is a bonus entry outside the count. The 7th stash tab at 50 % ships in M2 (Inc 4); **banners and Forge
  visuals are deferred to M3**.
- **Stash:** 6 tabs × 48, one grid visible at a time (thumb-column layout). A tester profile's stash is 1 tab.
