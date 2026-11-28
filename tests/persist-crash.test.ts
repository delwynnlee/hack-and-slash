/**
 * Crash fault injection (SPEC §8.4; M2_PLAN §2.8 C persist-crash). A deterministic courtyard session — first
 * entry, a run start, kills with item and currency pickups, frame-spread room clears, an equip, salvages, a junk
 * mark, a menu save, the run end and a pagehide flush — runs on the REAL ProfileService over a fault-injecting
 * storage, then the profile is reloaded from what storage holds:
 *  - "fail after write k" for every k (the process dies after its k-th successful write; nothing after it lands);
 *  - "fail only write k" for every k (one transient refusal; later safe points retry).
 * After every reload: no item lost (everything held at the last successful hero write is held, unless its
 * salvage was acknowledged), no item duplicated (no uid twice, no held uid in removedUids), currency counted
 * exactly once (every pickup before the last successful hero write, plus every acknowledged salvage yield, and
 * nothing else), XP / level / run exactly as of the last successful hero write. With no fault, the reload equals
 * the final in-memory profile. ("hero saved, run write failed, re-kill" needs the RunDoc: Inc 2.)
 */
import { describe, expect, it } from 'vitest';
import { Rng } from '../src/core/rng';
import { createProfileService, type RealProfileService } from '../src/app/profile/ProfileService';
import { xpToNextLevel } from '../src/content/classes/revenant';
import type { ProfileView } from '../src/meta/types';
import type { KeyValueStorage } from '../src/persist/storage';
import { rollItem } from '../src/sim/items/roll';
import type { ItemInstance, Rarity } from '../src/sim/items/types';
import { cloneLedger } from '../src/sim/loot/ledger';
import type { LootLedger } from '../src/sim/loot/types';
import { FaultyStorage, QuotaError } from './helpers/faultyStorage';

/** Refuses exactly the `failAt`-th attempted write (1-based), once. */
class TransientStorage extends FaultyStorage {
  attempts = 0;
  constructor(private readonly failAt: number) { super(); }
  override setItem(key: string, value: string): void {
    this.attempts++;
    if (this.attempts === this.failAt) {
      this.log.push({ op: 'set', key, ok: false, chars: value.length });
      throw new QuotaError(key);
    }
    super.setItem(key, value);
  }
}

const RARITIES: Rarity[] = ['common', 'magic', 'rare', 'magic', 'common'];
const BASES = ['band', 'greathelm', 'kettle_hat', 'studded_jack', 'riding_boots', 'girdle', 'signet'];

function killDrop(i: number): ItemInstance {
  return rollItem(new Rng(1000 + i), {
    uid: `kill${String(i).padStart(10, '0')}`, rarity: RARITIES[i % RARITIES.length], itemLevel: 1 + (i % 3), source: 'kill',
    areaId: 'courtyard', areaLevel: 2, heroLevel: 1, playSec: 10 * i, baseId: BASES[i % BASES.length],
  });
}

interface Expect { held: Set<string>; currency: number; level: number; xp: number; run: number }

const heldUids = (v: ProfileView): string[] => [
  ...Object.values(v.equipped).map((i) => i!.uid), ...v.bag.filter((c): c is ItemInstance => !!c).map((c) => c.uid), ...v.recovered.map((r) => r.uid),
];
const walletTotal = (v: ProfileView): number => v.wallet.ash + v.wallet.embers * 1000 + v.wallet.tears * 1_000_000;

/** Run the session; returns the oracle of what a reload must show, and the final in-memory view. */
function session(storage: KeyValueStorage & { writtenKeys(): string[] }): { oracle: Expect; final: ProfileView; p: RealProfileService; opsBeforeFlush: number } {
  const p = createProfileService({ storage, now: () => 1_700_000_000_000, clock: () => 0, seed: () => 99 });
  const heroWrites = (): number => storage.writtenKeys().filter((k) => k.startsWith('hc.hero.')).length;
  let ledger: LootLedger | null = null;
  let level = 1;
  let xp = 0;
  let sec = 0;
  let picked = 0;           // currency picked up so far (ash + embers × 1000)
  let salvageYield = 0;     // acknowledged salvages (same weighting)
  const salvaged = new Set<string>();
  let oracle: Expect = { held: new Set(), currency: 0, level: 1, xp: 0, run: 0 };
  let kills = 0;

  const kill = (): void => {
    const i = ++kills;
    ledger!.rolledKeys.push(`cy:${ledger!.run}:p1:e${i}`);
    xp += 85;
    while (level < 20 && xp >= xpToNextLevel(level)) { xp -= xpToNextLevel(level); level++; }
    sec += 7;
    const sink = p.lootSink();
    sink.tryTakeItem(killDrop(i));
    sink.addCurrency('ash', 2 + (i % 4));
    picked += 2 + (i % 4);
    if (i % 3 === 0) { sink.addCurrency('embers', 1); picked += 1000; }
  };
  const bagUid = (pred: (it: ItemInstance) => boolean): string | null => p.view().bag.find((c): c is ItemInstance => !!c && pred(c))?.uid ?? null;
  const salvage = (uids: (string | null)[]): void => {
    const list = uids.filter((u): u is string => !!u);
    if (list.length === 0) return;
    const before = walletTotal(p.view());
    if (p.actions.salvage(list).ok) {
      salvageYield += walletTotal(p.view()) - before;
      for (const u of list) salvaged.add(u);
    }
  };
  const pump = (n: number) => (): void => { for (let i = 0; i < n; i++) p.pump(); };

  const ops: (() => void)[] = [
    () => { p.load(); },
    () => {
      const info = p.beginRun('courtyard');
      ledger = cloneLedger(info.ledger);
      p.attachWorld({ ledger: () => ledger, hero: () => ({ level, xp }), playSec: () => sec });
    },
    () => { p.savePoint('transition'); },
    kill, kill, kill,
    () => { p.savePoint('roomClear'); }, pump(3),
    kill, kill,
    () => { p.savePoint('roomClear'); }, pump(2),          // the account write is still queued…
    kill,                                                  // …and a pickup lands before it
    () => { const u = bagUid((c) => c.baseId === 'band' || c.baseId === 'signet'); if (u) p.actions.equip(u); },
    () => salvage([bagUid((c) => c.rarity === 'common' && !c.flags.favourite)]),
    () => { const u = bagUid((c) => c.rarity === 'magic'); if (u) p.actions.markJunk(u, true); },
    () => { p.savePoint('menu'); },
    kill, kill,
    () => { p.savePoint('roomClear'); }, pump(3),
    () => salvage([bagUid((c) => c.flags.junk), bagUid((c) => c.rarity === 'rare')]),
    () => { p.attachWorld(null); p.savePoint('runEnd'); },
  ];
  const record = (): void => {
    const v = p.view();
    oracle = { held: new Set(heldUids(v)), currency: picked, level, xp, run: ledger ? ledger.run : 0 };
  };
  // Nothing persisted = the same fresh hero again (the seed is fixed).
  let hw = heroWrites();
  for (const op of ops) {
    op();
    if (oracle.held.size === 0) record();       // initial state after load
    const now = heroWrites();
    if (now > hw) { record(); hw = now; }
  }
  const opsBeforeFlush = (storage as unknown as { attempts?: number; writes: number }).attempts ?? (storage as unknown as { writes: number }).writes;
  p.flushNow('pagehide');
  if (heroWrites() > hw) record();
  for (const u of salvaged) oracle.held.delete(u);
  oracle.currency += salvageYield;
  return { oracle, final: p.view(), p, opsBeforeFlush };
}

function reloadAndCheck(storage: FaultyStorage, oracle: Expect, label: string): ProfileView {
  storage.plan = {};
  const p = createProfileService({ storage, now: () => 1_700_000_000_001, clock: () => 0, seed: () => 99 });
  p.load();
  const v = p.view();
  const held = heldUids(v);
  expect(new Set(held).size, `${label}: no uid twice`).toBe(held.length);
  expect([...held].sort(), `${label}: exactly the items of the last hero write minus acknowledged salvages`).toEqual([...oracle.held].sort());
  for (const u of held) expect(p.lootSink().knownUid(u)).toBe(true);
  expect(walletTotal(v), `${label}: currency counted exactly once`).toBe(oracle.currency);
  expect([v.hero.level, v.hero.xp], `${label}: XP and level of the last hero write`).toEqual([oracle.level, oracle.xp]);
  const run = p.beginRun('courtyard').run - 1;
  expect(run, `${label}: run number of the last hero write`).toBe(oracle.run);
  return v;
}

describe('persist-crash: fault injection over the real ProfileService', () => {
  const clean = new FaultyStorage();
  const base = session(clean);
  const totalWrites = clean.writes;

  it('the clean session writes enough to exercise every write position, and reloads to its final state', () => {
    expect(totalWrites).toBeGreaterThanOrEqual(12);
    const v = reloadAndCheck(clean, base.oracle, 'no fault');
    expect(heldUids(v).sort()).toEqual(heldUids(base.final).sort());
    expect(v.wallet).toEqual(base.final.wallet);
    expect(v.equipped.ring1?.uid ?? v.equipped.ring2?.uid).toBeDefined();
  });

  it('the process dies after write k, for every k', () => {
    for (let k = 0; k <= totalWrites; k++) {
      const s = new FaultyStorage({ failAfterWrites: k });
      const { oracle } = session(s);
      reloadAndCheck(s, oracle, `die after write ${k}`);
    }
  });

  it('one transient refusal at write k, for every k: later safe points retry and nothing is lost', () => {
    for (let k = 1; k <= totalWrites + 2; k++) {
      const s = new TransientStorage(k);
      const { oracle, final, opsBeforeFlush } = session(s);
      const v = reloadAndCheck(s, oracle, `transient refusal at write ${k}`);
      // A refusal before the final flush is retried by it: the reload equals the final in-memory profile.
      if (k <= opsBeforeFlush) {
        expect(heldUids(v).sort(), `refusal ${k}: final items`).toEqual(heldUids(final).sort());
        expect(v.wallet, `refusal ${k}: final wallet`).toEqual(final.wallet);
      }
    }
  });

  it('account writes failing for a whole run while hero writes succeed: currency waits on the hero and is banked once', () => {
    const s = new FaultyStorage();
    const first = createProfileService({ storage: s, seed: () => 99 });   // the profile exists (account + hero stored)
    first.load();
    expect(first.savePoint('transition')).toBe(true);
    s.plan = { failKeys: /^hc\.account/ };
    const { oracle, final } = session(s);
    expect(final.saveHealth).toBe('failing');
    const v = reloadAndCheck(s, oracle, 'account refused');
    expect(walletTotal(v)).toBe(oracle.currency);
    // A second reload (the first one banked nothing to storage yet) still counts it once.
    const again = createProfileService({ storage: s, seed: () => 99 });
    again.load();
    expect(walletTotal(again.view())).toBe(oracle.currency);
    // Once the account can be written, the banking is persisted and the batch leaves the hero.
    again.savePoint('transition');
    const third = createProfileService({ storage: s, seed: () => 99 });
    third.load();
    expect(walletTotal(third.view())).toBe(oracle.currency);
  });
});
