/**
 * Typed access to the few Node APIs the W0 guard tests need, without @types/node (the project tsconfig loads
 * only vite/client types and type-checks tests/; same pattern as tests/balance/env.ts).
 */
export interface FsLike {
  readFileSync(p: string, enc: 'utf8'): string;
  writeFileSync(p: string, data: string): void;
  readdirSync(p: string): string[];
  statSync(p: string): { isDirectory(): boolean; isFile(): boolean; size: number };
  existsSync(p: string): boolean;
}
export interface PathLike {
  join(...parts: string[]): string;
  resolve(...parts: string[]): string;
  relative(from: string, to: string): string;
  dirname(p: string): string;
  readonly sep: string;
}

const fsId = 'node:fs';
const pathId = 'node:path';
export const fs = (await import(/* @vite-ignore */ fsId)) as FsLike;
export const path = (await import(/* @vite-ignore */ pathId)) as PathLike;

/** process.env under Node (vitest), else an empty object. */
export const env: Record<string, string | undefined> =
  (globalThis as unknown as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};

/** Absolute path of the repository root (tests/helpers/../..). */
export const REPO_ROOT: string = path.resolve(decodeURIComponent(new URL('../..', import.meta.url).pathname));
