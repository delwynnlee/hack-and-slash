/**
 * Preview scene `?scene=vigil` (dev only; SPEC §6.12, §7.6–7.7, §3.8; M2_PLAN §4.3 D). Owner: stream D.
 *
 * The Vigil arena chamber (`roomMap` of the authored Vigil floor, `vigilFallbackLayout`, room role 'boss', 34 × 34) with
 * SIX PREVIEW STAND-IN rim braziers (the W0 rectangle stamp places none; B's arena template brings its own `B` braziers),
 * a scripted stand-in Vigil (Grave Knight rig, VIGIL_EQUIPMENT, VIGIL_VIS_SCALE, rank 'boss' at the arena's `K`), the
 * hero, a hand-set `DungeonHudState.boss`, and a scripted timeline of the events B's director will emit — nothing here is
 * B's behaviour. `t=<s>` renders deterministically (headless screenshots).
 *
 *   show=fight (default)  0.4 'enter' (braziers bank) · 1.4 a heavy cone telegraph (brazier light −30 %) · 3.5 'phase'
 *                         (kneel, 3 tolls, braziers ignite one by one; HUD phase 2) · 5.6 two ember lanes between opposite
 *                         braziers with B-style line Telegraphs (1.2 s tell, then 3 s burning) · 10.4 'defeated' (kneel,
 *                         one toll, braziers gutter 0.25 s apart) · 12.0 a veiled Legendary and Mythic drop (the loot
 *                         burst follows the last brazier) · 14.6 / 15.6 they are revealed (the reveal ceremony)
 *   show=powers           FxEvent 'power' bursts and power fields around the hero: 0.6 thunder · 1.2 a rift field + its
 *                         'rift' burst · 2.0 two void motes · 2.8 'moteBurst' · 3.4 'eruption'
 *   show=reveal           a veiled Legendary and Mythic on the ground; revealed at 1.6 and 2.8
 * Options: phase=2 (start in phase 2: braziers lit, no transition replay), flashes=reduced (main.ts).
 */
import { VIGIL_EQUIPMENT, VIGIL_NAME, VIGIL_VIS_SCALE } from '../../content/dungeons/ossuary/boss';
import { vigilFallbackLayout } from '../../content/dungeons/ossuary/fallback';
import { addField, updateFields } from '../../sim/fields';
import { roomOrigin } from '../../sim/dungeon/layout';
import { roomMap } from '../../sim/dungeon/stamp';
import type { AffixRoll, ItemInstance } from '../../sim/items/types';
import type { GroundCurrency, GroundItem, LootView } from '../../sim/loot/types';
import type { DungeonHudState, Entity, PlayerState, PropDef, Rarity, Vec2 } from '../../sim/types';
import type { World } from '../../sim/world';
import { staticSolid } from '../map/staticSolid';
import type { Renderer } from '../Renderer';
import type { Scene } from './scenes';
import { playAnim, PreviewSim, STEP } from './sim';

/** Preview stand-in brazier ring radius (u) around the arena centre and its count (B's template: six rim braziers). */
const RING_U = 10.5;
const BRAZIERS = 6;

function hero(): PlayerState {
  return {
    classId: 'revenant', level: 9, powerTier: 'hollow', primaryId: 'grave_cleave', slots: [null, null, null], comboStep: 0, comboTimer: 0,
    dodgeCharges: 2, dodgeMax: 2, dodgeRecharge: 0, potionCharges: 3, potionMax: 3, potionFill: 0, targetId: null, explicitTargetUntil: 0,
    buffered: null, stats: { kills: 0, damageDealt: 0, damageTaken: 0, highestHit: 0, potionsUsed: 0, dodges: 0 },
  };
}

function veiledItem(uid: string, baseId: string, rarity: Rarity, namedId: string): ItemInstance {
  const affixes: AffixRoll[] = [];
  return {
    uid, defVersion: 1, baseId, baseTier: 1, rarity, itemLevel: 6, requiredLevel: 1, affixes, namedId, veiled: true,
    sockets: { max: 0, glyphs: [], bored: false }, enhance: 0, marks: { left: 0, max: 0 }, condition: 'sound',
    acquired: { at: 0, playSec: 0, source: 'boss', areaId: 'ossuary', areaLevel: 5, heroLevel: 6 },
    flags: { favourite: false, junk: false, seen: false },
  };
}

/** Rim braziers on free floor tiles on a ring around the arena centre (preview stand-ins). */
function placeBraziers(map: World['map'], cx: number, cy: number): void {
  const solid = staticSolid(map);
  const free = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < map.width && y < map.height && map.floor[y * map.width + x] !== 0 && solid[y * map.width + x] === 0;
  for (let i = 0; i < BRAZIERS; i++) {
    const a = (i / BRAZIERS) * Math.PI * 2 + Math.PI / 4;
    let x = Math.floor(cx + Math.cos(a) * RING_U), y = Math.floor(cy + Math.sin(a) * RING_U);
    for (let r = 0; r < 4 && !free(x, y); r++) { x += Math.sign(cx - x); y += Math.sign(cy - y); }
    const p: PropDef = { id: 950 + i, kind: 'brazier', pos: { x: x + 0.5, y: y + 0.5 }, radius: 0.4, solid: true, variant: 0, rot: 0 };
    map.props.push(p);
  }
}

export function buildVigil(q: URLSearchParams): Scene & { setup(r: Renderer): void } {
  const show = q.get('show') ?? 'fight';
  const startPhase = q.get('phase') === '2' ? 2 : 1;
  const layout = vigilFallbackLayout(7, 1);
  const arenaId = layout.boss ?? layout.rooms.find((r) => r.role === 'boss')!.id;
  const room = layout.rooms.find((r) => r.id === arenaId)!;
  const map = roomMap(layout, arenaId);
  const o = roomOrigin(layout, arenaId);
  const cx = map.width / 2, cy = map.height / 2;
  placeBraziers(map, cx, cy);
  const sim = new PreviewSim(map);
  const w = sim.world;
  const toMap = (p: Vec2): Vec2 => ({ x: p.x - o.x, y: p.y - o.y });
  const kPos = room.vigil ? toMap(room.vigil.start) : { x: cx, y: cy - 3 };
  const hp = (max: number): { hp: number; max: number; barrier: number; lastDamagedAt: number } => ({ hp: max, max, barrier: 0, lastDamagedAt: -100 });
  // The hero stands to the boss's lower right on screen (+x, −y), so the camera frames both.
  const heroAt = show === 'fight' ? { x: kPos.x + 2.4, y: kPos.y - 1.6 } : { x: cx, y: cy + 1 };
  const P = sim.spawn('player', 'player', heroAt.x, heroAt.y, { rig: 'revenant', equipment: { weapon: 'risen_greatsword', helm: 'risen_helm', chest: 'risen_plate' } },
    { facing: -Math.PI * 0.6, name: 'Revenant', health: hp(220), player: hero() });
  w.playerId = P.id;
  let boss: Entity | null = null;
  if (show === 'fight') {
    boss = sim.spawn('enemy', 'enemy', kPos.x, kPos.y, { rig: 'grave_knight', equipment: { ...VIGIL_EQUIPMENT }, scale: VIGIL_VIS_SCALE },
      { facing: Math.atan2(P.pos.y - kPos.y, P.pos.x - kPos.x), name: VIGIL_NAME, rank: 'boss', radius: 0.9, health: hp(2064) });
  }
  const hud: DungeonHudState = {
    areaId: 'ossuary', descent: 1, floor: 3, floors: 3, roomId: arenaId, roomRole: 'boss', roomsCleared: 12, roomsTotal: 12,
    sealed: show === 'fight', remaining: show === 'fight' ? 1 : 0, areaLevel: 5, checkpointSeq: 12, exit: null,
  };
  w.director.mode = 'dungeon';
  w.director.dungeon = hud;

  // Ground loot (a fake LootView, as ?scene=loot).
  const ground: GroundItem[] = [];
  const currency: GroundCurrency[] = [];
  const view = { ground, currency, version: 1 };
  let gid = 1;
  const drop = (it: ItemInstance, x: number, y: number, at: number, from: Vec2): GroundItem => {
    const g: GroundItem = { gid: gid++, item: it, pos: { x, y }, from, landAt: at, roomId: arenaId, hidden: false, state: 'ground' };
    ground.push(g);
    view.version++;
    return g;
  };
  const reveal = (g: GroundItem): void => {
    g.item = { ...g.item, veiled: false };
    g.state = 'taken';
    w.emitFx({ type: 'loot', phase: 'reveal', gid: g.gid, uid: g.item.uid, rarity: g.item.rarity, veiled: true, pos: { ...g.pos }, method: 'walk' });
    w.emitFx({ type: 'loot', phase: 'pickup', gid: g.gid, uid: g.item.uid, rarity: g.item.rarity, veiled: false, pos: { ...g.pos }, method: 'walk' });
    ground.splice(ground.indexOf(g), 1);
    view.version++;
  };

  const fired = new Set<string>();
  const once = (k: string, t: number): boolean => { if (w.time >= t && !fired.has(k)) { fired.add(k); return true; } return false; };
  const landFx = (): void => {
    for (const g of ground) if (g.state === 'ground' && w.time >= g.landAt && !fired.has(`land${g.gid}`)) {
      fired.add(`land${g.gid}`);
      w.emitFx({ type: 'loot', phase: 'land', gid: g.gid, uid: g.item.uid, rarity: g.item.rarity, veiled: g.item.veiled, pos: { ...g.pos } });
    }
  };
  sim.add((world) => { updateFields(world, STEP); landFx(); });

  const braziers = map.props.filter((p) => p.kind === 'brazier');
  if (show === 'fight' && boss) {
    const B = boss;
    const bossHud = (phase: number): void => { hud.boss = { entityId: B.id, name: VIGIL_NAME, phase, phases: 2 }; };
    if (startPhase === 2) bossHud(2);
    let items: GroundItem[] = [];
    sim.add((world) => {
      if (B.alive) B.facing = Math.atan2(P.pos.y - B.pos.y, P.pos.x - B.pos.x);
      if (once('enter', 0.4)) { bossHud(startPhase); world.emitFx({ type: 'boss', event: 'enter', phase: startPhase, entityId: B.id }); }
      if (once('cone', 1.4)) {
        playAnim(B, 'windup', world.time, 1.0);
        world.addTelegraph({ ownerId: B.id, shape: 'cone', pos: { ...B.pos }, dir: B.facing, radius: 4.2, halfAngle: (110 * Math.PI) / 180, duration: 1.0, team: 'enemy', danger: 'heavy' });
      }
      if (once('sweep', 2.4)) playAnim(B, 'attack2', world.time, 0.7);
      if (startPhase === 1 && once('phase', 3.5)) {
        bossHud(2);
        B.invulnerableUntil = world.time + 1.5;
        world.emitFx({ type: 'boss', event: 'phase', phase: 2, entityId: B.id });
      }
      if (once('lanes', 5.6)) {
        // Two lanes between opposite braziers (0 ↔ 3, 1 ↔ 4), B-style: addField + a matching line Telegraph.
        for (const [a, b] of [[0, 3], [1, 4]] as const) {
          const p0 = braziers[a].pos, p1 = braziers[b].pos;
          const len = Math.hypot(p1.x - p0.x, p1.y - p0.y), dir = { x: (p1.x - p0.x) / len, y: (p1.y - p0.y) / len };
          const from = { x: p0.x + dir.x * 0.8, y: p0.y + dir.y * 0.8 };
          addField(world, { kind: 'emberLane', owner: B, hurts: 'player', shape: { kind: 'lane', from, dir, length: len - 1.6, width: 1.4 }, startAt: world.time + 1.2, duration: 3, tickEvery: 0.5, spec: null });
          world.addTelegraph({ ownerId: B.id, shape: 'line', pos: { ...from }, dir: Math.atan2(dir.y, dir.x), radius: len - 1.6, length: len - 1.6, width: 1.4, duration: 1.2, team: 'enemy', danger: 'heavy' });
        }
      }
      if (once('defeat', 10.4)) {
        B.alive = false;
        B.removeAt = Infinity;
        playAnim(B, 'death', world.time, 0.9);
        world.emitFx({ type: 'boss', event: 'defeated', phase: 2, entityId: B.id });
        hud.sealed = false; hud.remaining = 0;
      }
      if (once('hudOff', 12.4)) delete hud.boss;
      if (once('drop', 12.0)) {
        const from = { ...B.pos };
        items = [
          drop(veiledItem('v1', 'greatsword', 'legendary', 'storm_sworn'), B.pos.x - 1.6, B.pos.y + 1.8, world.time + 0.55, from),
          drop(veiledItem('v2', 'scrap_plate', 'mythic', 'last_martyr'), B.pos.x + 1.8, B.pos.y + 1.2, world.time + 0.7, from),
        ];
      }
      if (once('reveal1', 14.6) && items[0]) reveal(items[0]);
      if (once('reveal2', 15.6) && items[1]) reveal(items[1]);
    });
  } else if (show === 'powers') {
    sim.add((world) => {
      const h = P.pos;
      if (once('thunder', 0.6)) world.emitFx({ type: 'power', fx: 'thunder', pos: { x: h.x + 2.2, y: h.y - 1.6 }, radius: 2.2, ownerId: P.id });
      if (once('rift', 1.2)) {
        const from = { x: h.x + 0.8, y: h.y + 0.6 }, dir = { x: Math.SQRT1_2, y: Math.SQRT1_2 };
        addField(world, { kind: 'rift', owner: P, hurts: 'enemy', shape: { kind: 'lane', from, dir, length: 6, width: 1.2 }, duration: 3, tickEvery: 0.5, spec: null });
        world.emitFx({ type: 'power', fx: 'rift', pos: from, radius: 0.6, ownerId: P.id, dir: Math.PI / 4, length: 6 });
      }
      if (once('motes', 2.0)) {
        for (const d of [{ x: -2.6, y: 0.4 }, { x: -1.2, y: -2.4 }]) {
          addField(world, { kind: 'mote', owner: P, hurts: 'enemy', shape: { kind: 'circle', center: { x: h.x + d.x, y: h.y + d.y }, radius: 3 }, duration: 0.8, tickEvery: 0, spec: null, pull: { speed: 2, radius: 3 } });
        }
      }
      if (once('moteBurst', 2.8)) world.emitFx({ type: 'power', fx: 'moteBurst', pos: { x: h.x - 2.6, y: h.y + 0.4 }, radius: 2, ownerId: P.id });
      if (once('eruption', 3.4)) world.emitFx({ type: 'power', fx: 'eruption', pos: { x: h.x - 0.6, y: h.y + 2.6 }, radius: 1.8, ownerId: P.id });
    });
  } else {
    const items = [
      drop(veiledItem('v1', 'greatsword', 'legendary', 'storm_sworn'), P.pos.x - 1.8, P.pos.y - 1.6, 0.4, { x: P.pos.x - 1, y: P.pos.y - 2.4 }),
      drop(veiledItem('v2', 'scrap_plate', 'mythic', 'last_martyr'), P.pos.x + 1.6, P.pos.y - 2.2, 0.55, { x: P.pos.x + 1, y: P.pos.y - 3 }),
    ];
    sim.add(() => {
      if (once('r1', 1.6)) reveal(items[0]);
      if (once('r2', 2.8)) reveal(items[1]);
    });
  }
  return {
    title: `vigil · ${show}${startPhase === 2 ? ' · phase 2' : ''} · arena room ${arenaId} (${map.width} × ${map.height}; braziers are preview stand-ins)`,
    sim,
    setup(r: Renderer): void {
      r.lootSource = () => view as LootView;
    },
  };
}
