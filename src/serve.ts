import { createHash } from "node:crypto";
import { hasDocs } from "./discover.ts";
import { generate, NoDocs, parseInput, slugify, type Deps } from "./generate.ts";
import { fileGuide, findGuide } from "./library.ts";
import { checkLink, type Get } from "./liveCheck.ts";
import { type Guide, RULES } from "./schema.ts";
import type { Store } from "./store.ts";

export type Event = { type: "step"; text: string } | { type: "done"; slug: string } | { type: "error"; text: string };

export const hashIp = (ip: string, salt: string) => createHash("sha256").update(`${salt}:${ip}`).digest("hex").slice(0, 32);

export const validInput = (input: unknown): input is string =>
  typeof input === "string" && /^[\p{L}\p{N} .:\/&'+_()-]{2,100}$/u.test(input.trim());

// What a visitor sees: progress, never a service's error text.
export const publicStep = (step: string) =>
  step.includes(" failed (") || step.endsWith("trying the next model") ? "A model was busy or out of free quota, trying another"
  : step.startsWith("Composio check failed") ? "Could not check Composio"
  : step.startsWith("Could not read the pinned") ? "Could not read some official pages"
  : step;

const REFUSED = {
  busy: "Someone is already generating this app. Try again in a few minutes.",
  ip_limit: "You have used today's free generations. Saved guides are still open to you.",
  day_limit: "Today's free generations are used up. Saved guides are still open to you.",
};

/** Adds a live check of the provider pages the guide relies on. */
export async function withLiveChecks(guide: Guide, fetchStatus?: Get): Promise<Guide> {
  const claims = [...guide.gates.map((g) => g.claim), guide.timeToFirstConnection, guide.timeToProduction, ...guide.steps, ...guide.gotchas];
  const urls = [...new Set(claims.filter((c) => c.label === "sourced").map((c) => c.evidence!.url))].slice(0, 8);
  return { ...guide, liveChecks: await Promise.all(urls.map((u) => checkLink(u, guide.officialDomains, fetchStatus))) };
}

export async function serveGeneration(
  input: unknown,
  ipHash: string,
  options: { store: Store; deps: () => Deps; emit: (e: Event) => void; perIp: number; perDay: number; fetchStatus?: Get },
) {
  const { store, emit } = options;
  if (!validInput(input)) return emit({ type: "error", text: "Enter an app name or website, up to 100 characters." });
  const slug = slugify(parseInput(input).name);
  if (!slug) return emit({ type: "error", text: "Enter an app name or website." });

  let run: number | undefined;
  try {
    const saved = await findGuide(slug, store);
    // A generated guide without the provider's docs, or built by older rules, is worth another try.
    // Guides committed to the repository are served as they are.
    const current = saved && hasDocs(saved) && (saved.rules === RULES || (await fileGuide(slug)));
    if (current) return emit({ type: "done", slug });
    const claimed = await store.claim(slug, ipHash, options.perIp, options.perDay);
    if (claimed.result !== "ok") return emit({ type: "error", text: REFUSED[claimed.result] });
    run = claimed.id;
    const guide = await generate(input, { ...options.deps(), emit: (step) => emit({ type: "step", text: publicStep(step) }) });
    emit({ type: "step", text: "Checking the official pages are live" });
    await store.save(await withLiveChecks(guide, options.fetchStatus));
    emit({ type: "done", slug: guide.slug });
  } catch (e) {
    console.error("generation failed:", (e as Error).message.slice(0, 500));
    const message = (e as Error).message;
    emit({
      type: "error",
      text: e instanceof NoDocs ? `${message}. Try the company's website or its developer documentation address.`
        : message.startsWith("All models failed") ? "The free models are all busy or out of quota. Try again later."
        : "Something went wrong while generating. Nothing was saved. Try again in a few minutes.",
    });
  } finally {
    if (run !== undefined) await store.finish(run).catch(() => {});
  }
}
