import type { Claim, Guide } from "./schema.ts";

// Being listed in a directory is extra visibility. It gates a launch only if unlisted apps are held back.
const LISTING = /\blist(ed|ing)\b|marketplace|app directory|app store|app gallery/i;
const UNLISTED = /\b(unlisted|unpublished|non-marketplace|not (yet )?(listed|published|distributed)|outside (of )?the marketplace|until [^.]{0,40}listed|(not|n['’]t) [^.]{0,30}marketplace)\b/i;
const HELD_BACK = /\b(cap(ped|s)?|limit\w*|restrict\w*|cannot|can['’]t|can only|only be|blocked|up to|maximum)\b/i;
const DURATION = /\d|\b(minutes?|hours?|days?|weeks?|months?|immediate(ly)?|instant(ly)?|right away|as soon as|same day)\b/i;

export const NOT_PUBLISHED = "Not published in the pages we read.";
// "Listing is not required" mentions the marketplace without being a listing review.
const NOT_NEEDED = /\b(not (required|needed)|optional|without being listed|no (review|listing))\b/i;
// Needed before people outside your organisation can use the app: that is a launch gate, listed or not.
const OUTSIDERS = /\b(beyond|outside) (of )?your (own )?(organi[sz]ation|workspace|team)|users in any [^.]{0,30}workspace/i;
const NO_GATE = "No page we read says an app that is not listed is restricted.";

const about = (c: Claim) => `${c.text} ${c.evidence?.quote ?? ""}`;
export const restrictsUnlisted = (c: Claim) => UNLISTED.test(about(c)) && HELD_BACK.test(about(c));
const onlyListing = (text: string, c: Claim) => LISTING.test(text) && !restrictsUnlisted(c) && !NOT_NEEDED.test(about(c)) && !OUTSIDERS.test(about(c));

const blank = (text: string): Claim => ({ text, evidence: null, appliesTo: { audiences: [], access: [] }, label: "unverified" });

const ask = {
  first: (app: string) => `Ask ${app}: can a new OAuth app connect a test account right away, or is there a waiting step first?`,
  production: (app: string) =>
    `Ask ${app}: how long from submitting a new OAuth app until people outside our organisation can use it, what is reviewed, and is a listing required?`,
};

// App or publisher verification covers anyone outside your organisation, customers included.
const VERIFICATION = /(publisher|app|oauth)[ -]verification/i;
const withCustomers = (g: Guide["gates"][number]): Guide["gates"][number] => {
  const { audiences } = g.claim.appliesTo;
  if (g.status !== "found" || !VERIFICATION.test(about(g.claim)) || !audiences.includes("public") || audiences.includes("customers")) return g;
  return { ...g, claim: { ...g.claim, appliesTo: { ...g.claim.appliesTo, audiences: ["customers", ...audiences] } } };
};

// Who may get a refresh token is not a review of the app.
const aboutTokens = (g: Guide["gates"][number]) => g.kind === "provider_review" && /refresh[ _-]?token/i.test(about(g.claim));

// A price is a cost to know about, not a gate, when the same sentence offers a free way in.
const freeToo = (g: Guide["gates"][number]) => g.kind === "payment" && g.status === "found" && /\bfree\b|\(paid\)/i.test(g.claim.evidence?.quote ?? "");

// A provider saying its agent programme costs nothing does not say what an ordinary app costs.
const agentsOnly = (g: Guide["gates"][number]) => g.kind === "payment" && g.status === "not_found" && /\bagents?\b/i.test(about(g.claim));

// Redirects, tokens and test calls are code, so an agent does them. A person signs in and clicks.
const AGENT_WORK = /^(send|redirect|handle|exchange|implement|build|receive|read|refresh|call|make|test|fetch)\b|token exchange|api call|redirect (the )?user|authorization request|get (the |an )?access token/i;
const TEST_STEP = /\btest\b|api call/i;

function tidySteps(steps: Guide["steps"]): Guide["steps"] {
  let tested = false;
  return steps.flatMap((s) => {
    if (TEST_STEP.test(s.title)) {
      if (tested) return [];
      tested = true;
    }
    return [AGENT_WORK.test(s.title) ? { ...s, actor: "agent" as const } : s];
  });
}

/** Rules that need no model, so they can also be re-applied to a saved guide. */
export function finalize(guide: Guide): Guide {
  const milestones: Claim[] = [...(guide.milestones ?? [])];
  const addMilestone = (c: Claim) => {
    if (c.label !== "unverified" && !milestones.some((m) => m.evidence?.quote === c.evidence?.quote)) milestones.push(c);
  };

  const costs: Claim[] = [];
  const gates = guide.gates.map(withCustomers).map((g) => {
    if (freeToo(g)) {
      costs.push(g.claim);
      return { kind: g.kind, status: "unknown" as const, claim: blank("No page we read settles this.") };
    }
    if (aboutTokens(g) || agentsOnly(g)) return { kind: g.kind, status: "unknown" as const, claim: blank("No page we read settles this.") };
    if (g.claim.label === "unverified" || !onlyListing(about(g.claim), g.claim)) return g;
    addMilestone(g.claim);
    return { kind: g.kind, status: "unknown" as const, claim: blank(NO_GATE) };
  });

  // If unlisted apps are held back, the listing review is the way to launch.
  const listingGates = gates.some((g) => g.status === "found" && restrictsUnlisted(g.claim));
  const time = (claim: Claim, question: string): Claim => {
    // A review time on a marketplace page is the time to be listed, not the time to launch.
    const listing = !listingGates && claim.label !== "unverified" && onlyListing(`${about(claim)} ${claim.evidence?.url ?? ""}`, claim);
    if (listing) addMilestone(claim);
    if (listing || claim.label === "unverified" || !DURATION.test(claim.evidence?.quote ?? ""))
      return { ...blank(NOT_PUBLISHED), why: claim.why, ask: question };
    return claim;
  };
  const timeToFirstConnection = time(guide.timeToFirstConnection, ask.first(guide.app));
  const timeToProduction = time(guide.timeToProduction, ask.production(guide.app));

  const steps = tidySteps(guide.steps);
  const shown = [
    ...gates.map((g) => g.claim), timeToFirstConnection, timeToProduction,
    ...steps, ...costs, ...guide.gotchas, ...guide.blockers.map((b) => b.whatToDo), ...milestones,
  ];
  const count = (label: Claim["label"]) => shown.filter((c) => c.label === label).length;
  return {
    ...guide,
    // A provider with its own sign-in has not been shown to offer "no sign-in".
    supportsOAuth: guide.flow && guide.supportsOAuth === "no" ? "unknown" : guide.supportsOAuth,
    gates,
    gotchas: [...costs, ...guide.gotchas],
    milestones,
    steps,
    timeToFirstConnection,
    timeToProduction,
    stats: { ...guide.stats, claims: shown.length, sourced: count("sourced"), community: count("community"), unverified: count("unverified") },
  };
}
