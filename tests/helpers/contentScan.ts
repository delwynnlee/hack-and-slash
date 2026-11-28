/**
 * Generic scan of M2 content modules (tests/content-ids.test.ts, tests/content-names.test.ts). DOM-free.
 *
 * Every module under src/content/{items,loot,dungeons,classes}/** is loaded eagerly; every EXPORT that is an
 * array of objects, or a record whose values are objects, becomes a "kind" named `<module>#<export>`
 * (e.g. 'content/items/bases.ts#BASES'). Objects contribute their string `id` (content-ids) and their displayed
 * strings (content-names: `name`, `title`, `whisper`, `sign`, and `names[0]` = a base's tier-I name).
 * Streams author content without touching these tests; the integration refreshes the id snapshot.
 */
const MODULES = import.meta.glob(
  ['../../src/content/items/**/*.ts', '../../src/content/loot/**/*.ts', '../../src/content/dungeons/**/*.ts', '../../src/content/classes/**/*.ts'],
  { eager: true },
) as Record<string, Record<string, unknown>>;

export interface ContentKind {
  /** `<module path under src>#<export name>`. */
  kind: string;
  objects: readonly Record<string, unknown>[];
}

const isObj = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v);

/** Every content export that is a list (or record) of objects. */
export function contentKinds(): ContentKind[] {
  const out: ContentKind[] = [];
  for (const [file, mod] of Object.entries(MODULES)) {
    const rel = file.replace(/^(\.\.\/)+src\//, '');
    for (const [name, value] of Object.entries(mod)) {
      let objects: Record<string, unknown>[] = [];
      if (Array.isArray(value)) objects = value.filter(isObj);
      else if (isObj(value)) {
        const vals = Object.values(value);
        if (vals.length > 0 && vals.every(isObj)) objects = vals as Record<string, unknown>[];
      }
      if (objects.length > 0) out.push({ kind: `${rel}#${name}`, objects });
    }
  }
  return out.sort((a, b) => (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0));
}

/** The string ids of a kind's objects (objects without a string `id` are skipped). */
export function idsOf(k: ContentKind): string[] {
  return k.objects.map((o) => o.id).filter((id): id is string => typeof id === 'string');
}

/** Displayed strings of one content object: name, title, whisper, sign, and names[0] (tier I). */
export function displayedStrings(o: Record<string, unknown>): string[] {
  const out: string[] = [];
  for (const f of ['name', 'title', 'whisper', 'sign']) if (typeof o[f] === 'string') out.push(o[f] as string);
  const names = o.names;
  if (Array.isArray(names) && typeof names[0] === 'string') out.push(names[0]);
  return out;
}
