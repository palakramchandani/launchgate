import { mkdirSync, writeFileSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { generate } from "./generate.ts";
import { composio, gemini, groq, modelList, tavily, tavilyExtract, type Llm } from "./providers.ts";
import { Attempt, ACCESS, AUDIENCES } from "./schema.ts";
import { verdict } from "./verdict.ts";

const env = process.env;
const input = process.argv.slice(2).join(" ");
if (!input) throw new Error('Usage: npm run guide -- "Calendly"');
if (!env.TAVILY_API_KEY) throw new Error("Set TAVILY_API_KEY in .env");

const llms: Llm[] = [];
const GEMINI_MODELS = "gemini-3.6-flash,gemini-3.5-flash,gemini-3-flash-preview,gemini-3.1-flash-lite";
if (env.GEMINI_API_KEY)
  for (const model of modelList(env.GEMINI_MODEL || GEMINI_MODELS)) llms.push(gemini(env.GEMINI_API_KEY, model));
if (env.GROQ_API_KEY) llms.push(groq(env.GROQ_API_KEY, env.GROQ_MODEL || "openai/gpt-oss-120b"));
if (!llms.length) throw new Error("Set GEMINI_API_KEY or GROQ_API_KEY in .env");

const guide = await generate(input, {
  search: tavily(env.TAVILY_API_KEY),
  extract: tavilyExtract(env.TAVILY_API_KEY),
  llms,
  composio: env.COMPOSIO_API_KEY ? composio(env.COMPOSIO_API_KEY) : undefined,
  attempt: async (slug) => {
    try {
      return Attempt.parse(JSON.parse(await readFile(`data/attempts/${slug}.json`, "utf8")));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw e;
    }
  },
  emit: (step) => console.log("•", step),
  onPages: (slug, pages) => {
    mkdirSync("data/cache", { recursive: true });
    writeFileSync(`data/cache/${slug}.json`, JSON.stringify(pages));
  },
});

await mkdir("data/guides", { recursive: true });
await writeFile(`data/guides/${guide.slug}.json`, JSON.stringify(guide, null, 2));
console.log(`Saved data/guides/${guide.slug}.json`);
console.log("Claims:", JSON.stringify(guide.stats));
for (const audience of AUDIENCES)
  for (const access of ACCESS) console.log(audience, access, "->", verdict(guide, { audience, access }).tier);
