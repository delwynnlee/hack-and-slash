/**
 * The combat-laboratory map: a hand-authored 26 × 26 crypt courtyard ("The Ashen Courtyard").
 *
 *  - Outer walls one tile thick with three 2-tile gates (north, west, east); the south wall stays
 *    closed behind the player, who starts centre-south facing the ritual circle.
 *  - Two wall stubs carve corner alcoves in the south: the training dummy stands in the south-west
 *    alcove, a sarcophagus shrine with candles fills the south-east nook.
 *  - Four large pillars square the centre (cover from bolts, walls for gorehound charges),
 *    braziers ring the ritual circle (floor variant 5) and flank each gate, gravestone yards fill the
 *    northern corners, a statue with candles stands behind the player spawn, banners hang on walls,
 *    rubble and bones are scattered as non-blocking decoration.
 *  - Enemy spawns: one just inside each gate, then rise points in the grave yards and flanks.
 *    Nothing solid stands within 1.8 u of a spawn, and every floor tile is reachable.
 *
 * Extra layout facts the director needs (gates vs rise points, dummy alcove) are attached to the
 * returned MapData through `arenaLayout(map)`.
 */
import type { Vec2 } from '../../core/math';
import { Rng } from '../../core/rng';
import type { LightDef, MapData, PropDef, PropKind } from '../types';

export const ARENA_SIZE = 26;
/** Dark violet-blue ambient: the courtyard is lit by its fires. */
export const ARENA_AMBIENT = 0x1d1a33;
export const BRAZIER_LIGHT = 0xff8a3d;
const CANDLE_LIGHT = 0xffb060;
const RITUAL_LIGHT = 0x7a5cff;
export const RITUAL_FLOOR_VARIANT = 5;
const RITUAL_CENTER: Vec2 = { x: 13, y: 12 };
const RITUAL_RADIUS = 3.4;

/** Director-facing layout facts of a map built by createArenaMap. */
export interface ArenaLayout {
  /** Spawn points just inside the gates (portal arrivals). */
  gates: Vec2[];
  /** Points where the dead rise from the ground (husks). */
  risePoints: Vec2[];
  /** Where the training dummy stands. */
  dummySpot: Vec2;
}

const layouts = new WeakMap<MapData, ArenaLayout>();

/** Layout facts for a map made by createArenaMap (undefined for any other map). */
export function arenaLayout(map: MapData): ArenaLayout | undefined {
  return layouts.get(map);
}

/**
 * Tile layout. '#' wall, '.' floor. Row index = y, column = x. Gates: north x 12–13, west and
 * east y 12–13. Wall stubs at y 19 (and x 5 / x 20, rows 20–21) form the two southern alcoves.
 */
const LAYOUT: readonly string[] = [
  '############..############', // 0
  '#........................#', // 1
  '#........................#', // 2
  '#........................#', // 3
  '#........................#', // 4
  '#........................#', // 5
  '#........................#', // 6
  '#........................#', // 7
  '#........................#', // 8
  '#........................#', // 9
  '#........................#', // 10
  '#........................#', // 11
  '..........................', // 12
  '..........................', // 13
  '#........................#', // 14
  '#........................#', // 15
  '#........................#', // 16
  '#........................#', // 17
  '#........................#', // 18
  '######..............######', // 19
  '#....#..............#....#', // 20
  '#....#..............#....#', // 21
  '#........................#', // 22
  '#........................#', // 23
  '#........................#', // 24
  '##########################', // 25
];

const GATES: readonly Vec2[] = [{ x: 13, y: 1.7 }, { x: 1.7, y: 13 }, { x: 24.3, y: 13 }];
const RISE_POINTS: readonly Vec2[] = [
  { x: 4.4, y: 4.3 }, { x: 21.6, y: 4.3 }, { x: 13, y: 6 }, { x: 4.5, y: 16 }, { x: 21.5, y: 16 },
];
const PLAYER_SPAWN: Vec2 = { x: 13, y: 19.5 };
const DUMMY_SPOT: Vec2 = { x: 2.6, y: 22.4 };

/** Tiles of the gates and the first tile inside them (drawn as worn flagstones). */
function isGateApproach(x: number, y: number): boolean {
  const n = (x === 12 || x === 13) && y <= 1;
  const wv = (y === 12 || y === 13) && x <= 1;
  const e = (y === 12 || y === 13) && x >= ARENA_SIZE - 2;
  return n || wv || e;
}

function buildTiles(): { solid: Uint8Array; floor: Uint8Array } {
  const W = ARENA_SIZE, H = ARENA_SIZE;
  if (LAYOUT.length !== H || LAYOUT.some((r) => r.length !== W)) throw new Error('arena layout must be 26 × 26');
  const solid = new Uint8Array(W * H);
  const floor = new Uint8Array(W * H);
  const rng = new Rng('ashen-courtyard-floor');
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      solid[i] = LAYOUT[y][x] === '#' ? 1 : 0;
      // Weighted flagstone variants 1..4 (plain stones dominate; cracked and mossy ones are rarer).
      const r = rng.next();
      floor[i] = r < 0.45 ? 1 : r < 0.7 ? 2 : r < 0.88 ? 3 : 4;
      if (isGateApproach(x, y)) floor[i] = 2;
      if (!solid[i] && Math.hypot(x + 0.5 - RITUAL_CENTER.x, y + 0.5 - RITUAL_CENTER.y) < RITUAL_RADIUS) floor[i] = RITUAL_FLOOR_VARIANT;
    }
  }
  return { solid, floor };
}

function buildProps(): PropDef[] {
  const props: PropDef[] = [];
  let id = 1;
  const add = (kind: PropKind, x: number, y: number, radius: number, solid: boolean, variant = 0, rot = 0): void => {
    props.push({ id: id++, kind, pos: { x, y }, radius, solid, variant, rot });
  };
  const SOUTH = Math.PI / 2, EAST = 0, WEST = Math.PI, NORTH = -Math.PI / 2;

  // Four large pillars squaring the ritual circle.
  add('pillar', 7.5, 7.5, 0.8, true, 0);
  add('pillar', 18.5, 7.5, 0.8, true, 1);
  add('pillar', 7.5, 16.5, 0.8, true, 1);
  add('pillar', 18.5, 16.5, 0.8, true, 0);

  // Braziers: four around the circle, two flanking each gate.
  for (const [x, y] of [[9.8, 8.8], [16.2, 8.8], [9.8, 15.2], [16.2, 15.2]] as const) add('brazier', x, y, 0.35, true);
  for (const [x, y] of [[10.8, 1.9], [15.2, 1.9], [1.9, 10.8], [1.9, 15.2], [24.1, 10.8], [24.1, 15.2]] as const) add('brazier', x, y, 0.35, true);

  // Gravestone yards in the northern corners (husks rise between the stones).
  add('gravestone', 3.0, 3.0, 0.35, true, 0, SOUTH);
  add('gravestone', 5.8, 3.0, 0.35, true, 1, SOUTH);
  add('gravestone', 3.0, 5.6, 0.35, true, 2, SOUTH);
  add('gravestone', 5.8, 5.6, 0.35, true, 0, EAST);
  add('gravestone', 23.0, 3.0, 0.35, true, 1, SOUTH);
  add('gravestone', 20.2, 3.0, 0.35, true, 2, SOUTH);
  add('gravestone', 23.0, 5.6, 0.35, true, 0, SOUTH);
  add('gravestone', 20.2, 5.6, 0.35, true, 1, WEST);

  // The statue behind the player spawn, with candles at its feet.
  add('statue', 13, 23.3, 0.6, true, 0, NORTH);
  add('candles', 11.8, 23.6, 0.2, false, 0);
  add('candles', 14.2, 23.6, 0.2, false, 1);

  // South-east shrine nook: a sarcophagus between candles.
  add('sarcophagus', 23.0, 22.5, 0.8, true, 0, SOUTH);
  add('candles', 21.6, 20.6, 0.2, false, 1);
  add('candles', 24.2, 24.2, 0.2, false, 0);

  // South-west dummy alcove.
  add('candles', 1.6, 20.6, 0.2, false, 0);
  add('bones', 3.8, 24.0, 0.3, false, 1, EAST);

  // Candles on the rim of the ritual circle.
  add('candles', 9.9, 12.0, 0.2, false, 1);
  add('candles', 16.1, 12.0, 0.2, false, 0);

  // Banners on the walls (rot = wall normal pointing into the courtyard).
  add('banner', 8.5, 1.1, 0.3, false, 0, SOUTH);
  add('banner', 17.5, 1.1, 0.3, false, 1, SOUTH);
  add('banner', 1.1, 8.0, 0.3, false, 1, EAST);
  add('banner', 24.9, 8.0, 0.3, false, 0, WEST);
  add('banner', 10.0, 24.9, 0.3, false, 1, NORTH);
  add('banner', 16.0, 24.9, 0.3, false, 0, NORTH);

  // Rubble and bones (decoration only, never blocking).
  add('rubble', 9.4, 4.6, 0.5, false, 0);
  add('rubble', 4.6, 9.2, 0.5, false, 1);
  add('rubble', 21.6, 18.2, 0.5, false, 0);
  add('rubble', 16.6, 21.4, 0.5, false, 1);
  add('bones', 11.2, 18.2, 0.3, false, 0, EAST);
  add('bones', 17.0, 13.6, 0.3, false, 1, WEST);
  add('bones', 6.2, 10.2, 0.3, false, 1, EAST);
  add('bones', 20.4, 10.4, 0.3, false, 0, WEST);
  add('bones', 9.2, 21.2, 0.3, false, 0, EAST);
  add('bones', 15.8, 5.8, 0.3, false, 1, WEST);
  return props;
}

function buildLights(props: readonly PropDef[]): LightDef[] {
  const lights: LightDef[] = [];
  for (const p of props) {
    if (p.kind === 'brazier') lights.push({ pos: { x: p.pos.x, y: p.pos.y }, z: 1.1, radius: 6, color: BRAZIER_LIGHT, intensity: 1, flicker: true });
  }
  const candle = (x: number, y: number, radius: number): void => {
    lights.push({ pos: { x, y }, z: 0.4, radius, color: CANDLE_LIGHT, intensity: 0.6, flicker: true });
  };
  candle(13, 23.3, 3.2);
  candle(22.8, 21.8, 3);
  candle(2.0, 21.0, 3);
  candle(9.9, 12.0, 2.4);
  candle(16.1, 12.0, 2.4);
  lights.push({ pos: { x: RITUAL_CENTER.x, y: RITUAL_CENTER.y }, z: 0.2, radius: 4.5, color: RITUAL_LIGHT, intensity: 0.35, flicker: false });
  return lights;
}

/** Hand-authored combat-laboratory courtyard (~26×26 tiles): walls, pillars, braziers, graves, lights. */
export function createArenaMap(): MapData {
  const { solid, floor } = buildTiles();
  const props = buildProps();
  const copy = (p: Vec2): Vec2 => ({ x: p.x, y: p.y });
  const map: MapData = {
    width: ARENA_SIZE,
    height: ARENA_SIZE,
    solid,
    floor,
    props,
    lights: buildLights(props),
    theme: 'ashen_crypt',
    ambientColor: ARENA_AMBIENT,
    playerSpawn: copy(PLAYER_SPAWN),
    enemySpawns: [...GATES.map(copy), ...RISE_POINTS.map(copy)],
  };
  layouts.set(map, { gates: GATES.map(copy), risePoints: RISE_POINTS.map(copy), dummySpot: copy(DUMMY_SPOT) });
  return map;
}
