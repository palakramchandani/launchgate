import { NOT_PUBLISHED } from "./finalize.ts";
import { ACCESS, type Access, type Audience, type Claim, type Guide } from "./schema.ts";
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

export type Who = "me" | "others";
export const UNCONFIRMED_QUESTION = "Can people outside our organisation use a new OAuth app without review or a marketplace listing?";

/** The first thing a developer reads. "Other people" means both customers and the public. */
export function launch(guide: Guide, who: Who, access: Access | "any", tested: boolean) {
  // "any" takes the most demanding case, for a page that does not ask what the app will do.
  const answers = (who === "me" ? (["team"] as const) : (["customers", "public"] as const)).flatMap((audience) =>
    (access === "any" ? [...ACCESS] : [access]).map((a) => answer(guide, { audience, access: a })),
  );
  const union = (pick: (a: (typeof answers)[number]) => string[]) => [...new Set(answers.flatMap(pick))];
  const gates = union((a) => a.gates);
  const open = union((a) => a.open);
  const ours = who === "me" && tested;
  const first = answers[0].first;
  const production = answers.map((a) => a.production).find((t) => t !== NOT_PUBLISHED) ?? NOT_PUBLISHED;
  const base = { gates, open, more: union((a) => a.more), first, production, question: null as string | null };

  if (answers[0].tier === "no-oauth" && !guide.flow) return { ...base, good: false, title: `${guide.app} does not offer OAuth` };
  if (gates.includes(GATE_NAMES.sales_call)) return { ...base, good: false, title: `You need to talk to ${guide.app} first` };
  if (gates.includes(GATE_NAMES.provider_review))
    return { ...base, good: false, title: who === "me" ? `${guide.app} has to review your app, even for your own use` : `${guide.app} has to review your app before others can use it` };
  if (gates.length) return { ...base, good: false, title: `Clear this first: ${gates.join(", ").toLowerCase()}` };
  if (ours) return { ...base, good: true, title: "You can do this today" };
  if (who === "me") return { ...base, good: false, title: "No approval found for your own use" };
  if (open.includes(GATE_NAMES.provider_review))
    return { ...base, good: false, title: tested ? "You can build it today. Approval is unconfirmed." : "Approval is unconfirmed", question: UNCONFIRMED_QUESTION };
  return { ...base, good: false, title: "No approval found in the pages we read", question: UNCONFIRMED_QUESTION };
}
