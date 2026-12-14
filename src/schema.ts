import { z } from "zod";

export const AUDIENCES = ["team", "customers", "public"] as const;
export const ACCESS = ["sign_in", "read", "read_sensitive", "write"] as const;
export const GATES = ["payment", "sales_call", "id_check", "captcha", "provider_review", "domain_verification"] as const;

export type Audience = (typeof AUDIENCES)[number];
export type Access = (typeof ACCESS)[number];
export type GateKind = (typeof GATES)[number];

// Which developers a fact applies to. Empty list = everyone.
export const AppliesTo = z.object({
  audiences: z.array(z.enum(AUDIENCES)).default([]),
  access: z.array(z.enum(ACCESS)).default([]),
});

export const Evidence = z.object({ url: z.string(), quote: z.string() });

// What the model is allowed to write. It never assigns its own evidence label.
export const DraftClaim = z.object({
  text: z.string().min(1),
  evidence: Evidence.nullable().default(null),
  appliesTo: AppliesTo.default({ audiences: [], access: [] }),
});

export const Draft = z.object({
  supportsOAuth: z.enum(["yes", "no", "unknown"]),
  oauthEvidence: Evidence.nullable().default(null),
  gates: z.array(
    z.object({ kind: z.enum(GATES), status: z.enum(["found", "not_found", "unknown"]), claim: DraftClaim }),
  ),
  timeToFirstConnection: DraftClaim,
  timeToProduction: DraftClaim,
  steps: z
    .array(
      DraftClaim.extend({
        title: z.string(),
        actor: z.enum(["agent", "human"]),
        doneWhen: z.string(),
      }),
    )
    .min(1),
  gotchas: z.array(DraftClaim).default([]),
  blockers: z.array(z.object({ problem: z.string(), whatToDo: DraftClaim })).default([]),
});
export type Draft = z.infer<typeof Draft>;
export type DraftClaim = z.infer<typeof DraftClaim>;

// tested   = recorded in a real setup attempt (never set by a model)
// sourced  = quote found on an official page AND the checker agrees it supports the claim
// community = same, but the page is not the provider's
// unverified = everything else
// Raise when a change to the reading rules makes a saved guide worth rebuilding.
export const RULES = 3;

export type Label = "tested" | "sourced" | "community" | "unverified";

export const Attempt = z.object({
  date: z.string(),
  done: z.array(z.string()),
  stoppedAt: z.string().nullable(),
  gate: z.enum(GATES).nullable(),
  nextAction: z.string(),
  // Set to true only when a real call with the new credentials succeeded.
  liveCheckPassed: z.boolean(),
  facts: z.array(z.string()).default([]),
  startedAt: z.string().optional(),
  humanSteps: z.array(z.string()).optional(), // where a person had to step in
  // What the live token response showed. Yes or no only, never values.
  token: z
    .object({ expiresIn: z.enum(["yes", "no"]), refreshToken: z.enum(["yes", "no"]), refreshWorked: z.enum(["yes", "no", "not tried"]) })
    .optional(),
});
export type Attempt = z.infer<typeof Attempt>;

// why says which check an unverified claim failed.
export type Why = "no_quote" | "quote_not_on_page" | "checker_rejected" | "checker_unavailable";
// ask is the question to put to the provider when it publishes no answer.
export type Claim = DraftClaim & { label: Label; why?: Why; ask?: string };

export type Guide = {
  slug: string;
  app: string;
  checkedOn: string;
  officialDomains: string[];
  supportsOAuth: Draft["supportsOAuth"];
  composio: { toolkit: string | null; authGuideUrl: string | null; status: "managed" | "not_managed" | "unknown"; apps: { id: string; isDefault: boolean }[] };
  gates: { kind: GateKind; status: "found" | "not_found" | "unknown"; claim: Claim }[];
  milestones: Claim[]; // optional, such as a marketplace listing
  timeToFirstConnection: Claim;
  timeToProduction: Claim;
  steps: (Claim & { title: string; actor: "agent" | "human"; doneWhen: string; copy?: [string, string][] })[];
  gotchas: Claim[];
  blockers: { problem: string; whatToDo: Claim }[];
  attempt: Attempt | null;
  sources: string[];
  rules?: number; // which version of the reading rules built it
  docsFound?: boolean; // an official sign-in page was read
  flow?: { standard: false; terms: string[]; url: string } | null; // set when it is not ordinary OAuth 2.0
  liveChecks?: { url: string; ok: boolean; detail: string }[]; // were the relied-on pages live?
  // How many claims survived each check, to show where evidence is lost.
  stats: { pages: number; claims: number; quoted: number; onPage: number; sourced: number; community: number; unverified: number };
  model: string;
};
