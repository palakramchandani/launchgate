import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Guide } from "./schema.ts";
import type { Store } from "./store.ts";

const folder = () => join(process.cwd(), "data", "guides");
export const validSlug = (slug: string) => /^[a-z0-9-]{1,60}$/.test(slug);

// Guides committed to the repository, which work without a database.
export async function fileGuide(slug: string): Promise<Guide | null> {
  if (!validSlug(slug)) return null;
  try {
    return JSON.parse(await readFile(join(folder(), `${slug}.json`), "utf8"));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
}

export async function findGuide(slug: string, store: Store | null): Promise<Guide | null> {
  if (!validSlug(slug)) return null;
  // If the database cannot be read, the page is "not found" and not a crash.
  return (await fileGuide(slug)) ?? (await store?.get(slug).catch(() => null)) ?? null;
}

export async function allGuides(store: Store | null): Promise<Guide[]> {
  const names = (await readdir(folder())).filter((n) => n.endsWith(".json"));
  const files = (await Promise.all(names.map((n) => fileGuide(n.slice(0, -5))))).filter((g) => !!g);
  // A database problem must not take the library down.
  const saved = await store?.list().catch(() => [] as Guide[]);
  return [...files, ...(saved ?? []).filter((g) => !files.some((f) => f.slug === g.slug))];
}
