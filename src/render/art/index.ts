/**
 * Bakes every procedural texture into atlases at start-up:
 *  - sprite atlas pages: characters, props, walls (batched together in the depth-sorted layer)
 *  - floor atlas: flagstones and floor decals (only used while baking floor chunks)
 *  - FX atlas page: particles, decals, rings, lights (must be one page for ParticleContainer), plus the M2
 *    ground-loot beams, glints, pips and label pieces (art/loot.ts: one batch with the particles)
 *  - M2 interactables (urn, reliquary chest) on the sprite pages (art/interactables.ts)
 */
import { AtlasBuilder } from '../paint/atlas';
import { TextureBank } from '../paint/bank';
import { paintBeasts } from './beasts';
import { paintFloor } from './floor';
import { paintFx } from './fx';
import { paintHusk } from './husk';
import { paintInteractables } from './interactables';
import { paintKnight } from './knight';
import { paintLoot } from './loot';
import { paintProps } from './props';
import { paintRevenant } from './revenant';
import { paintRobed } from './robed';
import { paintWalls } from './walls';

export function bakeTextures(): TextureBank {
  const bank = new TextureBank();
  const sprites = new AtlasBuilder(2048, 'sprites');
  paintRevenant(sprites);
  paintHusk(sprites);
  paintKnight(sprites);
  paintRobed(sprites);
  paintBeasts(sprites);
  paintWalls(sprites);
  paintProps(sprites);
  paintInteractables(sprites);
  bank.addAll(sprites.build());
  const floor = new AtlasBuilder(2048, 'floor');
  paintFloor(floor);
  bank.addAll(floor.build());
  const fx = new AtlasBuilder(2048, 'fx');
  paintFx(fx);
  paintLoot(fx);
  bank.addAll(fx.build());
  return bank;
}
