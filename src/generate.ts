import { z } from "zod";
import { extractApiFacts, stepsFromFacts } from "./apiFacts.ts";
import { htmlToText } from "./pageText.ts";
import { brandName, classifyFlow, developerHosts, isAuthPage, mentionedDocDomains, namedDomains, showsSignIn } from "./discover.ts";
import { finalize } from "./finalize.ts";
import { PINNED } from "./pinned.ts";
import type { Composio, Extract, Llm, Page, Search } from "./providers.ts";
import { checkPrompt, domainPrompt, renderPages, writePrompt } from "./prompts.ts";
import { type Attempt, type Claim, Draft, type DraftClaim, type GateKind, GATES, RULES, type Guide, type Label, type Why } from "./schema.ts";
import { selectPassages } from "./passages.ts";
import { bareName, host, isOfficial, isRelated, officialDomains, quoteOnPage, registrable } from "./verify.ts";

export type Deps = {
  search: Search;
  extract?: Extract;
  read?: (url: string, domains: string[]) => Promise<string | null>; // a page's own HTML
  llms: Llm[]; // tried in order
  composio?: Composio;
  attempt?: (slug: string) => Promise<Attempt | null>;
  emit?: (step: string) => void;
  today?: string;
  onPages?: (slug: string, pages: Page[]) => void; // lets the CLI keep what was read
};

const REQUIREMENT: Record<GateKind, string> = {
  payment: "the developer to pay a fee or buy a plan",
  sales_call: "talking to sales or joining a partner programme",
  id_check: "a check of who the developer or company is, such as an ID document, business papers or a verified partner account (checking the app's name, logo or domain does not count)",
  captcha: "solving a CAPTCHA",
  provider_review: "the provider to review and approve the app",
  domain_verification: "proof that the developer owns a domain",
};
// The quote for a gate has to name the thing it is a gate for.
const NAMES: Record<GateKind, RegExp> = {
  payment: /\b(fees?|charges?d?|paid|pay(ment)?|pric(e|ing)|cost|billing|subscri\w+)\b|\$\d/i,
  sales_call: /\b(sales|partner\w*|contact us|request access)\b/i,
  id_check: /identi|verif|\bpartner\b|passport|government|business (document|registration)/i,
  captcha: /captcha|not a robot/i,
  provider_review: /review|approv|verif|assess|certif/i,
  domain_verification: /verif\w*[^.]{0,80}domain|domain[^.]{0,80}verif|website ownership|search console|\bDNS\b/i,
};
const VERIFICATION = /(publisher|app|oauth)[ -]verification/i;
// Ruling a gate out needs words that actually rule it out.
const DENIES = /\b(no|not|never|without|free|optional)\b|n['’]t\b/i;

export const slugify = (s: string) =>
  s.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);

// Accepts "Calendly" or "https://calendly.com".
export function parseInput(input: string) {
  const trimmed = input.trim().slice(0, 100);
  const looksLikeSite = /^(https?:\/\/)?[a-z0-9-]+(\.[a-z0-9-]+)+(\/.*)?$/i.test(trimmed);
  if (!looksLikeSite) return { name: trimmed, domain: null };
  const domain = registrable(trimmed);
  return { name: (domain && bareName(domain)) || trimmed, domain };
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
        const issue = parsed.error.issues[0];
        errors.push(`${llm.name}: wrong format at ${issue?.path.join(".") || "top level"}`);
      } catch (e) {
        errors.push(`${llm.name}: ${(e as Error).message}`);
        break;
      }
    }
    deps.emit?.(`${llm.name} failed (${errors.at(-1)?.slice(llm.name.length + 2, 200)})`);
  }
  throw new Error(`All models failed. ${errors.join(" | ")}`);
}

export class NoDocs extends Error {
  constructor(app: string) {
    super(`We couldn't find the setup docs for ${app}`);
  }
}

export async function generate(input: string, deps: Deps): Promise<Guide> {
  const emit = deps.emit ?? (() => {});
  const { name, domain: typedDomain } = parseInput(input);
  const slug = slugify(name);
  if (!slug) throw new Error("Enter an app name or website");

  emit("Checking Composio");
  const found = await deps.composio?.(name).catch((e: Error) => {
    emit(`Composio check failed: ${e.message}`);
    return null;
  });
  const composio = found ?? { toolkit: null, closeNames: [], authGuideUrl: null, appUrl: null, status: "unknown" as const, apps: [] };
  if (composio.closeNames.length) emit(`No Composio toolkit is called exactly "${name}". Close names: ${composio.closeNames.join(", ")}`);

  emit("Finding the official site");
  const brand = brandName(name);
  const known = typedDomain ?? (composio.appUrl ? registrable(composio.appUrl) : null);
  let domains = known ? officialDomains([known]) : [];

  // A domain named after the company is taken as it is; otherwise the model chooses from what was seen.
  const pickDomains = async (found: Page[]) => {
    const { seen, named } = namedDomains(name, found);
    if (named.length === 1) return officialDomains(named);
    const choices = named.length ? named : seen;
    if (!choices.length) return [];
    const picked = await ask(deps, z.object({ domains: z.array(z.string()) }), () => domainPrompt(name, choices));
    // Only accept domains that actually appear in the results.
    const chosen = picked.value.domains.filter((d) => choices.includes(d));
    return officialDomains(chosen.length ? chosen : named);
  };

  const first = await deps.search(`${brand} developer API OAuth docs`, domains);
  if (!domains.length) domains = await pickDomains(first);
  if (!domains.length) {
    emit("Searching again for the official developer site");
    const again = await deps.search(`${brand} developer portal API documentation`);
    first.push(...again);
    domains = await pickDomains(again);
  }

  emit("Reading setup, review and limit pages");
  const only = domains.length ? developerHosts(domains) : undefined;
  const results = await Promise.all([
    deps.search(`${brand} create OAuth app client ID redirect URI scopes`, only),
    deps.search(`${brand} OAuth app review verification required before other users can install or publish`, only),
    deps.search(`${brand} unverified app user limit restricted scopes security assessment fee domain verification`, only),
    deps.search(`${brand} unlisted app not in marketplace installation limits restrictions`, only),
    deps.search(`${brand} app review how long does approval take rejected`),
  ]);
  // No official sign-in page yet: ask for it in other words before giving up.
  if (![first, ...results].some((r) => r.some((p) => isAuthPage(p, domains)))) {
    emit("No official sign-in page yet, searching again");
    results.unshift(
      await deps.search(`${brand} API authentication login access token documentation`, only),
      await deps.search(`${brand} OAuth login redirect flow`, only),
    );
  }
  // Still no page that shows how a token is obtained: follow the documentation address the company's own pages point to.
  if (![first, ...results].some((r) => r.some((p) => isAuthPage(p, domains) && showsSignIn(p)))) {
    const elsewhere = mentionedDocDomains([first, ...results].flat(), domains);
    if (elsewhere.length) {
      emit(`The official pages point to ${elsewhere.join(", ")}, reading it`);
      const linked = await deps.search(`${brand} API authentication login access token documentation`, developerHosts(elsewhere));
      // It must name the company back.
      const theirs = elsewhere.filter((d) => linked.some((p) => registrable(p.url) === d && p.text.toLowerCase().includes(brand.toLowerCase())));
      if (theirs.length) {
        domains = [...domains, ...theirs];
        results.unshift(linked);
      }
    }
  }

  const pin = PINNED[slug];
  if (pin && deps.extract) {
    const read = await deps.extract(pin.pages).catch((e: Error) => {
      emit(`Could not read the pinned official pages: ${e.message}`);
      return [];
    });
    results.unshift(...read.map((p) => [p]));
  }
  const pages: Page[] = [];
  // Sign-in pages go in even when they rank low.
  const batches = [first, ...results];
  for (const p of [...batches.flatMap((r) => r.filter((x) => isAuthPage(x, domains)).slice(0, 2)), ...batches.flatMap((r) => r.slice(0, 3))]) {
    if (p.text && host(p.url) && !pin?.skip?.test(p.url) && !/deprecat/i.test(p.url) && (pin?.pages.includes(p.url) || isRelated(p, brand, domains)) && !pages.some((x) => x.url === p.url)) pages.push(p);
  }
  // Text extractors drop addresses, tables and code samples, so read the sign-in pages directly too.
  const SIGN_IN = /oauth|auth|log-?in|sign-?in|token|session/i;
  const readDirectly = async (list: Page[]) =>
    Promise.all(
      list.filter((p) => isOfficial(p.url, domains) && (SIGN_IN.test(p.url) || isAuthPage(p, domains))).slice(0, 6).map(async (p) => {
        const html = await deps.read?.(p.url, domains).catch(() => null);
        const text = html ? htmlToText(html) : "";
        if (text.length > 300) p.text = `${text}\n${p.text}`;
      }),
    );
  await readDirectly(pages);
  const signInPages = () => pages.filter((p) => isAuthPage(p, domains));
  let facts = extractApiFacts(signInPages(), domains);
  if (deps.read && domains.length && (!facts.login || !facts.token)) {
    const more = (await deps.search(`${brand} API login URL access token request URL`, developerHosts(domains)))
      .filter((p) => isOfficial(p.url, domains) && !pages.some((x) => x.url === p.url))
      .slice(0, 4);
    await readDirectly(more);
    pages.push(...more);
    facts = extractApiFacts(signInPages(), domains);
  }
  const authPages = pages.filter((p) => isAuthPage(p, domains) || pin?.pages.includes(p.url));
  // Without the provider's own sign-in page there is nothing to base a verdict on.
  if (!authPages.length) throw new NoDocs(name);

  deps.onPages?.(slug, pages);
  emit(`Writing the guide from ${pages.length} pages`);
  const official = (url: string) => isOfficial(url, domains);
  const flow = classifyFlow(authPages);
  const { value: draft, model } = await ask(deps, Draft, (max) =>
    writePrompt(name, renderPages(selectPassages(pages, max, official)), flow?.terms),
  );

  // Hand-written facts go in before the checks, so they are checked like any other claim.
  if (pin?.gate) {
    const { kind, ...fact } = pin.gate;
    draft.gates = [{ kind, status: "found", claim: fact }, ...draft.gates.filter((g) => g.kind !== kind)];
  }
  if (pin?.timeToProduction) draft.timeToProduction = { ...pin.timeToProduction };
  if (pin?.steps) draft.steps = pin.steps.map((f) => ({ ...f }));
  draft.gotchas.unshift(...(pin?.gotchas ?? []).map((f) => ({ ...f })));

  // Who a pinned fact applies to was decided by hand, so the checker judges only the sentence.
  const pinned = new Set([pin?.gate, pin?.timeToProduction, ...(pin?.gotchas ?? []), ...(pin?.steps ?? [])].flatMap((f) => (f ? [f.evidence.quote] : [])));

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
  // The checker must judge the gate itself, not only the sentence written under it.
  const says = new Map<DraftClaim, string>(
    draft.gates
      // A pinned gate was chosen by hand, so the checker only has to confirm its sentence.
      .filter((g) => g.status !== "unknown" && g.claim.evidence?.quote !== pin?.gate?.evidence.quote)
      .map((g) => [g.claim, `The provider ${g.status === "found" ? "requires" : "does not require"} ${REQUIREMENT[g.kind]}. ${g.claim.text}`]),
  );

  emit(`Asking the checker about ${onPage.length} of ${claims.length} claims`);
  const supported = new Set<DraftClaim>();
  let checked = false;
  if (onPage.length) {
    const Result = z.object({ results: z.array(z.object({ id: z.number(), supported: z.boolean() })) });
    try {
      const { value } = await ask(deps, Result, () =>
        checkPrompt(onPage.map((c, id) => ({ id, claim: says.get(c) ?? c.text, appliesOnlyTo: pinned.has(c.evidence!.quote) ? { audiences: [], access: [] } : c.appliesTo, quote: c.evidence!.quote }))),
      );
      checked = true;
      for (const r of value.results) if (r.supported && onPage[r.id]) supported.add(onPage[r.id]);
    } catch {
      emit("Checker unavailable, so nothing is marked as sourced");
    }
  }

  const label = (c: DraftClaim): Label =>
    !supported.has(c) ? "unverified" : official(c.evidence!.url) ? "sourced" : "community";
  const why = (c: DraftClaim): Why =>
    !c.evidence ? "no_quote" : !onPage.includes(c) ? "quote_not_on_page" : checked ? "checker_rejected" : "checker_unavailable";
  const done = <C extends DraftClaim>(c: C): C & Claim => {
    const l = label(c);
    return { ...c, label: l, ...(l === "unverified" ? { why: why(c) } : {}) };
  };

  const gates: Guide["gates"] = GATES.map((kind) => {
    const g = draft.gates.find((x) => x.kind === kind);
    if (!g) {
      return { kind, status: "unknown", claim: { text: "Not checked.", evidence: null, appliesTo: { audiences: [], access: [] }, label: "unverified" } };
    }
    const claim = done(g.claim);
    const quote = claim.evidence?.quote ?? "";
    const offTopic = (g.status === "found" && !pinned.has(quote) && !NAMES[kind].test(quote)) || (g.status === "not_found" && !DENIES.test(quote));
    // Some requirements only exist once people outside your team use the app.
    if (g.status === "found" && !claim.appliesTo.audiences.length) {
      const about = `${claim.text} ${quote} ${claim.evidence?.url ?? ""}`;
      if (VERIFICATION.test(about)) claim.appliesTo = { ...claim.appliesTo, audiences: ["customers", "public"] };
    }
    // A sentence under an open gate reads like an answer, so only keep one that claimed an answer.
    if (g.status === "unknown" || claim.label === "unverified" || offTopic) {
      return { kind, status: "unknown", claim: { ...claim, label: "unverified", text: "No page we read settles this." } };
    }
    // Found or ruled out both need the provider's own words.
    return { kind, status: claim.label === "sourced" ? g.status : "unknown", claim };
  });

  const oauthSourced = quoteOnPage(draft.oauthEvidence, pages) && official(draft.oauthEvidence!.url);

  const steps = draft.steps.map(done);
  const gotchas = draft.gotchas.map(done);
  const blockers = draft.blockers.map((b) => ({ problem: b.problem, whatToDo: done(b.whatToDo) }));
  const stats = { pages: pages.length, claims: 0, quoted: claims.filter((c) => c.evidence).length, onPage: onPage.length, sourced: 0, community: 0, unverified: 0 };

  // When the pages give both addresses, the path is written from them and not by the model.
  const built = pin?.steps ? null : stepsFromFacts(facts);
  const checkedFact = <C extends Claim>(c: C): C => (c.label === "sourced" && !quoteOnPage(c.evidence, pages) ? { ...c, label: "unverified" } : c);
  const path = built && {
    steps: built.steps.map(checkedFact),
    // An unconfirmed model warning would sit next to, and often contradict, what the page says.
    gotchas: [...built.gotchas.map(checkedFact), ...gotchas.filter((c) => c.label !== "unverified")],
  };

  return finalize({
    slug,
    app: name,
    docsFound: true,
    rules: RULES,
    flow,
    checkedOn: deps.today ?? new Date().toISOString().slice(0, 10),
    officialDomains: domains,
    supportsOAuth: oauthSourced ? draft.supportsOAuth : "unknown",
    composio: { toolkit: composio.toolkit, authGuideUrl: composio.authGuideUrl, status: composio.status, apps: composio.apps },
    gates,
    milestones: [],
    timeToFirstConnection: done(draft.timeToFirstConnection),
    timeToProduction: done(draft.timeToProduction),
    steps: path?.steps ?? steps,
    gotchas: path?.gotchas ?? gotchas,
    blockers,
    attempt: (await deps.attempt?.(slug)) ?? null,
    sources: pages.map((p) => p.url),
    stats,
    model,
  });
}
