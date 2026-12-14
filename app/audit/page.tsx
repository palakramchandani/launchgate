import { readFile } from "node:fs/promises";
import { join } from "node:path";
import apps from "../../data/apps.json";
import { readAttempt } from "../../src/deps.ts";
import { allGuides } from "../../src/library.ts";
import { slugify } from "../../src/generate.ts";
import { storeFromEnv } from "../../src/store.ts";
import { AuditView } from "./AuditView.tsx";

export const dynamic = "force-dynamic";

const read = async (file: string) => JSON.parse(await readFile(join(process.cwd(), "data", file), "utf8"));

export default async function Page() {
  const guides = (await allGuides(storeFromEnv())).sort((a, b) => a.app.localeCompare(b.app));
  const attempts = Object.fromEntries(
    (await Promise.all(guides.map(async (g) => [g.slug, await readAttempt(g.slug)] as const))).filter(([, a]) => a),
  );
  const made = new Set(guides.map((g) => g.slug));
  return (
    <AuditView guides={guides} attempts={attempts as never} others={apps.filter((a) => !made.has(slugify(a))).length}
      corrections={await read("audit.json")} checks={await read("checks.json")} />
  );
}
