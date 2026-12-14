import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Deps } from "./generate.ts";
import { readPage } from "./liveCheck.ts";
import { composio, gemini, groq, modelList, tavily, tavilyExtract, type Llm } from "./providers.ts";
import { Attempt } from "./schema.ts";

export const GEMINI_MODELS = "gemini-3.6-flash,gemini-3.5-flash,gemini-3.1-flash-lite";

export async function readAttempt(slug: string): Promise<Attempt | null> {
  try {
    return Attempt.parse(JSON.parse(await readFile(join(process.cwd(), "data", "attempts", `${slug}.json`), "utf8")));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
}

/** The real services, built from server-side environment variables. */
export function depsFromEnv(env: NodeJS.ProcessEnv = process.env, timeoutMs = 90_000): Deps {
  if (!env.TAVILY_API_KEY) throw new Error("Set TAVILY_API_KEY");
  const llms: Llm[] = [];
  if (env.GEMINI_API_KEY)
    for (const model of modelList(env.GEMINI_MODEL || GEMINI_MODELS)) llms.push(gemini(env.GEMINI_API_KEY, model, fetch, timeoutMs));
  if (env.GROQ_API_KEY) llms.push(groq(env.GROQ_API_KEY, env.GROQ_MODEL || "openai/gpt-oss-120b"));
  if (!llms.length) throw new Error("Set GEMINI_API_KEY or GROQ_API_KEY");
  return {
    search: tavily(env.TAVILY_API_KEY),
    extract: tavilyExtract(env.TAVILY_API_KEY),
    read: readPage,
    llms,
    composio: env.COMPOSIO_API_KEY ? composio(env.COMPOSIO_API_KEY) : undefined,
    attempt: readAttempt,
  };
}
