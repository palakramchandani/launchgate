import { z } from "zod";
import type { Composio, Llm, Page, Search } from "./providers.ts";
import { checkPrompt, domainPrompt, renderPages, writePrompt } from "./prompts.ts";
import { type Attempt, type Claim, Draft, type DraftClaim, GATES, type Guide, type Label } from "./schema.ts";
import { host, onDomain, quoteOnPage } from "./verify.ts";

export type Deps = {
  search: Search;
  llms: Llm[]; // tried in order
  composio?: Composio;
  attempt?: (slug: string) => Promise<Attempt | null>;
  emit?: (step: string) => void;
  today?: string;
};

export const slugify = (s: string) =>
  s.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);

// Accepts "Calendly" or "https://calendly.com".
export function parseInput(input: string) {
  const trimmed = input.trim().slice(0, 100);
  const looksLikeSite = /^(https?:\/\/)?[a-z0-9-]+(\.[a-z0-9-]+)+(\/.*)?$/i.test(trimmed);
  if (!looksLikeSite) return { name: trimmed, domain: null };
  const domain = host(trimmed.startsWith("http") ? trimmed : `https://${trimmed}`);
  return { name: domain?.split(".")[0] ?? trimmed, domain };
}

async function ask<T>(deps: Deps, schema: z.ZodType<T>, build: (maxChars: number) => string) {
  const errors: string[] = [];
  for (const llm of deps.llms) {
    let feedback = "";
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const parsed = schema.safeParse(await llm.json(build(llm.maxInputChars) + feedback));
        if (parsed.success) return { value: parsed.data, model: llm.name };
        feedback = `\n\nYour last reply did not match the format: ${parsed.error.message.slice(0, 600)}`;
        errors.push(`${llm.name}: wrong format`);
      } catch (e) {
        errors.push(`${llm.name}: ${(e as Error).message}`);
        break;
      }
    }
    deps.emit?.(`${llm.name} failed (${errors.at(-1)?.slice(llm.name.length + 2, 200)})`);
  }
  throw new Error(`All models failed. ${errors.join(" | ")}`);
}

export async function generate(input: string, deps: Deps): Promise<Guide> {
  const emit = deps.emit ?? (() => {});
  const { name, domain: typedDomain } = parseInput(input);
  const slug = slugify(name);
  if (!slug) throw new Error("Enter an app name or website");

  emit("Checking Composio");
  const found = await deps.composio?.(name.toLowerCase().replace(/[^a-z0-9_]/g, "")).catch((e: Error) => {
    emit(`Composio check failed: ${e.message}`);
    return null;
  });
  const composio = found ?? { appUrl: null, status: "unknown" as const, apps: [] };

  emit("Finding the official site");
  let domain = typedDomain ?? (composio.appUrl ? host(composio.appUrl) : null);
  const first = await deps.search(`${name} OAuth app developer documentation`, domain ? [domain] : undefined);
  if (!domain) {
    const hosts = [...new Set(first.map((p) => host(p.url)).filter((h): h is string => !!h))];
    const picked = await ask(deps, z.object({ domain: z.string().nullable() }), () => domainPrompt(name, hosts));
    // Only accept a domain that actually appears in the results.
    const d = picked.value.domain;
    domain = d && first.some((p) => onDomain(p.url, d)) ? d : null;
  }

  emit("Reading setup, review and limit pages");
  const results = await Promise.all([
    deps.search(`${name} create OAuth app client ID redirect URI scopes`, domain ? [domain] : undefined),
    deps.search(`${name} OAuth app review verification approval requirements unapproved limits`, domain ? [domain] : undefined),
    deps.search(`${name} OAuth app approval how long rejected developer experience`),
  ]);
  const pages: Page[] = [];
  for (const p of [first, ...results].flatMap((r) => r.slice(0, 3))) {
    if (p.text && host(p.url) && !pages.some((x) => x.url === p.url)) pages.push(p);
  }
  if (!pages.length) throw new Error(`Found no readable pages for "${name}"`);

  emit(`Writing the guide from ${pages.length} pages`);
  const { value: draft, model } = await ask(deps, Draft, (max) => writePrompt(name, renderPages(pages, max)));

  emit("Checking every quote against its page");
  const claims: DraftClaim[] = [
    ...draft.gates.map((g) => g.claim),
    draft.timeToFirstConnection,
    draft.timeToProduction,
    ...draft.steps,
    ...draft.gotchas,
    ...draft.blockers.map((b) => b.whatToDo),
  ];
  const onPage = claims.filter((c) => quoteOnPage(c.evidence, pages));

  emit(`Asking the checker about ${onPage.length} of ${claims.length} claims`);
  const supported = new Set<DraftClaim>();
  if (onPage.length) {
    const Result = z.object({ results: z.array(z.object({ id: z.number(), supported: z.boolean() })) });
    try {
      const { value } = await ask(deps, Result, () =>
        checkPrompt(onPage.map((c, id) => ({ id, claim: c.text, appliesOnlyTo: c.appliesTo, quote: c.evidence!.quote }))),
      );
      for (const r of value.results) if (r.supported && onPage[r.id]) supported.add(onPage[r.id]);
    } catch {
      emit("Checker unavailable, so nothing is marked as sourced");
    }
  }

  const label = (c: DraftClaim): Label =>
    !supported.has(c) ? "unverified" : onDomain(c.evidence!.url, domain) ? "sourced" : "community";
  const done = <C extends DraftClaim>(c: C): C & Claim => ({ ...c, label: label(c) });

  const gates: Guide["gates"] = GATES.map((kind) => {
    const g = draft.gates.find((x) => x.kind === kind);
    if (!g) {
      return { kind, status: "unknown", claim: { text: "Not checked.", evidence: null, appliesTo: { audiences: [], access: [] }, label: "unverified" } };
    }
    const claim = done(g.claim);
    // With no quote behind it, "no payment is needed" is only the model's guess. Do not print it.
    if (claim.label === "unverified") claim.text = "No page we read settles this.";
    // Found or ruled out both need the provider's own words.
    return { kind, status: claim.label === "sourced" ? g.status : "unknown", claim };
  });

  const oauthSourced = quoteOnPage(draft.oauthEvidence, pages) && onDomain(draft.oauthEvidence!.url, domain);

  return {
    slug,
    app: name,
    checkedOn: deps.today ?? new Date().toISOString().slice(0, 10),
    officialDomain: domain,
    summary: draft.summary,
    supportsOAuth: oauthSourced ? draft.supportsOAuth : "unknown",
    composio: { status: composio.status, apps: composio.apps },
    gates,
    timeToFirstConnection: done(draft.timeToFirstConnection),
    timeToProduction: done(draft.timeToProduction),
    steps: draft.steps.map(done),
    gotchas: draft.gotchas.map(done),
    blockers: draft.blockers.map((b) => ({ problem: b.problem, whatToDo: done(b.whatToDo) })),
    attempt: (await deps.attempt?.(slug)) ?? null,
    sources: pages.map((p) => p.url),
    model,
  };
}
