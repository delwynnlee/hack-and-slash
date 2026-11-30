/**
 * The hero carry across world swaps (SPEC §5.1, §6.1, §8.5; M2_PLAN §3.8 C `hero-carry`). Owner: stream C.
 * A chamber transition, a death's rise, the stairs and a resume all build a NEW world: what the hero keeps is the carry —
 * life fraction, Rage, flasks and flask fill, dodge charges and recharge, the three slot cooldowns and the power
 * cooldowns (`heroCarry` → RunDoc.carry → `heroSpec(carry)` → `createHero` / `applyCarry`, sim/hero/create.ts); statuses,
 * barrier and the riposte window are dropped. Values are clamped to the new world's maxima (a flask belt taken off), and a
 * "full" carry (meta/expedition.ts `fullCarry`, a new expedition) fills whatever maxima the hero has.
 */
import { describe, expect, it } from 'vitest';
import { createProfileService } from '../src/app/profile/ProfileService';
import { enterRoom, fullCarry, recordRoom } from '../src/meta/expedition';
import { MemoryStorage } from '../src/persist/storage';
import { sanitizeRunDoc } from '../src/persist/run';
import { createArenaMap } from '../src/sim/arena';
import { HERO_POWER_COOLDOWNS_KEY, createHero, heroCarry } from '../src/sim/hero/create';
import type { HeroCarry, HeroSpec } from '../src/sim/hero/types';
import { starterWeapon } from '../src/sim/items/roll';
import type { Entity } from '../src/sim/types';
import { World } from '../src/sim/world';
import { sampleInc2Item } from './fixtures/items/sampleInc2';
import { FIXTURE_VERSIONS as V, fixtureDungeon, sampleRunDoc } from './fixtures/runDoc';

const spec = (o: Partial<HeroSpec> = {}): HeroSpec => ({ heroId: 'carry-hero', level: 6, xp: 0, equipped: { weapon: starterWeapon('carry-hero:w0') }, carry: null, ...o });

function world(seed: number, s: HeroSpec): { w: World; hero: Entity } {
  const map = createArenaMap();
  const w = new World(map, seed);
  const hero = createHero(w, { x: map.playerSpawn.x, y: map.playerSpawn.y }, s);
  return { w, hero };
}

/** Put the hero mid-fight: hurt, raging, a flask drunk, a dodge spent, two abilities cooling down, a power on cooldown. */
function bruise(e: Entity): void {
  const st = e.player!;
  e.health!.hp = e.health!.max * 0.37;
  e.health!.barrier = 25;
  e.resource!.current = 41;
  st.potionCharges = st.potionMax - 1;
  st.potionFill = 0.45;
  st.dodgeCharges = st.dodgeMax - 1;
  st.dodgeRecharge = 0.6;
  st.slots[0]!.cooldown = 1.25;
  st.slots[2]!.cooldown = st.slots[2]!.cooldownMax * 0.5;
  e.data[HERO_POWER_COOLDOWNS_KEY] = { ember_crown: 4.5 };
  e.statuses.push({ id: 'bleed', remaining: 3, magnitude: 5, sourceId: 0, stacks: 1 } as unknown as Entity['statuses'][number]);
}

describe('hero carry across a swap (SPEC §5.1)', () => {
  it('vitals, Rage, flasks, dodges and every cooldown survive a chamber swap through the saved RunDoc exactly', () => {
    const a = world(1, spec());
    bruise(a.hero);
    const carry = heroCarry(a.w, a.hero);
    expect(carry).toMatchObject({ lifeFrac: 0.37, rage: 41, potionFill: 0.45, dodgeRecharge: 0.6, powerCooldowns: { ember_crown: 4.5 } });
    expect(carry.slotCooldowns[0]).toBe(1.25);
    // Through the checkpoint (F's recipe) and a save round trip.
    const doc = enterRoom(recordRoom(sampleRunDoc(), { roomId: 3, arrival: 'door', fromDoor: 11, cleared: false, killedSpawns: [0, 2], chestsOpened: [1], fontsUsed: [], secretRevealed: true, visit: 1 }, [], carry), 4, 'door', 3);
    const saved = sanitizeRunDoc(JSON.parse(JSON.stringify(doc)))!;
    expect(saved.carry).toEqual(carry);
    const b = world(2, spec({ carry: saved.carry }));
    expect(heroCarry(b.w, b.hero)).toEqual(carry);
    expect(b.hero.health!.hp).toBeCloseTo(a.hero.health!.hp, 9);
    // Dropped at a swap: barrier and statuses.
    expect([b.hero.health!.barrier, b.hero.statuses.length]).toEqual([0, 0]);
  });

  it('clamped to the new world: a flask belt taken off between worlds drops the extra charge; a hero never rises at 0 life', () => {
    const belt = sampleInc2Item('deepFlaskBelt');
    const a = world(3, spec({ equipped: { weapon: starterWeapon('carry-hero:w0'), belt } }));
    expect(a.hero.player!.potionMax).toBe(4);
    const carry = heroCarry(a.w, a.hero);
    expect(carry.potions).toBe(4);
    const b = world(4, spec({ carry }));
    expect([b.hero.player!.potionMax, b.hero.player!.potionCharges]).toEqual([3, 3]);
    const zero: HeroCarry = { ...carry, lifeFrac: 0 };
    const c = world(5, spec({ carry: zero }));
    expect(c.hero.health!.hp).toBeGreaterThanOrEqual(1);
  });

  it('a full carry (a new expedition) fills whatever maxima the hero has', () => {
    const belt = sampleInc2Item('deepFlaskBelt');
    const a = world(6, spec({ equipped: { weapon: starterWeapon('carry-hero:w0'), belt }, carry: fullCarry() }));
    const st = a.hero.player!;
    expect([a.hero.health!.hp, a.hero.resource!.current, st.potionCharges, st.dodgeCharges]).toEqual([a.hero.health!.max, 0, 4, st.dodgeMax]);
    expect(st.slots.map((s) => s?.cooldown ?? 0)).toEqual([0, 0, 0]);
  });

  it('through the profile: checkpoint → reload → Continue → heroSpec(doc.carry) gives the same vitals and cooldowns', () => {
    const s = new MemoryStorage();
    const p = createProfileService({ storage: s, now: () => 1, clock: () => 0, seed: () => 3, dungeon: fixtureDungeon() });
    p.load();
    const info = p.beginExpedition(1, V);
    const a = world(7, p.heroSpec(info.doc.carry));
    bruise(a.hero);
    const carry = heroCarry(a.w, a.hero);
    const doc = recordRoom(info.doc, { roomId: 0, arrival: 'entry', fromDoor: null, cleared: true, killedSpawns: [], chestsOpened: [], fontsUsed: [], secretRevealed: false, visit: 1 }, [], carry);
    p.checkpoint(enterRoom(doc, 1, 'door', 0), 'stairs');
    const q = createProfileService({ storage: s, now: () => 1, clock: () => 0, seed: () => 3, dungeon: fixtureDungeon() });
    q.load();
    const r = q.resumeExpedition(V)!;
    const b = world(8, q.heroSpec(r.doc.carry));
    expect(heroCarry(b.w, b.hero)).toEqual(carry);
  });
});
