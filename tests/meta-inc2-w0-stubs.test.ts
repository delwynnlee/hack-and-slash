/**
 * Inc 2 W0 delta, stream C (M2_PLAN §3.4 row 3; SPEC §2.9 W0 stub rules, §8.2, §8.5; Inc 1 precedent 4a34088). Seeded by
 * the lead; OWNER: stream C. Pins every documented default C works from in Inc 2 — when you replace one, edit only
 * this file:
 *  - the FINAL RunDoc v1 / ExpeditionStats shapes and their budget (RUN_DOC_*, a 40-item doc under 30 K);
 *  - meta/expedition.ts, the real rules (W0 bodies refined by C): seed, stats, newRunDoc, checkRunDoc, roomStartOf,
 *    enterRoom, recordRoom, recordDeath, nextFloor, shift / replan, rescueGround (Rare+ first when `recovered`
 *    overflows, QA Q28) — with the W0 review fixes: a room left uncleared keeps its kills; a floor world's checkpoint
 *    replaces the ground and follows the hero;
 *  - meta/forge.ts: enhanceCost / canEnhance FINAL (enhanceItem: REPLACED by C, tests/meta-forge.test.ts);
 *  - persist/run.ts: the frozen key `hc.run.<id>` and version 1 (the store: C, tests/persist-run.test.ts);
 *  - ProfileService: REPLACED by C — every Inc 2 member is implemented and the view fills its Inc 2 members
 *    (tests/persist-run.test.ts, persist-crash, meta-forge, meta-journal);
 *  - the shared fixtures tests/fixtures/runDoc.ts and tests/fixtures/profileView.ts chapelProfileView.
 */
import { describe, expect, it } from 'vitest';
import { hash32 } from '../src/core/rng';
import { createProfileService } from '../src/app/profile/ProfileService';
import {
  EXPEDITION_SEED_SALT, addStats, checkRunDoc, emptyExpeditionStats, enterRoom, expeditionSeed, newRunDoc, nextFloor, recordDeath,
  recordRoom, replanRunDoc, rescueGround, roomStartOf, shiftRunDoc,
} from '../src/meta/expedition';
import { ENHANCE_STUB_REASON, canEnhance, enhanceCost, enhanceItem } from '../src/meta/forge';
import { newAccountDoc, newHeroDoc } from '../src/meta/profile';
import { RECOVERED_MAX, RUN_DOC_MAX_CHARS, RUN_DOC_VERSION, RUN_GROUND_MAX } from '../src/meta/types';
import { RUN_SAVE_VERSION, runKey } from '../src/persist/run';
import type { RoomProgress } from '../src/sim/dungeon/types';
import type { HeroCarry } from '../src/sim/hero/types';
import { MemoryStorage } from '../src/persist/storage';
import { sampleInc2Item, sampleInc2Items } from './fixtures/items/sampleInc2';
import { sampleItems } from './fixtures/items/sample';
import { fixtureLayout } from './fixtures/layouts';
import { chapelProfileView, recoveredProfileView, sampleProfileView } from './fixtures/profileView';
import { restRunDoc, sampleRunDoc } from './fixtures/runDoc';

const V = { genVersion: 1, contentHash: 'w0', encounterVersion: 1 };
const carry: HeroCarry = { lifeFrac: 0.5, rage: 10, potions: 1, potionFill: 0.5, dodgeCharges: 1, dodgeRecharge: 0.4, slotCooldowns: [1, 0, 0], powerCooldowns: { coil: 3 } };
const progress = (o: Partial<RoomProgress>): RoomProgress => ({
  roomId: 3, arrival: 'door', fromDoor: 11, cleared: false, killedSpawns: [], chestsOpened: [], fontsUsed: [], secretRevealed: false, visit: 1, ...o,
});
/** A floor world's progress (RoomProgress.presentation 'floor'; `rooms` = rooms it entered or changed). */
const floorProgress = (o: Partial<RoomProgress>): RoomProgress => progress({ presentation: 'floor', rooms: [{ roomId: 3, cleared: false, killedSpawns: [0, 2] }], killedSpawns: [0, 2], ...o });

describe('RunDoc v1 and ExpeditionStats: final shapes and budget (SPEC §8.1, §8.2)', () => {
  it('versions and caps; a 40-ground-item doc stays under RUN_DOC_MAX_CHARS', () => {
    // RUN_DOC_MAX_CHARS: 30 K at W0, 32 K since C measured the worst case (tests/persist-size.test.ts).
    expect([RUN_DOC_VERSION, RUN_SAVE_VERSION, RUN_DOC_MAX_CHARS, RUN_GROUND_MAX]).toEqual([1, 1, 32_000, 40]);
    const items = [...sampleInc2Items(), ...sampleItems()];
    const doc = sampleRunDoc();
    doc.ground = Array.from({ length: RUN_GROUND_MAX }, (_, k) => ({ item: { ...items[k % items.length], uid: `u${String(k).padStart(13, '0')}` }, x: 10.5 + k, y: 20.5, roomId: k % 12 }));
    doc.rooms.killed = Array.from({ length: 11 }, (_, r) => ({ roomId: r, spawns: [0, 1, 2, 3, 4, 5, 6, 7] }));
    expect(JSON.stringify(doc).length).toBeLessThan(RUN_DOC_MAX_CHARS);
  });

  it('emptyExpeditionStats: every counter 0, items by rarity per rarity, no best find, no floor times; addStats sums', () => {
    const z = emptyExpeditionStats();
    expect(Object.keys(z).sort()).toEqual(['ash', 'bestFindUid', 'chestsOpened', 'damageDealt', 'damageTaken', 'deaths', 'elites', 'embers', 'encountersCleared',
      'floorSec', 'floorsCleared', 'itemsByRarity', 'kills', 'levels', 'roomsCleared', 'secretsFound', 'tears', 'xp']);
    expect(z.itemsByRarity).toEqual({ common: 0, magic: 0, rare: 0, legendary: 0, set: 0, mythic: 0 });
    const s = addStats(addStats(z, { kills: 3, itemsByRarity: { common: 0, magic: 2, rare: 0, legendary: 0, set: 0, mythic: 0 }, floorSec: [10] }), { kills: 1, floorSec: [0, 5], bestFindUid: 'x' });
    expect([s.kills, s.itemsByRarity.magic, s.floorSec, s.bestFindUid]).toEqual([4, 2, [10, 5], 'x']);
    expect(z.kills).toBe(0);
  });
});

describe('meta/expedition.ts: the expedition rules (C, refined from the W0 bodies)', () => {
  it('expeditionSeed = hash32(ledger seed, run, 0x05a7); newRunDoc at the floor entry with the build versions', () => {
    expect(EXPEDITION_SEED_SALT).toBe(0x05a7);
    expect(expeditionSeed(42, 5)).toBe(hash32(42, 5, 0x05a7) >>> 0);
    const d = newRunDoc({ runSeed: 9, run: 5, descent: 2, floor: 1, versions: V, presentation: 'chamber', entryRoomId: 0, carry, playSec: 0, startedAt: 7 });
    expect(d).toMatchObject({ dungeonId: 'ossuary', ...V, runSeed: 9, run: 5, descent: 2, floor: 1, areaLevels: [5, 6, 7], ground: [], playSec: 0, startedAt: 7 });
    expect(d.current).toEqual({ roomId: 0, fromDoor: null, arrival: 'entry', visit: 1, killedSpawns: [] });
    expect(d.rooms).toEqual({ cleared: [], visited: [0], chestsOpened: [], fontsUsed: [], secretRevealed: false, killed: [], visits: [1] });
    expect(d.carry).toEqual(carry);
    expect(d.carry).not.toBe(carry);
  });

  it('checkRunDoc: none, stale (run ≠ ledger.run), shifted (layout versions), replan (encounters only), exact', () => {
    const d = sampleRunDoc();
    expect(checkRunDoc(null, 5, V)).toEqual({ kind: 'none' });
    expect(checkRunDoc(d, 6, V)).toEqual({ kind: 'stale', rescue: d.ground });
    expect(checkRunDoc(d, 5, { ...V, contentHash: 'abc' })).toEqual({ kind: 'shifted', rescue: d.ground });
    expect(checkRunDoc(d, 5, { ...V, genVersion: 2 }).kind).toBe('shifted');
    expect(checkRunDoc(d, 5, { ...V, encounterVersion: 2 })).toEqual({ kind: 'replan' });
    expect(checkRunDoc(d, 5, V)).toEqual({ kind: 'exact' });
  });

  it('roomStartOf: the current room with its saved state; urn pending only before the first encounter clear', () => {
    const d = sampleRunDoc();
    const l = fixtureLayout(2);
    const s = roomStartOf(d, l);
    expect(s).toMatchObject({
      run: 5, fromDoor: 11, arrival: 'door', presentation: 'chamber', areaLevel: 3, cleared: false, killedSpawns: [0, 2],
      chestsOpened: [1], fontsUsed: [], secretRevealed: true, clearedRooms: [0, 1, 8, 2, 9, 10], urnPending: false, visit: 1,
    });
    expect(s.room.id).toBe(3);
    expect(s.roomKills).toBeUndefined();
    expect(roomStartOf(d, l, 'floor').roomKills).toEqual([]);
    expect(roomStartOf(newRunDoc({ runSeed: 0, run: 1, descent: 1, floor: 1, versions: V, presentation: 'chamber', entryRoomId: 0, carry, playSec: 0, startedAt: 0 }), fixtureLayout(1)).urnPending).toBe(true);
    expect(() => roomStartOf({ ...d, current: { ...d.current, roomId: 99 } }, l)).toThrow(RangeError);
  });

  it('recordRoom folds the live room; enterRoom moves on (visit + 1, saved kills restored)', () => {
    const d = sampleRunDoc();
    const kept = recordRoom(d, progress({ killedSpawns: [0, 2, 3], chestsOpened: [1], fontsUsed: [] }), [], carry);
    expect(kept.current.killedSpawns).toEqual([0, 2, 3]);
    expect(kept.rooms.cleared).not.toContain(3);
    expect(kept.ground.map((g) => g.roomId).sort()).toEqual([10, 8].sort());
    const cleared = recordRoom(d, progress({ cleared: true, killedSpawns: [0, 1, 2, 3, 4], secretRevealed: true }), [{ item: sampleInc2Item('thornedChest'), x: 57, y: 25, roomId: 3 }], carry);
    expect(cleared.rooms.cleared).toContain(3);
    expect(cleared.current.killedSpawns).toEqual([]);
    // Rare+ first, then by rank (the Magic chest of room 3 before the Common bow of room 8).
    expect(cleared.ground.map((g) => g.roomId)).toEqual([10, 3, 8]);
    expect(cleared.carry).toEqual(carry);
    const back = enterRoom({ ...d, rooms: { ...d.rooms, killed: [{ roomId: 4, spawns: [1] }] } }, 4, 'door', 3);
    expect(back.current).toEqual({ roomId: 4, fromDoor: 3, arrival: 'door', visit: 1, killedSpawns: [1] });
    // Room 3 was left uncleared with plan spawns 0 and 2 dead: they move to rooms.killed (review fix), room 4's come back.
    expect(back.rooms.killed).toEqual([{ roomId: 3, spawns: [0, 2] }]);
    expect(back.rooms.visited).toContain(4);
    expect(enterRoom(d, 1, 'door', 1).current.visit).toBe(3);
    expect(enterRoom(d, 12, 'trapdoor', 7).current.fromDoor).toBeNull();
    expect(d.current.roomId).toBe(3);
    expect(d.rooms.killed).toEqual([]);
  });

  it('a room left uncleared keeps its kills (a transit left with a living straggler): leave, come back, the dead stay dead', () => {
    const l = fixtureLayout(2);
    expect(l.rooms.find((r) => r.id === 5)).toMatchObject({ role: 'transit', encounter: { budget: 2 } });
    let d = newRunDoc({ runSeed: 0, run: 5, descent: 1, floor: 2, versions: V, presentation: 'chamber', entryRoomId: 0, carry, playSec: 0, startedAt: 0 });
    d = enterRoom(d, 5, 'door', 4);
    // F's recipe: recordRoom (straggler 0 dead, straggler 1 alive) then enterRoom to room 6 through edge 5.
    d = enterRoom(recordRoom(d, progress({ roomId: 5, fromDoor: 4, killedSpawns: [0] }), [], carry), 6, 'door', 5);
    expect(d.rooms.killed).toEqual([{ roomId: 5, spawns: [0] }]);
    expect(d.current).toMatchObject({ roomId: 6, killedSpawns: [] });
    d = enterRoom(recordRoom(d, progress({ roomId: 6, fromDoor: 5, cleared: true, killedSpawns: [0, 1, 2] }), [], carry), 5, 'door', 5);
    expect(d.current).toEqual({ roomId: 5, fromDoor: 5, arrival: 'door', visit: 2, killedSpawns: [0] });
    expect(d.rooms.killed).toEqual([]);
    expect(roomStartOf(d, l).killedSpawns).toEqual([0]);
    // Leaving it again re-saves them; a cleared room left behind is not listed.
    expect(enterRoom(d, 6, 'door', 5).rooms.killed).toEqual([{ roomId: 5, spawns: [0] }]);
    expect(d.rooms.cleared).toContain(6);
  });

  it('floor world (RoomProgress.presentation \'floor\'): the ground is the world\'s whole floor — replaced, never listed twice', () => {
    const d = { ...sampleRunDoc(), presentation: 'floor' as const };
    // The floor world holds the two saved items (rooms 10 and 8); a checkpoint in room 3 hands them back with the rest.
    const once = recordRoom(d, floorProgress({}), d.ground, carry);
    expect(once.ground.map((g) => `${g.item.uid}@${g.roomId}`)).toEqual(d.ground.map((g) => `${g.item.uid}@${g.roomId}`));
    const again = recordRoom(once, floorProgress({}), d.ground, carry);
    expect(again.ground).toHaveLength(2);
    // Picked up in another room → gone from the save (the world's ground is the truth).
    expect(recordRoom(d, floorProgress({}), [d.ground[0]], carry).ground.map((g) => g.roomId)).toEqual([10]);
    // A 'floor' RunDoc resumed as CHAMBERS (floorView off, R19) reports chamber worlds: their checkpoints merge per room.
    expect(recordRoom(d, progress({ killedSpawns: [0, 2] }), [], carry).ground.map((g) => g.roomId)).toEqual([10, 8]);
  });

  it('floor world: `current` follows the hero (room, arrival, door) with its kills; the room left keeps its own', () => {
    const l = fixtureLayout(2);
    expect(l.edges.find((e) => e.id === 3)).toMatchObject({ a: 3, b: 4, kind: 'door' });
    const d = { ...sampleRunDoc(), presentation: 'floor' as const };
    // The hero walked 3 → 4 through edge 3 and killed plan spawn 1 there (room 3: spawns 0 and 2 dead, the rest alive).
    const moved = floorProgress({ roomId: 4, fromDoor: 3, killedSpawns: [1], rooms: [{ roomId: 3, cleared: false, killedSpawns: [0, 2] }, { roomId: 4, cleared: false, killedSpawns: [1] }] });
    const n = recordRoom(d, moved, d.ground, carry);
    expect(n.current).toEqual({ roomId: 4, fromDoor: 3, arrival: 'door', visit: 1, killedSpawns: [1] });
    expect(n.rooms.killed).toEqual([{ roomId: 3, spawns: [0, 2] }]);
    expect(n.rooms.visited).toContain(4);
    // Room 3 unchanged by this world (not in p.rooms): its kills still come from the doc's current room.
    expect(recordRoom(d, { ...moved, rooms: [{ roomId: 4, cleared: false, killedSpawns: [1] }] }, d.ground, carry)).toEqual(n);
    // A resume rebuilds room 4 entered through edge 3 — as the floor world (room 3's kills in roomKills) or as chambers.
    expect(roomStartOf(n, l, 'floor')).toMatchObject({ fromDoor: 3, arrival: 'door', killedSpawns: [1], roomKills: [{ roomId: 3, spawns: [0, 2] }] });
    expect(roomStartOf(n, l, 'floor').room.id).toBe(4);
    expect(roomStartOf(n, l, 'chamber').room.id).toBe(4);
    // Room 4 cleared on the way: listed as cleared, its kills forgotten. A death in room 4 instead keeps both rooms' kills
    // at the rise (recordDeath = recordRoom + enterRoom).
    const cleared = recordRoom(d, { ...moved, cleared: true, rooms: [{ roomId: 4, cleared: true, killedSpawns: [0, 1, 2] }] }, [], carry);
    expect([cleared.current.killedSpawns, cleared.rooms.cleared.includes(4), cleared.rooms.killed]).toEqual([[], true, [{ roomId: 3, spawns: [0, 2] }]]);
    const dead = recordDeath(d, moved, d.ground, 0, carry);
    expect(dead.current).toMatchObject({ roomId: 0, arrival: 'respawn', killedSpawns: [] });
    expect(dead.rooms.killed).toEqual([{ roomId: 3, spawns: [0, 2] }, { roomId: 4, spawns: [1] }]);
  });

  it('recordDeath keeps the room of death\'s kills, rises at the entry (respawn) with the risen carry, counts the death', () => {
    const full: HeroCarry = { lifeFrac: 1, rage: 0, potions: 3, potionFill: 0, dodgeCharges: 2, dodgeRecharge: 0, slotCooldowns: [0, 0, 0], powerCooldowns: {} };
    const d = recordDeath(sampleRunDoc(), progress({ killedSpawns: [0, 2] }), [], 0, full);
    expect(d).toEqual(sampleRunDoc({ deathInRoom: true }));
  });

  it('nextFloor resets the floor (ground lost, floorStats reset, floorsCleared + 1); shift / replan; rescueGround Rare+ first', () => {
    const l3 = fixtureLayout(3);
    const n = nextFloor(sampleRunDoc(), l3, carry);
    expect([n.floor, n.ground, n.rooms.visited, n.current.roomId, n.current.arrival, n.stats.floorsCleared]).toEqual([3, [], [l3.entry], l3.entry, 'entry', 2]);
    expect(n.floorStats).toEqual(emptyExpeditionStats());
    const sh = shiftRunDoc(sampleRunDoc(), fixtureLayout(2), { ...V, contentHash: 'new' });
    expect([sh.contentHash, sh.rooms.cleared, sh.ground, sh.current.roomId, sh.stats.kills]).toEqual(['new', [], [], 0, 41]);
    const rp = replanRunDoc(sampleRunDoc({ deathInRoom: true }), { ...V, encounterVersion: 2 });
    expect([rp.encounterVersion, rp.rooms.killed, rp.rooms.cleared.length]).toEqual([2, [], 6]);
    const hero = newHeroDoc('h-rescue', 1, 0);
    const ground = sampleRunDoc().ground;
    const r = rescueGround(hero, [...ground, ...ground]);
    expect([r.rescued, r.lost]).toEqual([2, 0]);
    expect(r.hero.recovered.map((i) => i.rarity)).toEqual(['rare', 'common']);
    const many = Array.from({ length: RECOVERED_MAX + 3 }, (_, k) => ({ ...ground[1], item: { ...ground[1].item, uid: `r${String(k).padStart(13, '0')}` } }));
    expect(rescueGround(hero, many)).toMatchObject({ rescued: RECOVERED_MAX, lost: 3 });
  });

  it('rescueGround that overflows keeps Rare+ first: RECOVERED_MAX Commons listed BEFORE one Rare lose a Common, never the Rare (QA Q28)', () => {
    const hero = newHeroDoc('h-rescue', 1, 0);
    const [rare, common] = sampleRunDoc().ground;
    expect([rare.item.rarity, common.item.rarity]).toEqual(['rare', 'common']);
    const commons = Array.from({ length: RECOVERED_MAX }, (_, k) => ({ ...common, item: { ...common.item, uid: `c${String(k).padStart(13, '0')}` } }));
    const ground = [...commons, rare];
    const r = rescueGround(hero, ground);
    expect([r.rescued, r.lost]).toEqual([RECOVERED_MAX, 1]);
    const kept = r.hero.recovered.map((i) => i.uid);
    expect(kept).toContain(rare.item.uid);
    const lost = ground.map((g) => g.item).filter((i) => !kept.includes(i.uid));
    expect(lost.map((i) => i.rarity)).toEqual(['common']);
    // With `recovered` already holding RECOVERED_MAX − 1 items, the one free place goes to the Rare listed last.
    const nearlyFull = { ...hero, recovered: commons.slice(1).map((g) => g.item) };
    const r2 = rescueGround(nearlyFull, [{ ...common, item: { ...common.item, uid: 'c9999999999999' } }, rare]);
    expect([r2.rescued, r2.lost]).toEqual([1, 1]);
    expect(r2.hero.recovered.at(-1)?.uid).toBe(rare.item.uid);
  });
});

describe('meta/forge.ts (C): costs FINAL (enhanceItem is real since C, tests/meta-forge.test.ts)', () => {
  it('enhanceCost(n) = 10 n² Ash + max(0, n − 5) Embers for n in 1..10, else null; canEnhance reasons', () => {
    expect(enhanceCost(1)).toEqual({ ash: 10, embers: 0 });
    expect(enhanceCost(6)).toEqual({ ash: 360, embers: 1 });
    expect(enhanceCost(10)).toEqual({ ash: 1000, embers: 5 });
    expect([enhanceCost(0), enhanceCost(11), enhanceCost(2.5)]).toEqual([null, null, null]);
    const it3 = sampleInc2Item('enhanced3');
    expect(canEnhance(it3, { ash: 160, embers: 0, tears: 0 })).toEqual({ ok: true, cost: { ash: 160, embers: 0 } });
    expect(canEnhance(it3, { ash: 159, embers: 0, tears: 0 })).toEqual({ ok: false, reason: 'Need 160 Grave Ash' });
    expect(canEnhance({ ...it3, enhance: 5 }, { ash: 9999, embers: 0, tears: 0 })).toEqual({ ok: false, reason: 'Need 1 Oath Embers' });
    expect(canEnhance(sampleInc2Item('enhanced10'), { ash: 9999, embers: 99, tears: 0 })).toEqual({ ok: false, reason: 'Already +10' });
    // Replaced stub (C): an unknown uid is refused with its own reason, never the W0 stub text.
    expect(enhanceItem(newHeroDoc('h', 1, 0), newAccountDoc(), 'x')).toEqual({ ok: false, reason: 'Unknown item' });
    expect(ENHANCE_STUB_REASON).toBe('Not available in this build');
  });
});

describe('persist/run.ts and the ProfileService Inc 2 members (C)', () => {
  it('the run store key is hc.run.<id> (hc.dev.run.<id> for debug saves)', () => {
    expect(runKey('h1')).toBe('hc.run.h1');
    expect(runKey('h1', 'hc.dev.')).toBe('hc.dev.run.h1');
  });

  it('replaced stub (C): createProfileService implements every expedition member and fills the Inc 2 view members', () => {
    const p = createProfileService({ storage: new MemoryStorage() });
    for (const m of ['beginExpedition', 'resumeExpedition', 'expedition', 'checkpoint', 'runInfo', 'noteDeath', 'enterFloor', 'completeFloor', 'endExpedition'] as const) {
      expect(typeof p[m], m).toBe('function');
    }
    p.load();
    const v = p.view();
    // A fresh hero: Descent I only, no saved expedition, no ended one; the starter weapon is not salvageable and Enhance +1
    // costs 10 Ash, so no Forge action yet (the absent-member defaults of meta/types.ts, now explicit).
    expect(v.progress).toEqual({ descentsUnlocked: 1, floorsCleared: 0, runs: 0, deaths: 0 });
    expect([v.expedition, v.lastExpedition, v.forgeAvailable]).toEqual([null, null, false]);
    expect(v.enhanceQuote!(v.equipped.weapon!.uid)).toMatchObject({ from: 0, to: 1, cost: { ash: 10, embers: 0 }, affordable: false, blocked: 'Need 10 Grave Ash' });
    expect(v.salvageQuote!([])).toMatchObject({ uids: [], blocked: 'Nothing to salvage' });
  });
});

describe('shared fixtures (C after W0): runDoc.ts and chapelProfileView', () => {
  it('sampleRunDoc / restRunDoc are consistent with the authored floor 2 and with roomStartOf', () => {
    const l = fixtureLayout(2);
    for (const d of [sampleRunDoc(), sampleRunDoc({ deathInRoom: true }), restRunDoc()]) {
      for (const id of [...d.rooms.visited, ...d.rooms.cleared, d.current.roomId]) expect(l.rooms.some((r) => r.id === id), `room ${id}`).toBe(true);
      expect(d.rooms.visits.every((n) => Number.isInteger(n) && n >= 0)).toBe(true);
      expect(d.current.visit).toBe(d.rooms.visits[d.current.roomId]);
      expect(() => roomStartOf(d, l)).not.toThrow();
      for (const g of d.ground) {
        const r = l.rooms.find((x) => x.id === g.roomId)!;
        expect(g.x >= 1 + 16 * r.cell.cx && g.x < 1 + 16 * (r.cell.cx + r.cells.w), `ground x in room ${g.roomId}`).toBe(true);
      }
    }
    expect(l.edges.find((e) => e.id === 11)).toMatchObject({ a: 10, b: 3, kind: 'door' });
    expect(restRunDoc().floorStats).toEqual(emptyExpeditionStats());
  });

  it('chapelProfileView: progress, a saved expedition, the last expedition, Forge quotes; overrides', () => {
    const v = chapelProfileView();
    expect(v.progress).toEqual({ descentsUnlocked: 2, floorsCleared: 4, runs: 9, deaths: 2 });
    expect(v.expedition).toMatchObject({ descent: 1, floor: 2, chamber: 8, roomsTotal: 12, shifted: false });
    expect(v.lastExpedition?.end).toBe('gate');
    expect(v.forgeAvailable).toBe(true);
    const rare = v.bag.find((i) => i?.rarity === 'rare')!;
    expect(v.enhanceQuote!(rare.uid)).toMatchObject({ from: 0, to: 1, cost: { ash: 10, embers: 0 }, affordable: true, blocked: null });
    expect(v.enhanceQuote!(rare.uid)!.after?.enhance).toBe(1);
    expect(v.enhanceQuote!('nope')).toBeNull();
    const q = v.salvageQuote!(v.bag.filter((i): i is NonNullable<typeof i> => !!i).map((i) => i.uid));
    expect(q.uids.length).toBeGreaterThan(0);
    expect(q.refused.map((r) => r.reason)).toContain('Favourite');
    expect(v.salvageQuote!([])).toMatchObject({ blocked: 'Nothing to salvage' });
    expect(chapelProfileView({ expedition: null, saveHealth: 'failing' }).expedition).toBeNull();
    expect(chapelProfileView({ saveHealth: 'failing' }).salvageQuote!([rare.uid]).blocked).toMatch(/Saving is failing/);
    expect(sampleProfileView().progress).toBeUndefined();
    expect(recoveredProfileView().recovered.map((i) => i.rarity)).toEqual(['rare', 'magic', 'magic']);
  });
});
