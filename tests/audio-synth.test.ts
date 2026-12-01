import { describe, expect, it } from 'vitest';
import { AMBIENCE_IDS, createAmbienceTask } from '../src/audio/ambience/assets';
import { DRUM_BEATS, DRUM_BPM, drumLoopLength } from '../src/audio/ambience/loopRender';
import { maxWindowRms, peakAbs } from '../src/audio/dsp/buffer';
import { BAKE_ORDER, BANK_IDS, isBankId, SOUNDS } from '../src/audio/synth/catalog';
import { CEILING, renderSound, SoundRender } from '../src/audio/synth/render';
import { RATE_HI, RATE_LO, RATE_MID, type BankId } from '../src/audio/synth/types';
import type { SfxId } from '../src/sim/types';

/** Exhaustive at compile time: adding an SfxId to the contract without listing it here fails tsc. */
const ALL_SFX: Record<SfxId, true> = {
  swing_light: true, swing_heavy: true, hit_flesh: true, hit_bone: true, hit_armor: true, hit_block: true, crit: true,
  slam: true, leap_launch: true, leap_land: true, spin: true, fissure: true, shout: true, rage_full: true,
  dodge: true, potion: true, player_hurt: true, low_life: true, stagger: true,
  enemy_windup: true, enemy_charge: true, enemy_attack: true, fire_cast: true, fire_impact: true, bone_raise: true,
  death_husk: true, death_bone: true, death_heavy: true, death_beast: true, death_cultist: true,
  wave_start: true, wave_clear: true, defeat: true, ui_click: true, ui_back: true, ui_open: true,
  // M2 (W0 stub recipes, audio/synth/recipes/m2stubs.ts)
  loot_drop_common: true, loot_drop_magic: true, loot_drop_rare: true, loot_drop_legendary: true, loot_drop_mythic: true,
  loot_pickup: true, loot_gather: true, loot_reveal: true, currency_pickup: true, ui_bag_full: true, ui_equip: true,
  chest_open: true, urn_break: true, door_seal: true, door_open: true, trapdoor_reveal: true, stairs_descend: true, font_drink: true,
  level_up: true, boss_bell: true, boss_phase: true, forge_salvage: true, forge_enhance: true, forge_socket: true, forge_seal: true,
  // M2 Inc 2 W0 delta (stub recipes): the trapdoor tell's hollow footstep and the unlit room's bell (SPEC §6.9, §6.2)
  trapdoor_hollow: true, room_bell: true,
  // M2 Inc 3 W0 delta (stub recipes): the Vigil's choir rising and an ember lane igniting (SPEC §6.12)
  boss_choir: true, ember_lane: true,
};
const SFX_IDS = Object.keys(ALL_SFX) as SfxId[];

/** Sounds repeated many times per fight must have several variations. */
const FREQUENT: BankId[] = ['swing_light', 'swing_heavy', 'hit_flesh', 'hit_bone', 'hit_armor', 'hit_block', 'enemy_attack', 'death_husk', 'dodge', 'player_hurt', 'enemy_windup', 'fire_impact'];

const renders = new Map<string, Float32Array>();
function rendered(id: BankId, v: number): Float32Array {
  const key = `${id}#${v}`;
  let out = renders.get(key);
  if (!out) { out = renderSound(id, SOUNDS[id], v); renders.set(key, out); }
  return out;
}

describe('sound catalogue', () => {
  it('defines a sound for every SfxId of the simulation contract', () => {
    for (const id of SFX_IDS) {
      expect(isBankId(id)).toBe(true);
      expect(SOUNDS[id]).toBeDefined();
    }
    expect(BANK_IDS).toEqual(expect.arrayContaining([...SFX_IDS, 'layer_heavy', 'layer_crit']));
  });

  it('has sane mixing metadata', () => {
    for (const id of BANK_IDS) {
      const d = SOUNDS[id];
      expect(d.variations).toBeGreaterThanOrEqual(1);
      expect(d.variations).toBeLessThanOrEqual(4);
      expect([RATE_LO, RATE_MID, RATE_HI]).toContain(d.rate);
      expect(d.level).toBeLessThanOrEqual(0);
      expect(d.maxVoices).toBeGreaterThanOrEqual(1);
      expect(d.maxVoices).toBeLessThanOrEqual(4);
      expect(d.duration).toBeGreaterThan(0);
      expect(d.duration).toBeLessThanOrEqual(5);
    }
    for (const id of FREQUENT) expect(SOUNDS[id].variations).toBeGreaterThanOrEqual(2);
  });

  it('gives warnings and musical cues priority over hit splats and keeps cues centred', () => {
    for (const id of ['enemy_windup', 'enemy_charge'] as const) expect(SOUNDS[id].priority).toBeGreaterThan(SOUNDS.hit_flesh.priority);
    for (const id of ['wave_start', 'wave_clear', 'defeat', 'ui_click', 'ui_back', 'ui_open'] as const) {
      expect(SOUNDS[id].priority).toBeGreaterThan(SOUNDS.enemy_windup.priority);
      expect(SOUNDS[id].spatial).toBe(false);
    }
  });

  it('bakes UI first and every sound exactly once', () => {
    expect(BAKE_ORDER.slice(0, 3)).toEqual(['ui_click', 'ui_back', 'ui_open']);
    expect(new Set(BAKE_ORDER).size).toBe(BAKE_ORDER.length);
    expect([...BAKE_ORDER].sort()).toEqual([...BANK_IDS].sort());
  });
});

describe('baked sounds', () => {
  it('every variation is finite, audible, peak-limited and click-free at both ends', () => {
    for (const id of BANK_IDS) {
      const def = SOUNDS[id];
      for (let v = 0; v < def.variations; v++) {
        const buf = rendered(id, v);
        expect(buf.length).toBe(Math.ceil(def.duration * def.rate));
        for (let i = 0; i < buf.length; i++) if (!Number.isFinite(buf[i])) throw new Error(`${id}#${v}: non-finite sample at ${i}`);
        expect(peakAbs(buf), `${id}#${v} peak`).toBeLessThanOrEqual(CEILING + 1e-6);
        expect(maxWindowRms(buf, 0.05 * def.rate), `${id}#${v} loudness`).toBeGreaterThan(0.01);
        expect(Math.abs(buf[0]), `${id}#${v} start`).toBeLessThan(0.05);
        expect(Math.abs(buf[buf.length - 1]), `${id}#${v} end`).toBeLessThan(1e-3);
      }
    }
  });

  it('is deterministic for the same id and variation', () => {
    for (const id of ['hit_flesh', 'enemy_windup', 'potion'] as const) {
      const again = renderSound(id, SOUNDS[id], 1);
      expect(Array.from(again)).toEqual(Array.from(rendered(id, 1)));
    }
  });

  it('variations of the same sound actually differ', () => {
    for (const id of FREQUENT) {
      const a = rendered(id, 0), b = rendered(id, 1);
      let diff = 0;
      for (let i = 0; i < a.length; i++) diff += Math.abs(a[i] - b[i]);
      expect(diff / a.length, id).toBeGreaterThan(1e-3);
    }
  });

  it('long recipes render incrementally to the same result', () => {
    for (const id of ['defeat', 'wave_clear', 'enemy_windup'] as const) {
      const job = new SoundRender(id, SOUNDS[id], 0);
      let steps = 0;
      while (!job.step()) steps++;
      expect(steps, id).toBeGreaterThan(0);
      expect(job.output()).toHaveLength(1);
      expect(Array.from(job.output()[0])).toEqual(Array.from(rendered(id, 0)));
      expect(job.step()).toBe(true);
    }
  });

  it('heavy impacts carry more low-frequency weight than light swings', () => {
    const lowEnergy = (buf: Float32Array, sr: number): number => {
      // Energy of a 150 Hz one-pole low-passed copy relative to the whole signal.
      const a = 1 - Math.exp((-2 * Math.PI * 150) / sr);
      let y = 0, low = 0, all = 0;
      for (let i = 0; i < buf.length; i++) { y += a * (buf[i] - y); low += y * y; all += buf[i] * buf[i]; }
      return low / all;
    };
    expect(lowEnergy(rendered('slam', 0), SOUNDS.slam.rate)).toBeGreaterThan(lowEnergy(rendered('swing_light', 0), SOUNDS.swing_light.rate));
    expect(lowEnergy(rendered('layer_heavy', 0), SOUNDS.layer_heavy.rate)).toBeGreaterThan(0.3);
  });
});

describe('ambience assets', () => {
  const jumpRatio = (ch: Float32Array): number => {
    let sum = 0;
    for (let i = 1; i < ch.length; i++) sum += Math.abs(ch[i] - ch[i - 1]);
    return Math.abs(ch[0] - ch[ch.length - 1]) / (sum / (ch.length - 1));
  };

  it('bake in bounded chunks into seamless, finite loops', () => {
    for (const id of AMBIENCE_IDS) {
      const task = createAmbienceTask(id);
      let steps = 0;
      while (!task.step()) steps++;
      const out = task.output();
      expect(out.length, id).toBeGreaterThanOrEqual(1);
      expect(peakAbs(out[0]), id).toBeLessThanOrEqual(0.95);
      for (const ch of out) {
        expect(ch.length).toBe(out[0].length);
        for (let i = 0; i < ch.length; i += 97) expect(Number.isFinite(ch[i])).toBe(true);
        expect(maxWindowRms(ch, 0.05 * task.rate), id).toBeGreaterThan(0.01);
        if (id !== 'amb_bell') expect(jumpRatio(ch), `${id} loop seam`).toBeLessThan(4);
      }
      if (id === 'amb_wind' || id === 'amb_drone') {
        expect(out).toHaveLength(2);
        expect(steps).toBeGreaterThan(10);
      }
    }
  });

  it('drum loop spans two bars at the combat tempo', () => {
    const task = createAmbienceTask('amb_drum');
    while (!task.step()) { /* bake */ }
    const len = task.output()[0].length;
    expect(len).toBe(drumLoopLength(task.rate));
    expect(len / task.rate).toBeCloseTo((DRUM_BEATS * 60) / DRUM_BPM, 3);
    expect(DRUM_BPM).toBe(70);
  });
});
