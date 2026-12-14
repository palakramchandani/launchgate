import { mkdirSync, writeFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { depsFromEnv } from "./deps.ts";
import { generate } from "./generate.ts";
import { ACCESS, AUDIENCES } from "./schema.ts";
import { withLiveChecks } from "./serve.ts";
import { verdict } from "./verdict.ts";

const input = process.argv.slice(2).join(" ");
if (!input) throw new Error('Usage: npm run guide -- "Calendly"');

const guide = await withLiveChecks(
  await generate(input, {
    ...depsFromEnv(),
    emit: (step) => console.log("•", step),
    onPages: (slug, pages) => {
      mkdirSync("data/cache", { recursive: true });
      writeFileSync(`data/cache/${slug}.json`, JSON.stringify(pages));
    },
  }),
);

await mkdir("data/guides", { recursive: true });
await writeFile(`data/guides/${guide.slug}.json`, JSON.stringify(guide, null, 2));
console.log(`Saved data/guides/${guide.slug}.json`);
console.log("Claims:", JSON.stringify(guide.stats));
for (const audience of AUDIENCES)
  for (const access of ACCESS) console.log(audience, access, "->", verdict(guide, { audience, access }).tier);
