import { NOT_PUBLISHED } from "./finalize.ts";
import type { Access, Audience, Claim, Guide } from "./schema.ts";
import { applies, verdict, type Situation, type Verdict } from "./verdict.ts";

// Plain words for the codes, shared by the pages and the Markdown copy.
export const GATE_NAMES = {
  payment: "Payment", sales_call: "Sales call", id_check: "ID check", captcha: "CAPTCHA",
  provider_review: "Provider review", domain_verification: "Domain verification",
};
export const WHO: Record<Audience, string> = { team: "your own team", customers: "customers", public: "the public" };
export const DATA: Record<Access, string> = { sign_in: "sign-in only", read: "reading data", read_sensitive: "reading sensitive data", write: "writing data" };
export const DEFAULT_SITUATION: Situation = { audience: "customers", access: "read" };

export const TIER: Record<Verdict["tier"], string> = {
  "partner-gated": "You need to talk to the provider first",
  "review-gated": "The provider has to review your app",
  gated: "There is at least one gate",
  "no-gate-found": "No gate found in the pages we read",
  unknown: "Not settled: we could not tell whether review is needed",
  "no-oauth": "The provider does not offer OAuth",
};

export function answer(guide: Guide, s: Situation) {
  const v = verdict(guide, s);
  const time = (c: Claim) => (c.label !== "unverified" && applies(c, s) ? c.text : NOT_PUBLISHED);
  return {
    ...v,
    title: TIER[v.tier],
    gates: v.found.map((k) => GATE_NAMES[k as keyof typeof GATE_NAMES]),
    open: v.unknown.map((k) => GATE_NAMES[k as keyof typeof GATE_NAMES]),
    // "No gate" for plain reading must not hide one that appears with sensitive data.
    more: (["read_sensitive", "write"] as const)
      .filter((access) => access !== s.access && verdict(guide, { ...s, access }).found.some((k) => !v.found.includes(k)))
      .map((access) => DATA[access]),
    first: time(guide.timeToFirstConnection),
    production: time(guide.timeToProduction),
  };
}
