/**
 * Static import graph of src/** (tests/arch-boundaries.test.ts). DOM-free, dependency-free.
 *
 * Every `import … from '…'`, `export … from '…'`, side-effect `import '…'` and inline `import('…')` (a type
 * position in this code base) of a .ts file is an edge; comments are stripped first (string-aware), so JSDoc
 * examples never count. Package specifiers are ignored. A relative specifier resolves like TypeScript's Bundler
 * resolution: as written, `+ '.ts'`, `/index.ts`, and a `.js` / `.mjs` / `.cjs` suffix mapped to `.ts`
 * (`'./x.js'` → `x.ts`). A relative specifier that resolves to no .ts file and is not an asset (CSS, JSON,
 * images, audio, fonts …) is reported in `unresolved`, and tests/arch-boundaries.test.ts fails on it, so an
 * import can never slip past the boundary rules by its spelling.
 */
import { fs, path } from './node';

const { readdirSync, readFileSync, statSync, existsSync } = fs;

export interface ImportEdge {
  /** Repo-relative posix path of the importing file, e.g. 'src/ui/UiManager.ts'. */
  from: string;
  /** Repo-relative posix path of the imported .ts file. */
  to: string;
  /** `import type` / `export type`, every named specifier `type X`, or an inline `import('…')` type. */
  typeOnly: boolean;
}

/** Remove // and /* *\/ comments, keeping string and template literals intact. */
export function stripComments(src: string): string {
  let out = '';
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    const d = src[i + 1];
    if (c === '/' && d === '/') {
      while (i < n && src[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && d === '*') {
      i += 2;
      while (i < n && !(src[i] === '*' && src[i + 1] === '/')) i++;
      i += 2;
      continue;
    }
    if (c === '\'' || c === '"' || c === '`') {
      const q = c;
      out += c;
      i++;
      while (i < n && src[i] !== q) {
        if (src[i] === '\\') { out += src[i] + (src[i + 1] ?? ''); i += 2; continue; }
        if (q !== '`' && src[i] === '\n') break;
        out += src[i];
        i++;
      }
      if (i < n) { out += src[i]; i++; }
      continue;
    }
    out += c;
    i++;
  }
  return out;
}

const STATIC = /\b(import|export)\s+(type\s+)?(?:([\w*{}\s,$]+?)\s+from\s+)?['"]([^'"\n]+)['"]/g;
const INLINE = /\bimport\(\s*['"]([^'"\n]+)['"]\s*\)/g;

/** Every .ts file under `dir` (recursively), absolute paths. */
export function listTs(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) out.push(...listTs(p));
    else if (name.endsWith('.ts')) out.push(p);
  }
  return out;
}

/** Non-TypeScript files a relative import may name (Vite assets); they are not edges. */
const ASSET = /\.(css|json|png|jpe?g|gif|webp|avif|svg|ico|wav|mp3|ogg|m4a|woff2?|ttf|otf|txt|html|glsl|wgsl|webmanifest)$/i;

/** Resolve a relative specifier to a repo-relative .ts path (TypeScript Bundler rules), or null. */
function resolveTs(root: string, fromFile: string, spec: string): string | null {
  if (!spec.startsWith('.')) return null;
  const base = path.resolve(path.dirname(path.join(root, fromFile)), spec.replace(/\?.*$/, ''));
  // Bundler resolution maps a `.js` (`.mjs`, `.cjs`) suffix to the TypeScript source.
  const jsMapped = /\.[mc]?js$/.test(base) ? base.replace(/\.[mc]?js$/, '.ts') : null;
  for (const cand of [base, `${base}.ts`, jsMapped, path.join(base, 'index.ts')]) {
    if (cand && cand.endsWith('.ts') && existsSync(cand) && statSync(cand).isFile()) return path.relative(root, cand).split(path.sep).join('/');
  }
  return null;
}

/** A relative import that resolves to no .ts file and is not an asset (a test failure, see the module doc). */
export interface UnresolvedImport { from: string; spec: string }

/** True when a relative specifier names an asset (CSS, JSON, image …), with or without a `?query`. */
function isAsset(spec: string): boolean {
  return ASSET.test(spec.replace(/\?.*$/, ''));
}

/**
 * Every import edge of every .ts file under `<root>/src`. Relative specifiers that resolve to no .ts file and
 * are not assets are appended to `unresolved` when given.
 */
export function importGraph(root: string, unresolved?: UnresolvedImport[]): ImportEdge[] {
  const edges: ImportEdge[] = [];
  const miss = (from: string, spec: string): void => {
    if (unresolved && spec.startsWith('.') && !isAsset(spec)) unresolved.push({ from, spec });
  };
  for (const abs of listTs(path.join(root, 'src'))) {
    const from = path.relative(root, abs).split(path.sep).join('/');
    const src = stripComments(readFileSync(abs, 'utf8'));
    for (const m of src.matchAll(STATIC)) {
      const to = resolveTs(root, from, m[4]);
      if (!to) { miss(from, m[4]); continue; }
      const clause = m[3] ?? '';
      const named = /\{([^}]*)\}/.exec(clause);
      const allTyped = !!named && !/^\s*[\w$]+\s*,/.test(clause) && named[1].split(',').map((x) => x.trim()).filter(Boolean).every((x) => x.startsWith('type '));
      edges.push({ from, to, typeOnly: !!m[2] || allTyped });
    }
    for (const m of src.matchAll(INLINE)) {
      const to = resolveTs(root, from, m[1]);
      if (to) edges.push({ from, to, typeOnly: true });
      else miss(from, m[1]);
    }
  }
  return edges;
}

/** Layer of a src path: its first directory under src ('core', 'sim', …), or 'root' for src/*.ts. */
export function layerOf(file: string): string {
  const parts = file.split('/');
  return parts.length > 2 ? parts[1] : 'root';
}
