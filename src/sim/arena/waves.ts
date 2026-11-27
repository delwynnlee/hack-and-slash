/**
 * Combat-laboratory wave table, exactly as docs/M1_COMBAT_SPEC.md "Waves" lists them. Entries spawn
 * in the listed order (fodder first, elites last) over ~2 s. Flavour lines are shown under the
 * "Wave N" banner.
 */
export interface WaveEntry {
  defId: string;
  count: number;
  elite?: boolean;
  /** Replaces the base name (elites keep their modifier prefix). */
  title?: string;
  /** Extra visual scale (the Vigil captain towers over his knights). */
  visScale?: number;
}

export interface WaveDef {
  /** Banner title ("Wave N" unless the wave is named). */
  title: string;
  flavour: string;
  entries: WaveEntry[];
}

export const LAB_WAVES: readonly WaveDef[] = [
  {
    title: 'Wave 1',
    flavour: 'The husks claw their way up through the ash.',
    entries: [{ defId: 'husk', count: 3 }],
  },
  {
    title: 'Wave 2',
    flavour: 'More of the hollow dead answer the bell.',
    entries: [{ defId: 'husk', count: 6 }],
  },
  {
    title: 'Wave 3',
    flavour: 'A cultist tends the pyre. Close the distance.',
    entries: [{ defId: 'husk', count: 4 }, { defId: 'ash_cultist', count: 1 }],
  },
  {
    title: 'Wave 4',
    flavour: 'A Grave Knight raises his shield. Flank him, or break it.',
    entries: [{ defId: 'husk', count: 3 }, { defId: 'grave_knight', count: 1 }],
  },
  {
    title: 'Wave 5',
    flavour: 'Gorehounds. Put a pillar between you and the charge.',
    entries: [{ defId: 'husk', count: 2 }, { defId: 'gorehound', count: 2 }],
  },
  {
    title: 'Wave 6',
    flavour: 'A Bone Caller wakes the yard. Silence it first.',
    entries: [{ defId: 'grave_knight', count: 2 }, { defId: 'ash_cultist', count: 1 }, { defId: 'bone_caller', count: 1 }],
  },
  {
    title: 'Wave 7',
    flavour: 'The swarm thickens. Something stronger walks among them.',
    entries: [{ defId: 'husk', count: 7 }, { defId: 'ash_cultist', count: 2 }, { defId: 'husk', count: 1, elite: true }],
  },
  {
    title: 'Wave 8',
    flavour: 'Hounds and fire, and a knight who will not kneel.',
    entries: [{ defId: 'gorehound', count: 2 }, { defId: 'ash_cultist', count: 2 }, { defId: 'grave_knight', count: 1, elite: true }],
  },
  {
    title: 'Wave 9',
    flavour: 'Two callers, two shields, and the endless dead.',
    entries: [{ defId: 'husk', count: 6 }, { defId: 'grave_knight', count: 2 }, { defId: 'bone_caller', count: 2 }],
  },
  {
    title: 'The Ashen Vigil',
    flavour: 'Wave 10. The captain keeps his last watch. End it.',
    entries: [
      { defId: 'husk', count: 4 },
      { defId: 'gorehound', count: 2 },
      { defId: 'ash_cultist', count: 2 },
      { defId: 'bone_caller', count: 1 },
      { defId: 'grave_knight', count: 1, elite: true, title: 'Vigil Captain', visScale: 1.12 },
    ],
  },
];

/** Total enemies a wave spawns (summons not included). */
export function waveSize(wave: WaveDef): number {
  let n = 0;
  for (const e of wave.entries) n += e.count;
  return n;
}
