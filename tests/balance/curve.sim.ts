/**
 * `npm run sim` — the CURVE HARNESS (SPEC §5.3; GAME_BALANCE §7 "M2 rules"; M2_PLAN §4.3 C, §4.7 "Vigil TTK 80 ± 20 s").
 * Owner: stream C. Growth values (content/classes/revenant.ts LEVEL_GROWTH: +12 life, +2 armour, +1 poise per level)
 * are tuned by this harness only. The on-curve hero is tests/balance/curveHero.ts (level a + 1, best-of-12 real-roller
 * gear at item level a + 1; B's boss-data reads the same hero). Every part prints its table; the SPEC bands this harness
 * owns are asserted, the rest are reported:
 *  1. Growth bands (ASSERTED on `curveSheet`, the 7-seed median): a Grave Knight Overhead Cleave (56 × the area damage
 *     factor, hit-size armour) takes 25–45 % of on-curve life and an elite cleave (× 1.6) ≤ 75 %, at every Ossuary area
 *     2–16. The literal Toughness-scored hero ('estimator', curveHero.ts module doc) is printed beside it.
 *  2. The Vigil's attack shares at Descents I–V from the SPEC §6.12 base table [est] — REPORTED for B, whose
 *     tests/boss-data.test.ts recomputes them from the real boss data against `curveSheet`.
 *  3. Pack clears (ASSERTED ≥ 90 %): the skilled bot alone in every combat / elite room of generated floors 1–3 of each
 *     Descent, the on-curve hero of the room's area at full vitals, entering by its first door; a clear = the room's
 *     encounter cleared without dying within 180 s.
 *  4. Vigil TTK with growth (REPORTED; the target is B's `boss.sim`): a STAND-IN for the Vigil until B's boss def lands —
 *     the Grave Knight at the Vigil's area with the SPEC §6.12 stat changes (life × 10, armour × 1.5, poise × 3, frontal
 *     guard 60° / 50 %, rank 'boss') and the knight's own attacks (not the Vigil's table, no choir, no phases) — against
 *     the skilled bot with the on-curve hero, its life pinned (the measure is the damage budget and the uptime a guarding,
 *     swinging foe allows), and the pure-damage bounds against the same stand-in with its AI off (frontal: its guard faces
 *     the hero; flanked: facing away). The target (SPEC §6.12): 80 ± 20 s for the real fight.
 * Environment: CURVE_RUNS=3 (bot seeds per measure), CURVE_FLOOR_SEEDS=2 (generated floors per Descent and floor).
 * Hit-stop is skipped (a real-time pause in the game loop); every time is simulation time.
 */
import { describe, expect, it } from 'vitest';
import { roomProgress, startDungeonRoom } from '../../src/sim/dungeon/director';
import { chamberSeed } from '../../src/sim/dungeon/flow';
import { GEN_VERSION, generateFloor } from '../../src/sim/dungeon/generate';
import { roomMap } from '../../src/sim/dungeon/stamp';
import type { RoomStart } from '../../src/sim/dungeon/types';
import { createEnemy } from '../../src/sim/enemies/factory';
import { createHero } from '../../src/sim/hero/create';
import { SIM_DT, stepWorld } from '../../src/sim/step';
import { World, emptyMap } from '../../src/sim/world';
import { makeBot, withDungeonNav } from './bots';
import { CURVE_VIGIL, areaDamage, curveHero, curveSheet, lifeShare } from './curveHero';
import type { CurveScore } from './curveHero';
import { env } from './env';

const RUNS = Math.max(1, Number(env.CURVE_RUNS ?? 3) | 0);
const FLOOR_SEEDS = Math.max(1, Number(env.CURVE_FLOOR_SEEDS ?? 2) | 0);
const KNIGHT_CLEAVE = 56;
const ELITE_DAMAGE = 1.6;
const pct = (x: number): string => `${(100 * x).toFixed(1)} %`;
const deg = (d: number): number => (d * Math.PI) / 180;

describe('curve.sim (SPEC §5.3)', () => {
  it('1. growth bands: knight cleave 25–45 % and elite cleave ≤ 75 % of on-curve life at every Ossuary area', () => {
    const rows: string[] = ['| Area | Lv | Life | Armour | Fire res | Knight cleave | Elite cleave | (Toughness-scored: life / armour / fire / cleave / elite) |', '|---|---|---|---|---|---|---|---|'];
    const bad: string[] = [];
    for (let a = 2; a <= 16; a++) {
      const f = areaDamage(a);
      const s = curveSheet(a);
      const e = curveSheet(a, 'estimator' as CurveScore);
      const c = lifeShare(s, KNIGHT_CLEAVE * f), el = lifeShare(s, KNIGHT_CLEAVE * f * ELITE_DAMAGE);
      const ce = lifeShare(e, KNIGHT_CLEAVE * f), ele = lifeShare(e, KNIGHT_CLEAVE * f * ELITE_DAMAGE);
      rows.push(`| ${a} | ${s.level} | ${s.life.toFixed(0)} | ${s.armour.toFixed(0)} | ${pct(s.resFire)} | ${pct(c)} | ${pct(el)} | ${e.life.toFixed(0)} / ${e.armour.toFixed(0)} / ${pct(e.resFire)} / ${pct(ce)} / ${pct(ele)} |`);
      if (c < 0.25 || c > 0.45) bad.push(`area ${a}: cleave ${pct(c)}`);
      if (el > 0.75) bad.push(`area ${a}: elite cleave ${pct(el)}`);
    }
    console.log(`curve.sim 1 — on-curve hero (median of 7 gear seeds; default score 'physical'), GEN_VERSION ${GEN_VERSION}\n${rows.join('\n')}`);
    expect(bad).toEqual([]);
  });

  it('2. the Vigil\'s attack shares of on-curve life at Descents I–V (SPEC §6.12 base table [est]; reported for B\'s boss-data)', () => {
    // [name, base damage at area 1, type, class, burn total (6/s × 3 s, area-scaled), hits]
    const ATTACKS: [string, number, 'physical' | 'fire', 'light' | 'heavy' | 'ground', number, number][] = [
      ['Shield Bash', 18, 'physical', 'light', 0, 1], ['Overhead Cleave', 72, 'physical', 'heavy', 0, 1],
      ['Cleave chain (both hits)', 44, 'physical', 'heavy', 0, 2], ['Vigil Sweep', 52, 'physical', 'heavy', 0, 1],
      ['Ember Brand + Burn', 32, 'fire', 'heavy', 18, 1], ['Ember lane (per second)', 8, 'fire', 'ground', 0, 1],
      ['Choir husk claw', 12, 'physical', 'light', 0, 1],
    ];
    const head = ['| Attack |', ...CURVE_VIGIL.map((v) => ` D${v.descent} (a ${v.area}, Lv ${curveSheet(v.area).level}, life ${curveSheet(v.area).life.toFixed(0)}, armour ${curveSheet(v.area).armour.toFixed(0)}, fire ${pct(curveSheet(v.area).resFire)}) |`)].join('');
    const rows = [head, `|---|${CURVE_VIGIL.map(() => '---|').join('')}`];
    const out: string[] = [];
    for (const [name, base, type, cls, burn, hits] of ATTACKS) {
      const cells = CURVE_VIGIL.map((v) => {
        const s = curveSheet(v.area);
        const f = areaDamage(v.area);
        const share = hits * lifeShare(s, base * f, type) + (burn > 0 ? lifeShare(s, burn * f, 'fire') : 0);
        const ok = cls === 'light' ? share <= 0.2 : cls === 'ground' ? share <= 0.08 : share >= 0.25 && share <= 0.75;
        if (!ok) out.push(`${name} D${v.descent} ${pct(share)}`);
        return ` ${pct(share)}${ok ? '' : ' (out of band)'} |`;
      });
      rows.push(`| ${name} |${cells.join('')}`);
    }
    console.log(`curve.sim 2 — Vigil attack shares (SPEC §6.12 [est] bases × area damage; bands: light ≤ 20 %, heavy 25–75 %, ground ≤ 8 %/s)\n${rows.join('\n')}\nout of band: ${out.length ? out.join('; ') : 'none'}`);
  });

  it('3. the skilled bot clears a combat-room pack with ≥ 90 % success with the on-curve hero', () => {
    const rows: string[] = ['| Descent | Rooms | Cleared | Deaths | Mean clear s | Min life left |', '|---|---|---|---|---|---|'];
    let total = 0, cleared = 0;
    for (let d = 1; d <= 5; d++) {
      let n = 0, ok = 0, deaths = 0, secs = 0, minLife = 1;
      for (let fs = 1; fs <= FLOOR_SEEDS; fs++) {
        for (let fl = 1; fl <= 3; fl++) {
          const layout = generateFloor(0xc0ffee + fs * 977, d, fl);
          for (const room of layout.rooms) {
            if (!room.encounter || (room.role !== 'combat' && room.role !== 'elite')) continue;
            const seed = fs * 100 + fl * 10 + room.id;
            const h = curveHero(layout.areaLevel, 1 + (seed % 7));
            const map = roomMap(layout, room.id);
            const w = new World(map, chamberSeed(layout, room.id, 1, 0));
            const hero = createHero(w, { x: map.playerSpawn.x, y: map.playerSpawn.y }, { heroId: 'curve-hero', level: h.level, xp: 0, equipped: h.equipped, carry: null });
            const door = room.doors[0];
            const start: RoomStart = {
              layout, room, run: 1, fromDoor: door.id, arrival: 'door', presentation: 'chamber', areaLevel: layout.areaLevel, cleared: false,
              killedSpawns: [], chestsOpened: [], fontsUsed: [], secretRevealed: false, clearedRooms: [], urnPending: false, visit: 1,
            };
            startDungeonRoom(w, start);
            const bot = withDungeonNav(makeBot('skilled', seed), () => null, (ww) => roomProgress(ww)?.cleared ?? true);
            let low = 1;
            for (let k = 0; k < Math.round(180 / SIM_DT); k++) {
              stepWorld(w, bot.intent(w), SIM_DT);
              w.drainFx();
              w.hitstop = 0;
              if (hero.health) low = Math.min(low, hero.health.hp / hero.health.max);
              if (roomProgress(w)?.cleared || w.director.phase === 'defeat' || !hero.alive) break;
            }
            n++;
            const won = !!roomProgress(w)?.cleared && hero.alive && w.director.phase !== 'defeat';
            if (won) { ok++; secs += w.time; minLife = Math.min(minLife, low); } else deaths++;
          }
        }
      }
      total += n;
      cleared += ok;
      rows.push(`| ${d} | ${n} | ${ok} (${pct(ok / Math.max(1, n))}) | ${deaths} | ${(secs / Math.max(1, ok)).toFixed(1)} | ${pct(minLife)} |`);
    }
    console.log(`curve.sim 3 — skilled bot, combat / elite rooms, on-curve hero at full vitals (${FLOOR_SEEDS} floor seeds × 3 floors per Descent)\n${rows.join('\n')}\nall: ${cleared}/${total} (${pct(cleared / Math.max(1, total))})`);
    expect(cleared / Math.max(1, total)).toBeGreaterThanOrEqual(0.9);
  });

  it('4. Vigil TTK with growth (stand-in; reported — B\'s boss.sim owns the 80 ± 20 s target)', () => {
    const rows: string[] = ['| Descent | Area | Lv | Stand-in life | Armour | Skilled bot TTK (median, min–max) | Pure damage: frontal / flanked |', '|---|---|---|---|---|---|---|'];
    const median = (xs: number[]): number => { const s = [...xs].sort((x, y) => x - y); return s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2; };
    for (const v of CURVE_VIGIL) {
      const ttk: number[] = [];
      let life = 0, armour = 0;
      const pure = (facingAway: boolean, seed: number): number => fight(v.area, seed, false, facingAway).sec;
      for (let r = 1; r <= RUNS; r++) {
        const res = fight(v.area, r, true, false);
        life = res.life; armour = res.armour;
        ttk.push(res.sec);
      }
      const fin = ttk.filter(Number.isFinite);
      rows.push(`| ${v.descent} | ${v.area} | ${curveSheet(v.area).level} | ${life.toFixed(0)} | ${armour.toFixed(0)} | ${fin.length ? `${median(fin).toFixed(1)} s (${Math.min(...fin).toFixed(1)}–${Math.max(...fin).toFixed(1)})` : 'not killed in 300 s'}${fin.length < ttk.length ? ` (${ttk.length - fin.length} timed out)` : ''} | ${pure(false, 1).toFixed(1)} s / ${pure(true, 1).toFixed(1)} s |`);
    }
    console.log(`curve.sim 4 — Vigil TTK stand-in (knight attacks, Vigil life / armour / poise / guard; hero life pinned; ${RUNS} runs per Descent; target 80 ± 20 s for the real fight)\n${rows.join('\n')}`);
  });
});

/**
 * One fight against the Vigil stand-in (module doc, part 4): the on-curve hero of the Vigil's area (gear seed `seed`),
 * life pinned; `ai` = the knight's AI on (the skilled bot fights it), else the stand-in stands still, facing the hero
 * (frontal guard) or away. Returns seconds from the hero's first swing to the kill (Infinity after 300 s).
 */
function fight(area: number, seed: number, ai: boolean, facingAway: boolean): { sec: number; life: number; armour: number } {
  const h = curveHero(area, seed);
  const w = new World(emptyMap(34, 34), 4000 + seed);
  const hero = createHero(w, { x: 17, y: 24 }, { heroId: 'curve-hero', level: h.level, xp: 0, equipped: h.equipped, carry: null });
  const boss = createEnemy(w, 'grave_knight', { x: 17, y: 14 }, { spawnStyle: 'none', areaLevel: area, rank: 'boss', facing: facingAway ? -Math.PI / 2 : Math.PI / 2, announce: false });
  const src = 'curve.vigilStandIn';
  boss.stats!.addModifier({ stat: 'maxLife', kind: 'more', value: 9, source: src });
  boss.stats!.addModifier({ stat: 'armor', kind: 'more', value: 0.5, source: src });
  boss.stats!.addModifier({ stat: 'maxPoise', kind: 'more', value: 2, source: src });
  boss.health!.max = boss.health!.hp = boss.stats!.get('maxLife');
  if (boss.poise) boss.poise.max = boss.poise.current = boss.stats!.get('maxPoise');
  boss.guard = { halfAngle: deg(60), reduction: 0.5, active: true };
  if (!ai) boss.ai = undefined;
  let first = -1, deathAt = -1;
  w.events.on('attackStarted', (ev) => { if (ev.source === hero && first < 0) first = w.time; });
  w.events.on('killed', (ev) => { if (ev.target === boss) deathAt = w.time; });
  const bot = makeBot('skilled', seed);
  for (let k = 0; k < Math.round(300 / SIM_DT) && deathAt < 0; k++) {
    if (hero.health) hero.health.hp = hero.health.max;
    stepWorld(w, bot.intent(w), SIM_DT);
    w.drainFx();
    w.hitstop = 0;
  }
  return { sec: deathAt >= 0 ? deathAt - Math.max(0, first) : Infinity, life: boss.health!.max, armour: boss.stats!.get('armor') };
}
