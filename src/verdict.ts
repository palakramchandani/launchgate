import type { Access, Audience, Claim, Guide } from "./schema.ts";

export type Situation = { audience: Audience; access: Access };
export type Verdict = {
  tier: "partner-gated" | "review-gated" | "gated" | "no-gate-found" | "unknown" | "no-oauth";
  found: string[];
  unknown: string[];
};

export const applies = (c: Claim, s: Situation) =>
  (c.appliesTo.audiences.length === 0 || c.appliesTo.audiences.includes(s.audience)) &&
  (c.appliesTo.access.length === 0 || c.appliesTo.access.includes(s.access));

// Computed in code from the gates, so the page toggles work without calling a model again.
export function verdict(guide: Guide, s: Situation): Verdict {
  const found: string[] = [];
  const unknown: string[] = [];
  for (const g of guide.gates) {
    if (g.status === "unknown") unknown.push(g.kind);
    else if (g.status === "found" && applies(g.claim, s)) found.push(g.kind);
  }
  const tier: Verdict["tier"] =
    guide.supportsOAuth === "no" ? "no-oauth"
    : found.includes("sales_call") ? "partner-gated"
    : found.includes("provider_review") ? "review-gated"
    : found.length ? "gated"
    : unknown.includes("provider_review") ? "unknown"
    : "no-gate-found";
  return { tier, found, unknown };
}
