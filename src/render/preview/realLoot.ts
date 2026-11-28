/**
 * Preview `?scene=realloot` (dev only): the REAL loot runtime (stream A, sim/loot) on the real arena map, drawn
 * through the Renderer's default accessors (lootView, dungeonHud): checks the contract end to end. A chest drop
 * at 0.5 s and an urn drop at 0.8 s (`force=<rarity>` forces the first roll, `?forceDrop` semantics), the room
 * clear at 3 s (gather-on-clear: items fly to the bag), walk-over pickup off. In-memory sink; nothing is saved.
 */
import { createArenaMap } from '../../sim/arena/map';
import type { ItemInstance } from '../../sim/items/types';
import { createLedger } from '../../sim/loot/ledger';
import { dropFrom, installLoot, updateLoot } from '../../sim/loot/runtime';
import type { LootSink } from '../../sim/loot/types';
import type { DungeonHudState, InputIntent, PlayerState, Rarity } from '../../sim/types';
import type { Renderer } from '../Renderer';
import { referenceLayout } from '../camera';
import { ManifestIcons } from '../icons/ManifestIcons';
import { ProceduralIcons } from '../icons/ProceduralIcons';
import type { Scene } from './scenes';
import { PreviewSim } from './sim';

const IDLE: InputIntent = {
  move: { x: 0, y: 0 }, aim: null, attackHeld: false, attackPressed: false, abilityPressed: [false, false, false], abilityHeld: [false, false, false],
  abilityAim: [null, null, null], dodgePressed: false, potionPressed: false, selectAt: null, pickupId: null, pickupNearest: false,
};

export function buildRealLoot(q: URLSearchParams): Scene & { setup(r: Renderer): void } {
  const sim = new PreviewSim(createArenaMap());
  const w = sim.world;
  const player: PlayerState = {
    classId: 'revenant', level: 5, powerTier: 'hollow', primaryId: 'grave_cleave', slots: [null, null, null], comboStep: 0, comboTimer: 0,
    dodgeCharges: 2, dodgeMax: 2, dodgeRecharge: 0, potionCharges: 3, potionMax: 3, potionFill: 0, targetId: null, explicitTargetUntil: 0,
    buffered: null, stats: { kills: 0, damageDealt: 0, damageTaken: 0, highestHit: 0, potionsUsed: 0, dodges: 0 },
  };
  const P = sim.spawn('player', 'player', 13, 14.6, { rig: 'revenant', equipment: { weapon: 'rusted_greatsword', chest: 'rags' } },
    { facing: -Math.PI * 0.75, name: 'Revenant', health: { hp: 120, max: 120, barrier: 0, lastDamagedAt: -100 }, player });
  w.playerId = P.id;
  const hud: DungeonHudState = {
    areaId: 'courtyard', descent: 0, floor: 1, floors: 1, roomId: 0, roomRole: 'combat', roomsCleared: 6, roomsTotal: 6, sealed: false,
    remaining: 0, areaLevel: 4, checkpointSeq: 6, exit: null,
  };
  w.director.mode = 'dungeon';
  w.director.dungeon = hud;
  const bag: ItemInstance[] = [];
  const sink: LootSink = {
    bagFree: () => 40 - bag.length,
    tryTakeItem: (it) => { if (bag.length >= 40) return false; bag.push(it); return true; },
    addCurrency: () => {}, addGlyph: () => {}, knownUid: (uid) => bag.some((b) => b.uid === uid),
  };
  const force = (q.get('force') as Rarity | null) ?? 'rare';
  installLoot(w, {
    ledger: createLedger(Number(q.get('seed') ?? 7)), sink, filter: { commonBelow: 0, magicBelow: 0 }, gather: true, autoPickup: false,
    ctx: { areaId: 'courtyard', areaLevel: 4, descent: 0, floor: 1, classId: 'revenant', playSecAtWorldStart: 1200, knownVerses: [], firstRuns: false, debugForce: force },
  });
  const fired = new Set<string>();
  const once = (k: string, t: number): boolean => { if (w.time >= t && !fired.has(k)) { fired.add(k); return true; } return false; };
  sim.add((world) => {
    if (once('chest', 0.5)) dropFrom(world, { kind: 'chest', key: 'cy:0:chest', pos: { x: 13, y: 12 }, roomId: 0 });
    if (once('urn', 0.8)) dropFrom(world, { kind: 'urn', key: 'cy:0:urn', pos: { x: 13, y: 16.4 }, roomId: 0 });
    if (q.get('gather') !== '0' && once('clear', 3)) world.events.emit('roomCleared', { roomId: 0 });
    updateLoot(world, IDLE);
  });
  return {
    title: `realloot · force ${force} · bag ${bag.length}`, sim,
    setup(r: Renderer): void {
      const icons = new ManifestIcons(new ProceduralIcons());
      sim.add(() => { icons.slice(4, 'menu'); });
      r.setItemIcons(icons);
      r.setControlLayout(referenceLayout(Math.round(window.innerWidth), Math.round(window.innerHeight)));
      r.setBagShown(true);
    },
  };
}
