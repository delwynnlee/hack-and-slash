/**
 * Node access for the harness without @types/node (the project tsconfig only loads vite/client
 * types, and tests/ is type-checked): environment variables and writing the report file.
 */
interface NodeProcessLike { env: Record<string, string | undefined> }

/** process.env when running under Node (vitest), else an empty object. */
export const env: Record<string, string | undefined> =
  (globalThis as unknown as { process?: NodeProcessLike }).process?.env ?? {};

/** Write a UTF-8 text file (path relative to the working directory). */
export async function writeTextFile(path: string, text: string): Promise<string> {
  const fsId = 'node:fs', pathId = 'node:path';
  const fs = (await import(/* @vite-ignore */ fsId)) as { writeFileSync(p: string, d: string): void };
  const nodePath = (await import(/* @vite-ignore */ pathId)) as { resolve(...s: string[]): string };
  const full = nodePath.resolve(path);
  fs.writeFileSync(full, text);
  return full;
}
