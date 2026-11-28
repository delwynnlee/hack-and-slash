# Hollow Covenant — Master Design

The design bible. Companion documents:
- GAME_BALANCE.md: numbers.
- ITEM_DESIGN.md: loot.
- ART_DIRECTION.md: look.
- ROADMAP.md: delivery.
- TEST_PLAN.md: verification.

The M1 combat spec (`docs/M1_COMBAT_SPEC.md`) is authoritative for everything it covers.

---

## 1. Vision

A premium, single-player, iPhone-first isometric action RPG.
- Dark, heavy, terse.
- Each fight is a readable duel that scales into a massacre, and each drop might change how you play.
- About 30 hours of meaningful progression: a 12–15 h campaign and 15–20 h of endgame, to level 60.
- Philosophically inspired by Diablo II's loot-driven descent. No copied names, assets, systems or runewords.
- No monetisation, no dailies, no online requirement.

### Pillars

| # | Pillar | Means | Test |
|---|---|---|---|
| 1 | **Weight you can read** | Telegraphed enemies, honest i-frames, hit-stop, poise, armour that rewards size | A new player names the attack that killed them |
| 2 | **Loot that changes how you play** | Non-linear rarity, Legendary powers that alter decisions, Verses on Commons | Players argue about a Rare vs a Legendary |
| 3 | **A world that whispers** | Lore in item lines, tablets and architecture; no exposition dumps | Players can retell the Covenant after one region |
| 4 | **Respect for time** | 5-minute sessions are complete; instant resume; no FOMO | A 5-minute session ends with progress |
| 5 | **Built for the hand** | One-thumb movement, two-thumb combat, readable at 6.1", 60 fps without heat | 30 minutes on an iPhone without discomfort or throttling |

## 2. Five emotional experiences

| Experience | Moment | Levers | Playtest signal |
|---|---|---|---|
| **Dread** | Entering an unlit room; a bell tolls somewhere | Darkness pass, sparse light, region soundscape, enemies rising from the ground | Players slow down at thresholds |
| **Mastery** | Dodging through a cleave and punishing the recovery | Telegraphs ≥ 0.45 s, exact i-frames, guard/stagger windows | Fewer flasks used per wave over a session |
| **Anticipation** | A veiled ember beam in the dark | Beam colours, the reveal ceremony, Ruined relics | Players detour for beams; audible reactions |
| **Discovery** | A Verse works for the first time; a secret wall opens | Lore tablets, journal silhouettes, region secrets | Players experiment at the Forge unprompted |
| **Triumph** | A boss falls in a final slam | Boss phases, hit-stop, the death cinematic, first-kill guarantees | Players replay the boss voluntarily |

## 3. Core loop

| Scale | Loop |
|---|---|
| Moment (2–10 s) | Read telegraph → dodge/guard-break → punish → collect Rage → spend |
| Encounter (1–3 min) | Clear a room's packs → elite → chest → loot decision |
| Session (5–60 min) | Dungeon or contract → boss → Forge (salvage, enhance, socket) → re-equip |
| Arc (hours) | Region → boss → new mechanics and glyph depth → build pivot (Legendary/Verse) → endgame chase |

## 4. World and lore

> When plague emptied the cities, the last kings did what kings do. They made a covenant. Iron and the bones of saints were sunk beneath the oldest throne, and Death was bound inside. Nothing died after that. Not the old, not the wounded, not the plague-eaten. The souls that should have passed were spent as the seal's mortar. Their bodies walked on, emptied. These were the Hollows.
>
> Three centuries of deathlessness rotted the world. Now the seal is cracking, and Death leaks back in drops: a bell that tolls without a ringer, a sea that will not give up its dead, saints that are no longer sure of anything.
>
> You are a Hollow who woke at a broken shrine. You remember nothing but a debt. Below every road lies the Throne Beneath, and there you must choose: mend the Covenant, or end it.

**Tone rules**
- Lines of 20 words or fewer.
- No named exposition characters.
- Truth is told by objects, places and enemies.
- No jokes.
- Mercy is rare and therefore loud.

**Factions**
- **The Covenant Church**, keepers of the seal, now fanatical (cultists, choirs, penitents).
- **The Deathless Court**, kings who never died.
- **The Hollowed**, the emptied.
- **The Old Saints**, broken martyrs whose relics are the glyphs.

## 5. Regions

The six regions span about 14 h with area levels 1–45. Palettes give the key hexes; the full spec is in ART_DIRECTION.md §4. There are 40 enemy archetypes in all (M1 already implements 5) and 12 bosses (6 region bosses, 6 mini-bosses).

### 5.1 The Ashen Marches (area 1–16, 0:00–1:50)

| Aspect | Design |
|---|---|
| Place | Burned farmland, gibbets, ash-drifts, the Ossuary of the Vigil beneath a ruined chapel |
| Palette | Soot `#1C1A1B`, ember `#FF7A2A`, ash grey `#5C5450`, rust `#6B3A22` |
| Enemies (7) | Husk, Grave Knight, Ash Cultist, Gorehound, Bone Caller (M1); **Cinder Wretch** (crawler that bursts into a fire ring r 1.6 on death, 0.6 s telegraph); **Gibbet Hanged** (drops from gallows behind the player, grab 0.8 s wind-up) |
| Hazards | Smouldering ash-pits (burn), collapsing pyres |
| Secrets | Ash-covered trapdoors (reveal with a slam), the Charred Psalter (lore tablet → Verse of Cinders) |
| Bosses | Mini-boss **The Ashen Vigil**: an elite Grave Knight captain with a choir of husks; a phase at 50 % rekindles the braziers. Boss **The Widow of Ash**: veiled pyre-priestess who walks through her own firestorms, reigniting the arena floor in rotating sectors |
| Soundscape | Wind over ash, distant crackle, single drum heartbeats (`amb_wind`, `amb_crackle`, `amb_drum`) |
| Signature loot | The Last Bastion (Vigil), The Sanguine Pact and Pyre-Penitent's Grasp (Widow), Kindre and Vael glyphs |

**As M2 builds it** (docs/M2_SPEC.md §6; the Vigil arrives in M2 Increment 3): the Ossuary of the Vigil is entered from
the Chapel in five Descents (area 2–16); each expedition is 3 generated floors of 12–13 rooms (≈ 5 minutes each,
exactly one trapdoor secret per floor) and ends at **The Ashen Vigil**, in a 2 × 2 chamber behind an antechamber:
phase 1 (Shield Bash, Overhead Cleave, Vigil Sweep, a choir of husks from three alcoves), a breather at 50 % (three
bell tolls, the six braziers rekindle, "The Vigil rekindles"), phase 2 (+15 % speed, a two-hit Cleave chain, ember
lanes between opposite braziers, Ember Brand). Every heavy is telegraphed and none starts off-screen; dying resumes
at the start of the current phase. The M1 laboratory's wave 10 was renamed **The Last Watch** so the boss owns the name.

### 5.2 The Weeping Cathedral (area 16–25, 1:50–4:00)

| Aspect | Design |
|---|---|
| Place | A cathedral that weeps salt-tears from its stained glass; bell towers; flooded crypts |
| Palette | Cold stone `#4B4D52`, glass crimson `#B23A30`, candle gold `#F0CF78`, tear white `#E8E2D0` |
| Enemies (7) | **Choir Wraith** (scream cone, Weaken); **Penitent Flagellant** (whips itself, enrages when hurt); **Glass Sentinel** (shatters into 6 shard projectiles); **Weeping Nun** (blinks, leaves slowing tear pools); **Candle-Bearer** (carries a light; on death the room darkens); **Bell Acolyte** (rings a stun pulse, r 3, 1.0 s telegraph); **Rookery Gargoyle** (stone-skinned until it attacks) |
| Hazards | Falling glass (circle telegraphs), bell tolls that Shock everyone, the player included |
| Secrets | Silent bell chambers (ring 3 bells in order), confessional reliquaries |
| Bosses | Mini-boss **The Choirless**: three singers sharing one life bar, each stagger silencing one voice. Boss **The Bellkeeper**: a giant chained to a great bell. Swings it as a flail; tolls create expanding shockwave rings you must dodge *through* |
| Soundscape | Distant choir, dripping, the bell (`amb_bell`), reverberant footsteps |
| Signature loot | Toll of the Last Vespers, Oath of the Storm-Sworn (Bellkeeper), first Set anchor, Toloth and Shen glyphs |

### 5.3 The Drowned Kingdom (area 25–31, 4:00–6:30)

| Aspect | Design |
|---|---|
| Place | A sunken capital: tilted streets, tide-flooded throne halls, coral-crusted knights |
| Palette | Deep teal `#1E3A3E`, brine green `#3F6B5A`, pearl `#D8E4DC`, rust-bronze `#7A4E2A` |
| Enemies (7) | **Drowned Courtier** (chain pull, 2.5 u); **Brine Lurker** (submerged ambusher, shows as ripples); **Lantern Eel** (lure light, lightning discharge); **Barnacle Knight** (shell regenerates armour unless staggered); **Tide Hag** (summons push-waves); **Salt Husk** (swarmer variant, slows on hit); **Bloated Drowner** (bursts into a slowing pool) |
| Hazards | Rising and falling water (−20 % move in deep tiles), undertow currents |
| Secrets | Air-pocket vaults on timed tides, drowned treasury (Ruined relics) |
| Bosses | Mini-boss **The Tidewife**: drains the arena then floods it in sectors. Boss **The Drowned Monarch**: a king who drank the sea. The arena tilts; he vomits brine waves and raises his drowned court |
| Soundscape | Underwater muffling, groaning hulls, slow tidal swells |
| Signature loot | Girdle of the Drowned Monarch, The King's Betrayal, Lirre and Hrime glyphs |

### 5.4 The Iron Sepulchre (area 31–36, 6:30–9:00)

| Aspect | Design |
|---|---|
| Place | A vertical tomb-foundry where the Covenant's iron was cast; chains, furnaces, reliquary engines |
| Palette | Iron `#25232A`, furnace orange `#FF6A20`, verdigris `#4FAE6A` (accent), soot `#0D0C0D` |
| Enemies (7) | **Reliquary Golem** (bone-and-iron construct, slow heavy slams, high poise); **Nail Penitent** (fans of nails); **Sepulchre Warden** (paired shield wall, guard 90°); **Chainwraith** (tethers to the player, damage if stretched); **Furnace Thrall** (leaves burning coals); **Cage-Bearer** (traps the player for 1.5 s unless dodged); **Rust Mite** (swarm, armour shred −5 % per stack) |
| Hazards | Crushers on cycles, molten channels, chain lifts |
| Secrets | Hidden forge-sigils that unlock Ascend Base early, the Saint's ledger (lore) |
| Bosses | Mini-boss **The Nailwright**: builds nail turrets you must break. Boss **The Iron Saint**: a saint encased in a walking reliquary; phases strip the armour, from guard-everything to frantic flesh |
| Soundscape | Hammer rhythms, bellows, chains, low metallic drones (`amb_drone`) |
| Signature loot | Faultline, Reliquary Helm of the Iron Saint, Anvar and Ossuar glyphs, Mythics become eligible (area 35) |

### 5.5 The Forest of Broken Saints (area 36–41, 9:00–11:40)

| Aspect | Design |
|---|---|
| Place | A forest grown through fallen saint-statues; relic-hung branches; moth-light |
| Palette | Moss black-green `#1C2A20`, bark `#3D2A26`, moth-light `#E8E0A8`, sap amber `#C8862A` |
| Enemies (6) | **Antlered Penitent** (charger with a branching line telegraph); **Thorn Saint** (rooted turret, thorn volleys); **Hollow Pilgrim** (swarming, prays to heal others); **Moth-Priest** (spore clouds, poison); **Bark-Knight** (regenerates near trees, fire stops it); **Reliquary Wolf** (pack hunter, flanks) |
| Hazards | Spore fog (vision radius −40 %), root snares |
| Secrets | Statues that turn to face you (follow their gaze), the Hunter's shrine (Set lore) |
| Bosses | Mini-boss **The Antlered Abbot**: summons root walls that reshape the arena. Boss **The Unbroken Saint**: the one saint who never doubted; light beams sweep the arena, and moving through shadow is safety |
| Soundscape | Moth wings, creaking wood, whispered litanies |
| Signature loot | The Hunter's Tithe set, Mantle of the Ceaseless Gale, Ninefold Hunger, Ordu glyph |

### 5.6 The Throne Beneath (area 41–45, 11:40–14:00)

| Aspect | Design |
|---|---|
| Place | The seal itself: a cathedral built downward around Death's prison; architecture that breathes |
| Palette | Void black `#0C0B0F`, bone `#CFC4A8`, seal-gold `#A9802F`, death-light `#9FE0C8` |
| Enemies (6) | **Deathless Guard** (revives once unless killed by overkill or void); **Covenant Scribe** (writes ground sigils that explode after 1.2 s); **Ossified Giant** (huge, slow, attack tokens ×2); **Black Choir** (group casters; killing one weakens the rest); **Hollow Echo** (mimics your last ability at 50 % strength); **Grave Herald** (buffs elites, announces them) |
| Hazards | Seal fractures (void damage zones that grow), gravity-shifted floors |
| Secrets | The kings' sarcophagi (one per Deathless King phase), the unwritten page (Mythic lore) |
| Bosses | Mini-boss **The Usher of Hollows**: teleports the player between mirrored rooms. Boss **The Deathless King**: three phases (king, corpse, covenant), each unlocking one of the region's mechanics. The ending choice follows |
| Soundscape | Heartbeat under the floor, reversed choirs, silence used as a weapon |
| Signature loot | The Listening Heart, Armour of the Last Martyr (×3), Nihl, Tollan and Aureth glyphs |

## 6. Classes

### Shared rules
- Loadout: 1 primary + 3 ability slots (the `PlayerState.slots` contract). An ultimate slot is planned for M4 (contract request).
- Every ability has 3 **Transformations**. One can be active per ability, and swapping is free outside combat. Options unlock at Lv 8, 20 and 32 (one, two, three).
- Passives: 20 per class. 16 normal passives have 5 ranks and 4 keystones have 1 rank, so 84 points exist. The player earns 65 (59 from levels and 6 from relic shrines), which forces real choices. Respec costs Grave Ash only.

### 6.1 Revenant — melee, Rage, armour, life (fully specified)

M1 abilities use the exact spec numbers. New abilities are proposals for M4 and still need harness validation.

*M2 note (docs/M2_SPEC.md §5.4):* in M2 the hero has Grave Cleave, Ruinous Leap, Reaping Gale and Earthsplitter from
Lv 1 — the owner uses all four in every lab run, so gating them would make his first M2 sessions a downgrade. The
unlock levels below apply from M3, when passives and the campaign awakening exist.

| # | Active (unlock Lv) | Aim / cost / CD | Base effect | Transformations (a / b / c) |
|---|---|---|---|---|
| 1 | **Grave Cleave** (1) | primary | M1 3-step combo (×1.00 / ×1.05 / ×1.80) | **Executioner's Arc**: step 3 becomes a 360° whirl r 2.4 ×1.6, +25 % damageVsStaggered. **Bloodletting Chain**: steps 1–2 Bleed 25 % (3 s, 20 %/s). **Iron Momentum**: each full combo without taking a hit gives +4 % AS (5 stacks, 3 s) |
| 2 | **Ruinous Leap** (1) | location 7, CD 7 s | M1 leap: r 2.6, ×2.2, +20 Rage | **Cratermaker**: r +1.0, crater slows 40 % for 3 s. **Twin Descent**: 2 charges, ×1.6 each. **Ashen Wake**: the flight path ignites, ×0.8 fire under the arc |
| 3 | **Reaping Gale** (3) | channel, 18 Rage/s | M1 spin: ×0.55 per 0.25 s, Bleed 35 % | **Bloodstorm**: Bleed applies 2 stacks; drain 22/s. **Iron Cyclone**: moveMult 1.0, pulls 0.5 u per tick. **Final Revolution**: release fires a shockwave of ×1.0 per second channelled (max ×3) |
| 4 | **Earthsplitter** (5) | direction 8, 35 Rage, CD 9 s | M1 fissure: ×2.6, ignoreGuard, Vulnerable | **Fault Cascade**: 3 lines at ±25°, ×1.4 each, no Vulnerable. **Sundered Ground**: broken ground for 4 s, Vulnerable +30 %, slow 30 %. **Rift of Graves**: 3 bone spikes erupt 0.6 s later, ×1.0 each |
| 5 | **Covenant Roar** (8) | none, +30 Rage, CD 14 s | Fortify 4 s; enemies within 6 u are Weakened for 4 s and taunted | **Battle Hymn**: +20 % AS for 6 s instead of Fortify. **Grave Dread**: non-bosses flee for 1.5 s. **Defiant Oath**: Barrier of 15 % max life |
| 6 | **Chain Reaver** (11) | direction 7, 20 Rage, CD 8 s | Hook pulls the first enemy to you: ×1.4, stagger 40 | **Dragline**: pulls every enemy in the line. **Anchor**: pulls *you* to heavy enemies (mass ≥ 3). **Rending Hook**: 3 Bleed stacks |
| 7 | **Bastion Charge** (14) | direction 6, CD 10 s | superArmor shoulder charge: ×1.5, knock 9; enemies carried into walls are stunned 1.5 s | **Juggernaut**: 9 u, ×1.2, unstoppable. **Breaker's Bash**: stagger 60 on every hit. **Crushing Wall**: wall stun 2 s and ×2.0 |
| 8 | **Sanguine Brand** (17) | target, 25 Rage, CD 12 s | Brand 8 s: your hits on it heal 3 % of damage; on its death it explodes for ×2.0 blood, r 3 | **Contagion**: the brand jumps on death (max 3). **Blood Tithe**: heal 6 %, costs 5 % life. **Martyr's Mark**: the branded enemy deals −30 % damage |
| 9 | **Hurled Ruin** (20) | direction 10, CD 6 s | Throws a spectral copy of the weapon: ×1.6, pierces | **Returning Ruin**: comes back for another ×1.6. **Rain of Blades**: splits into 5 × ×0.6. **Pinning Throw**: roots the first enemy for 2 s |
| 10 | **Sepulchre Ward** (24) | none, 30 Rage, CD 18 s | Barrier of 25 % max life for 5 s; +30 % maxPoise while it holds | **Ossuary Shell**: melee attackers take 30 % of their hit. **Tomb Shield**: 40 % barrier, rooted 1 s. **Grave Pulse**: when the barrier breaks, a nova ×1.5, r 3 |
| 11 | **Executioner's Verdict** (28) | target, 40 Rage, CD 10 s | Overhead ×3.0; ×6.0 vs staggered or < 25 % life targets; kills refund 50 % of the CD | **Headsman**: hits r 1.5 around the target. **Final Judgement**: guaranteed crit vs staggered. **Verdict Chain**: a kill leaps to an enemy within 5 u (×1.5) |
| 12 | **Doom of the Covenant** (34, ultimate) | none, 100 Rage, CD 60 s | Avatar for 8 s: +30 % size, superArmor, cleaves emit shockwaves ×0.5; ends with a slam ×5.0, r 5 | **Unending Doom**: kills +0.5 s (max +6 s). **Last Covenant**: heals 30 % on end. **Cataclysm**: ends with 3 slams ×2.5 |

**Revenant passives.** Ranks ×5 unless marked K (keystone).

| # | Passive | Per rank | # | Passive | Per rank |
|---|---|---|---|---|---|
| 1 | Thick Hide | maxLife +4 % | 11 | Grave Patience | cooldownRecovery +3 % |
| 2 | Tempered Plate | armour +8 % | 12 | Hemorrhage | Bleed magnitude +6 % |
| 3 | Unyielding | maxPoise +6 | 13 | Second Wind | potionEffect +6 % |
| 4 | Bloodthirst | lifeOnHit +1 | 14 | Relentless | dodgeRecharge −4 % |
| 5 | Seething | rageOnHit +0.4 | 15 | Wrathborn | Wrath cap +2 %/+2 % (to +30 %) |
| 6 | Heavy Hands | staggerPower +5 % | 16 | Pain Feeds Rage | Rage from life lost +20 % |
| 7 | Brutality | meleeDamage +5 % | 17 | K **Unbroken Vow** | Cannot be staggered above 50 Rage; Rage decays 50 % faster |
| 8 | Headsman's Eye | damageVsStaggered +6 % | 18 | K **Bloodsworn** | 3 % lifeSteal on all hits; lifeRegen disabled |
| 9 | Sweeping Blows | areaOfEffect +3 % | 19 | K **Colossus** | staggerPower and knockback +40 %, area +20 %; AS −10 % |
| 10 | Battle Rhythm | attackSpeed +2 % | 20 | K **Wrath Unending** | Rage never decays; Wrath grants +3 % damage per 10 Rage (max +30 %) and no attack speed |

### 6.2 Arcanist — elemental caster, Mana (outline, M4)

| Actives | |
|---|---|
| **Fireball** (primary) | → **Meteoric Impact** (falls after 0.6 s, ×2.4, r 2.5) / **Fragmentation** (6 embers ×0.4) / **Living Flame** (homing flame orbiting for 4 s) |
| **Frost Lance** (primary) | → Shatterpoint / Rime Line / Splintering Cold |
| Others | **Forked Storm** (bouncing lightning) · **Ember Wall** · **Glacial Prison** · **Thunder Censure** (shocking field) · **Phase Step** (blink) · **Arc Nova** · **Elemental Familiar** · **Mana Ward** · **Prism Lance** (beam, channel) · **Cataclysm** (ultimate) |

Passive themes:
- Elemental attunement chains (fire → cold → lightning bonuses).
- Mana flow.
- Glass-cannon defences: Mana Ward and Phase Step resets.
- Keystones: *Overload*, *Pure Element*, *Mana Is Life*, *Twin Casting*.

### 6.3 Nightstalker — precision, traps, poison, Focus (outline, M4)

| Actives | |
|---|---|
| **Twin Fang** (primary, daggers) | → Viper Strike / Hamstring / Phantom Pair |
| **Pinning Shot** (primary, bow) | → Through-and-Through / Barbed / Heartseeker |
| Others | **Venom Fan** · **Umbral Step** (teleport behind target) · **Iron Thistle Trap** · **Garrotte Wire** (tripwire) · **Whetted Storm** (blade flurry) · **Smoke Veil** · **Hunter's Sigil** (mark) · **Viper's Volley** · **Hunter's Snare** · **Night Harvest** (ultimate) |

Passive themes:
- Back-attacks.
- Poison stacks (up to 10, per the status contract).
- Trap arming.
- Evasion through dodge.
- Keystones: *Patient Death*, *One Clean Cut*, *Toxin Bloom*, *Ghost Walk*.

### 6.4 Gravebinder — summons, curses, Essence from corpses (outline, M4)

| Actives | |
|---|---|
| **Bone Lash** (primary) | → Marrow Whip / Splinter Lash / Soul Siphon |
| **Raise Husks** | → Hollow Legion / Burning Dead / Gravewardens |
| Others | **Ossuary Colossus** · **Wither** (curse) · **Dread** (curse) · **Pyre of the Fallen** (corpse detonation) · **Ossuary Lance** · **Spectral Choir** · **Soul Lantern** · **Rally the Dead** · **Wraith Swarm** · **Grand Exhumation** (ultimate) |

Passive themes:
- Summon count and quality.
- Curse potency and spread.
- Corpse economy.
- Keystones: *Lone Thrall*, *Plague of Curses*, *Death Is Patient*, *Shared Flesh*.

## 7. Campaign, hour by hour (Lv 1 → 45, about 14 h)

| Time | Region / beat | Lv | Loot and system beats |
|---|---|---|---|
| 0:00–0:15 | Awakening at the broken shrine; tutorial fights (M1 lab enemies) | 1–3 | Movement, combo, dodge, flask; first Magic |
| 0:15–1:00 | **Ossuary of the Vigil** (3 procedural floors; the M2 dungeon) → mini-boss The Ashen Vigil | 3–12 | First interesting Rare (P50 20 min), first Legendary (P50 54 min), inventory, Forge salvage/enhance |
| 1:00–1:50 | Open Marches: burned villages, secrets → boss The Widow of Ash | 12–17 | Sockets and Vael/Kindre glyphs; first Verse tablet |
| 1:50–2:50 | Cathedral nave and bell towers | 17–21 | Set drops begin (area 18); Bore |
| 2:50–4:00 | Flooded crypts → mini-boss The Choirless → boss The Bellkeeper | 21–26 | Set anchor; Transformations tier 2 (Lv 20) |
| 4:00–5:20 | Drowned streets, tide puzzles | 26–29 | Ascend Base I→II at the Forge (Lv 20+); Sepulchre Ward (Lv 24) |
| 5:20–6:30 | Throne halls → mini-boss The Tidewife → boss The Drowned Monarch | 29–32 | Executioner's Verdict (Lv 28); Restoration (Ruined relics) |
| 6:30–9:00 | Iron Sepulchre ascent → mini-boss The Nailwright → boss The Iron Saint | 32–37 | Mythic eligibility (area 35); Transformations tier 3 (Lv 32) |
| 9:00–11:40 | Forest of Broken Saints → mini-boss The Antlered Abbot → boss The Unbroken Saint | 37–42 | Hunter's Tithe set; Ascendant-scale power |
| 11:40–14:00 | The Throne Beneath → mini-boss The Usher of Hollows → boss The Deathless King → the choice | 42–45 | Ascend Base III (Lv 40); endgame unlocks |

**Pacing rules**
- Every 20–30 minutes: a new enemy mechanic, a boss, or a system unlock.
- No region is longer than 2.7 h.
- Each boss has a first-kill guaranteed Rare-or-better.
- The ending choice changes the endgame's framing only:
  - **Mend** keeps the Abyss as "the prison below".
  - **End** reframes it as "Death's road".
- Loot and power are identical either way.

## 8. Endgame (Lv 45 → 60 and beyond, 15–20 h)

| System | What it is | Session fit | Rewards / chase |
|---|---|---|---|
| **The Abyss** | Endless descent of procedural floors below the Throne. Depth 1–100; each depth adds +4 % enemy life/damage beyond area 60. Checkpoints every 5 depths. No timers | 5–30 min | Abyssal quality (higher T1 roll odds), The Unwritten Second (depth 20+), personal-best depth |
| **Nightmare Contracts** | Contract items: a region dungeon plus 1–4 Nightmare clauses (e.g. *Ironclad elites*, *Burning ground*, *No flask refill*). Each clause gives +TF/+XP. Clear to earn new Contracts | 10–20 min | Targeted region loot, Relic Keys |
| **The Forgotten Gods** | Four pinnacle bosses summoned with Relic Keys, three difficulties each: **Vhorr, Who Was Hunger**; **The Saint of Unlit Candles**; **Mother Tide-Below**; **The Nameless Judge** | 10–20 min | Crown of the Forgotten God and god-specific Legendaries (M6) |
| **The Reliquary** | The discovery journal as a hall: found named items on altars, glyph and Verse collections | Any | **Reliquary Echo**: re-forge any discovered named item (fresh rolls) for Hunt Marks + Tears. Cosmetics |
| **The Eternal Forge** | Endgame crafting: Ascend III, Rekindle, **Exalt** (raise one affix to its T1 floor, 3 Tears, once per item) | 2–10 min | Item perfection with hard limits (Marks) |
| **The Hunt** | Bounty board: choose a target (named item, slot, base, glyph). The next 3 runs give that target ×5 weight; completion grants Hunt Marks | 15–45 min | The deterministic chase for specific items (GAME_BALANCE.md §8.6) |

There are no seasons, no ladders, no rotating vendors and no daily bounties. Everything available today is available tomorrow.

## 9. Session design

| Length | Shape | Guarantees |
|---|---|---|
| 5 min | Two Abyss floors, or one dungeon floor, or a Forge visit | Autosave after every room; resume to the same room within 2 s; at least one meaningful drop roll (elite or chest) |
| 15 min | One Contract, or a campaign chapter | A boss or elite cluster, a Forge decision |
| 30 min | A region segment, or an Abyss push of 5 depths | A checkpoint, a likely Rare upgrade |
| 60 min | A Forgotten God attempt plus crafting, or a campaign region | A Legendary-category roll window (P50 0.86 h in campaign) |

**Interruption rules**
- `pagehide` or `visibilitychange` saves and pauses immediately.
- Boss fights resume at the phase start, never at full reset.
- A phone call never costs progress.

**M2 session shapes as built** (docs/M2_SPEC.md §1.2; all times are played time — menus, inventory, Chapel and pause
excluded):

| Length | M2 shape | Guarantees |
|---|---|---|
| 2 min | Courtyard Spoils packs 1–3, or one Ossuary chamber or two | ≥ 1 item drop and an equippable upgrade (the opening urn: a Magic for an empty or Common slot in the hero's first 5 runs); everything saved at every clear |
| 5 min | One Ossuary floor (P50 ≤ 5:00, P90 ≤ 6:30) | Autosave after every room; resume to the same chamber within 2 s; ≥ 1 elite and ≥ 1 chest; an item / Forge decision candidate on ≥ 80 % of floors |
| 15 min | Floors 1–2, then Rest at the Chapel → Forge | ≥ 2 elites; the Chapel opens with the Forge highlighted (Salvage is always available) |
| 20 min | One expedition: 3 floors + The Ashen Vigil (from Increment 3) | A boss, a Forge decision, a likely Rare upgrade |
| 30 min | An expedition + Forge + the start of the next | A checkpoint at every room clear; P(an interesting Rare by 30 min) ≥ 0.8 |
| 60 min | About 3.5 expeditions | A Legendary-category window (first Legendary P50 ≈ 52 min [est]) |

**M2 death rules** (docs/M2_SPEC.md §5.6): in the Ossuary the hero rises at the floor's entry chamber with full life
and flasks; cleared rooms stay cleared; in the room of death the spawns killed before the death stay dead and only the
living re-arm (so a death never buys a fresh roll); ground items stay; nothing picked up and no XP is lost. At the
Vigil the fight resumes at the start of the current phase. In Courtyard Spoils a death ends the run (items and XP kept).

## 10. What we avoid

- Monetisation of any kind: no shop, currency packs, battle pass, ads or energy timers.
- Daily or weekly chores, login rewards, limited-time events, FOMO.
- Online requirements, trading economies, leaderboards that shame.
- Mandatory items: no content is tuned around owning a Set or Mythic.
- Inventory Tetris, identify scrolls, durability repair costs, town-portal chores.
- Vague tooltips. Every number is visible.
- Loot explosions of trash. Commons are few and meaningful; there is a filter.
- Unreadable combat: no untelegraphed heavy hits, no off-screen one-shots, no screen-filling particles over telegraphs.
- Copying Diablo II (or any game's) names, assets, rune names, runeword mechanics or item names. Verses are original: unordered, grain-gated, sealable, and they keep Magic affixes.
- Battery abuse: frame-rate cap options, no uncapped effects, effects budgets (low/medium/high).
