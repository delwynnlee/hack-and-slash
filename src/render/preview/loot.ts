/**
 * Preview scene `?scene=loot` (dev only): ground loot of every rarity on the preview courtyard, currency piles,
 * the opening urn and the Courtyard Reliquary, through a fake LootView / interactable list injected into the
 * Renderer (`lootSource`, `interactableSource`). Timeline (seconds): drops land 0.4–2.2; the urn breaks at 1.2;
 * level-up FX at 2.6 (`level=1`); the chest unlocks at 2.0 and opens at 5.0; with `gather=1` the Commons and
 * Magics are gathered to the bag from 3.2 (one per 0.05 s, icons fly to the bag control).
 *
 * Query: sealed=1 (encounter rule: compact Rare+ labels only) · n=<count> (extra Commons, "+N" badge) ·
 * labels=large · chest=locked|idle|open (freeze the chest state) · hand=left · bag=0 (hide the bag control) ·
 * items=0 (no ground items) · icons=procedural (gather flights show the procedural fallback instead of the PNGs).
 */
import type { Renderer } from '../Renderer';
import type { InteractableView } from '../../sim/dungeon/types';
import type { AffixRoll, ItemInstance } from '../../sim/items/types';
import type { GroundCurrency, GroundItem, LootView } from '../../sim/loot/types';
import type { DungeonHudState, PlayerState, Rarity } from '../../sim/types';
import { referenceLayout } from '../camera';
import { iconRequestOf } from '../icons/iconRequest';
import { ManifestIcons } from '../icons/ManifestIcons';
import { ProceduralIcons } from '../icons/ProceduralIcons';
import { arenaMap } from './arenaMap';
import type { Scene } from './scenes';
import { PreviewSim } from './sim';

function mk(uid: string, baseId: string, rarity: Rarity, affixes: string[] = [], extra: Partial<ItemInstance> = {}): ItemInstance {
  const rolls: AffixRoll[] = affixes.map((family) => ({ family, tier: 5, value: 3 }));
  return {
    uid, defVersion: 1, baseId, baseTier: 1, rarity, itemLevel: 4, requiredLevel: 1, affixes: rolls,
    sockets: { max: 0, glyphs: [], bored: false }, enhance: 0, marks: { left: 0, max: 0 }, condition: 'sound', veiled: false,
    acquired: { at: 0, playSec: 0, source: 'kill', areaId: 'courtyard', areaLevel: 3, heroLevel: 4 },
    flags: { favourite: false, junk: false, seen: false }, ...extra,
  };
}

const ITEMS: { it: ItemInstance; x: number; y: number }[] = [
  { it: mk('p1', 'kettle_hat', 'rare', ['hale', 'iron_bound', 'of_renewal', 'of_winter']), x: 11.4, y: 13.4 },
  { it: mk('p2', 'greatsword', 'legendary', [], { namedId: 'storm_sworn', veiled: true }), x: 15.8, y: 12.6 },
  { it: mk('p3', 'scrap_plate', 'mythic', [], { namedId: 'last_martyr', veiled: true }), x: 9.2, y: 16.8 },
  { it: mk('p4', 'riding_boots', 'magic', ['fleet', 'of_the_second_step']), x: 14.6, y: 16.9 },
  { it: mk('p5', 'arming_sword', 'magic', ['exsanguinating', 'of_the_deep_flask']), x: 12.1, y: 17.6 },
  { it: mk('p6', 'band', 'common'), x: 16.4, y: 15.3 },
  { it: mk('p7', 'girdle', 'common'), x: 10.6, y: 14.9 },
  { it: mk('p8', 'gauntlets', 'rare', ['whetted', 'of_slaughter', 'hale', 'of_the_veil']), x: 17.2, y: 17.4 },
  { it: mk('p9', 'hood', 'magic', ['gilded']), x: 13.8, y: 19.2 },
  { it: mk('p10', 'talisman', 'common'), x: 11.2, y: 19.6 },
];

const COMMON_BASES = ['mace', 'hatchet', 'bracers', 'sash', 'locket', 'signet', 'staff', 'heater', 'robe', 'riding_boots'];

export function buildLoot(q: URLSearchParams): Scene & { setup(r: Renderer): void } {
  const sim = new PreviewSim(arenaMap());
  const w = sim.world;
  const sealed = q.get('sealed') === '1';
  const gatherOn = q.get('gather') === '1';
  const levelOn = q.get('level') === '1';
  const extra = Math.max(0, Number(q.get('n') ?? 0));
  const chestFix = q.get('chest') as InteractableView['state'] | null;
  const hp = (max: number): { hp: number; max: number; barrier: number; lastDamagedAt: number } => ({ hp: max, max, barrier: 0, lastDamagedAt: -100 });
  const player: PlayerState = {
    classId: 'revenant', level: 4, powerTier: 'hollow', primaryId: 'grave_cleave', slots: [null, null, null], comboStep: 0, comboTimer: 0,
    dodgeCharges: 2, dodgeMax: 2, dodgeRecharge: 0, potionCharges: 3, potionMax: 3, potionFill: 0, targetId: null, explicitTargetUntil: 0,
    buffered: null, stats: { kills: 0, damageDealt: 0, damageTaken: 0, highestHit: 0, potionsUsed: 0, dodges: 0 },
  };
  const P = sim.spawn('player', 'player', 13, 15.4, { rig: 'revenant', equipment: { weapon: 'rusted_greatsword', chest: 'rags' } }, { facing: -Math.PI * 0.75, name: 'Revenant', health: hp(120), player });
  w.playerId = P.id;
  if (sealed) sim.spawn('enemy', 'enemy', 15.4, 13.2, { rig: 'husk' }, { facing: Math.PI * 0.6, health: hp(34), name: 'Husk' });
  // Dungeon HUD state (the Renderer reads `sealed` and `roomId` through dungeonHud(w)).
  const hud: DungeonHudState = {
    areaId: 'courtyard', descent: 0, floor: 1, floors: 1, roomId: 0, roomRole: 'combat', roomsCleared: 3, roomsTotal: 6, sealed,
    remaining: sealed ? 4 : 0, areaLevel: 3, checkpointSeq: 3, exit: null,
  };
  w.director.mode = 'dungeon';
  w.director.dungeon = hud;

  const ground: GroundItem[] = [];
  const currency: GroundCurrency[] = [];
  const view: { ground: GroundItem[]; currency: GroundCurrency[]; version: number } = { ground, currency, version: 1 };
  let gid = 1;
  const drop = (it: ItemInstance, x: number, y: number, at: number): GroundItem => {
    const g: GroundItem = { gid: gid++, item: it, pos: { x, y }, from: { x: x + 0.9, y: y - 0.7 }, landAt: at, roomId: 0, hidden: false, state: 'ground' };
    ground.push(g);
    return g;
  };
  if (q.get('items') !== '0') ITEMS.forEach((e, i) => drop(e.it, e.x, e.y, 0.4 + i * 0.18));
  for (let i = 0; i < extra; i++) {
    const a = i * 2.39996, r = 1.2 + (i % 5) * 0.35;
    drop(mk(`x${i}`, COMMON_BASES[i % COMMON_BASES.length], i % 4 === 0 ? 'magic' : 'common', i % 4 === 0 ? ['hale'] : []), 13.6 + Math.cos(a) * r, 14.6 + Math.sin(a) * r * 0.8, 0.6 + i * 0.05);
  }
  currency.push({ gid: gid++, id: 'ash', amount: 12, pos: { x: 12.4, y: 15.9 }, from: { x: 13, y: 15 }, landAt: 0.9, roomId: 0 });
  currency.push({ gid: gid++, id: 'embers', amount: 2, pos: { x: 15.1, y: 14.4 }, from: { x: 15.5, y: 13.8 }, landAt: 1.1, roomId: 0 });

  const urn: InteractableView = { id: 1, kind: 'urn', pos: { x: 13, y: 21.2 }, state: 'idle', roomId: 0 };
  const chest: InteractableView = { id: 2, kind: 'chest', pos: { x: 13, y: 10.2 }, state: chestFix ?? 'locked', roomId: 0 };
  const inter: readonly InteractableView[] = [urn, chest];

  let gatherQueue: GroundItem[] | null = null;
  let gatherT = 0;
  const fired = new Set<string>();
  const once = (k: string, t: number): boolean => { if (w.time >= t && !fired.has(k)) { fired.add(k); return true; } return false; };
  sim.add((world, dt) => {
    for (const g of ground) {
      if (g.state === 'ground' && !fired.has(`land${g.gid}`) && world.time >= g.landAt) {
        fired.add(`land${g.gid}`);
        world.emitFx({ type: 'loot', phase: 'land', gid: g.gid, uid: g.item.uid, rarity: g.item.rarity, veiled: g.item.veiled, pos: { ...g.pos } });
      }
    }
    if (once('urn', 1.2)) { urn.state = 'open'; world.emitFx({ type: 'interact', kind: 'urn', phase: 'open', id: 1, pos: { ...urn.pos } }); }
    if (!chestFix && once('chestIdle', 2.0)) chest.state = 'idle';
    if (!chestFix && once('chestOpen', 5.0)) { chest.state = 'open'; world.emitFx({ type: 'interact', kind: 'chest', phase: 'open', id: 2, pos: { ...chest.pos } }); }
    if (levelOn && once('level', 2.6)) world.emitFx({ type: 'level', entityId: P.id, level: 5 });
    if (gatherOn && once('gather', 3.2)) gatherQueue = ground.filter((g) => g.item.rarity === 'common' || g.item.rarity === 'magic');
    if (gatherQueue) {
      gatherT -= dt;
      if (gatherT <= 0 && gatherQueue.length > 0) {
        gatherT = 0.05;
        const g = gatherQueue.shift() as GroundItem;
        world.emitFx({ type: 'loot', phase: 'pickup', gid: g.gid, uid: g.item.uid, rarity: g.item.rarity, veiled: false, pos: { ...g.pos }, method: 'gather' });
        g.state = 'taken';
        ground.splice(ground.indexOf(g), 1);
        view.version++;
      }
    }
  });
  const title = `loot${sealed ? ' · sealed' : ''}${gatherOn ? ' · gather' : ''}${extra ? ` · +${extra}` : ''}`;
  return {
    title, sim,
    setup(r: Renderer): void {
      // The app injects one icon provider into the UI and the Renderer; here the generated PNGs (icons=procedural
      // for the fallback painters), sliced on every preview frame like the shell's menu frames.
      const icons = q.get('icons') === 'procedural' ? new ProceduralIcons() : new ManifestIcons(new ProceduralIcons());
      icons.warm(ground.map((g) => iconRequestOf(g.item)), 'now');
      sim.add(() => { icons.slice(4, 'menu'); });
      r.setItemIcons(icons);
      r.lootSource = () => view as LootView;
      r.interactableSource = () => inter;
      if (q.get('bag') !== '0') {
        const vw = Math.round(window.innerWidth), vh = Math.round(window.innerHeight);
        const l = referenceLayout(vw, vh, 1, q.get('hand') === 'left');
        r.setControlLayout(l);
        r.setBagShown(true);
        // Faint outlines of the touch controls (the preview has no input layer) so label fades can be judged.
        for (const c of [l.attack, ...l.abilities, l.dodge, l.potion, l.pause, l.bag]) {
          const d = document.createElement('div');
          const isBag = c === l.bag;
          d.style.cssText = `position:fixed;left:${c.x - c.r}px;top:${c.y - c.r}px;width:${c.r * 2}px;height:${c.r * 2}px;border-radius:50%;`
            + `border:1.5px solid rgba(232,226,208,${isBag ? 0.7 : 0.35});background:rgba(12,10,11,0.25);pointer-events:none`;
          if (isBag) d.textContent = '';
          document.body.appendChild(d);
        }
        const j = document.createElement('div');
        const jr = l.joystick.radius;
        j.style.cssText = `position:fixed;left:${l.joystick.ghostX - jr}px;top:${l.joystick.ghostY - jr}px;width:${jr * 2}px;height:${jr * 2}px;border-radius:50%;border:1.5px dashed rgba(232,226,208,0.25);pointer-events:none`;
        document.body.appendChild(j);
      }
    },
  };
}
