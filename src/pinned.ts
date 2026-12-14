import type { Access, Audience, GateKind } from "./schema.ts";

// A claim written by hand. It passes the same checks as a model's claim against the freshly read page,
// so it drops to unverified if the provider changes the wording.
export type Fact = { text: string; evidence: { url: string; quote: string }; appliesTo: { audiences: Audience[]; access: Access[] } };
type Pin = { pages: string[]; skip?: RegExp; gate?: Fact & { kind: GateKind }; timeToProduction?: Fact; gotchas?: Fact[] };

const outsiders: Audience[] = ["customers", "public"];
const slackLimits = "https://docs.slack.dev/changelog/2025/05/29/rate-limit-changes-for-non-marketplace-apps";
const slackReview = "https://docs.slack.dev/slack-marketplace/slack-marketplace-review-guide";
const hubspotCap = "https://developers.hubspot.com/changelog/new-marketplace-distribution-app-install-limits";
const hubspotListing = "https://developers.hubspot.com/docs/apps/developer-platform/list-apps/listing-your-app/app-marketplace-listing-requirements";
const googleRestricted = "https://developers.google.com/identity/protocols/oauth2/production-readiness/restricted-scope-verification";

// Official pages that search tends to miss, and the facts on them that change the answer.
export const PINNED: Record<string, Pin> = {
  slack: {
    pages: [slackLimits, slackReview],
    gate: {
      kind: "provider_review",
      text: "Apps distributed outside the Slack Marketplace (unlisted apps) can only read message history at 1 request per minute, 15 messages at a time.",
      evidence: { url: slackLimits, quote: "This rate limit reduction will apply only to applications that are commercially distributed outside of the Marketplace (also called “unlisted” apps). It will immediately impact affect new unlisted applications and new installations of existing unlisted non-Marketplace applications. The new rate limits will be updated to allow 1 request per minute and will return a maximum of 15 objects per request." },
      appliesTo: { audiences: outsiders, access: ["read", "read_sensitive"] },
    },
    timeToProduction: {
      text: "Marketplace review: up to 10 business days for the preliminary part, then up to 10 weeks for the functional review of a new app.",
      evidence: { url: slackReview, quote: "the preliminary part of the review takes up to 10 business days to receive feedback, while the functional review takes up to 10 weeks for new submissions" },
      appliesTo: { audiences: outsiders, access: [] },
    },
  },
  hubspot: {
    pages: [hubspotCap, hubspotListing],
    gate: {
      kind: "provider_review",
      text: "Apps created on, or moved to, developer platform 2025.2 are capped at 25 installs until they are listed on the HubSpot Marketplace.",
      evidence: { url: hubspotCap, quote: "apps that are created or migrated to version 2025.2 are capped at 25 installs until they are listed on the HubSpot Marketplace." },
      appliesTo: { audiences: outsiders, access: [] },
    },
    timeToProduction: {
      text: "Listing review: the initial review is completed within 10 business days of submitting.",
      evidence: { url: hubspotListing, quote: "the HubSpot Ecosystem Quality team will complete an initial review within 10 business days." },
      appliesTo: { audiences: outsiders, access: [] },
    },
  },
  gmail: {
    pages: [
      googleRestricted,
      "https://support.google.com/cloud/answer/13465431",
      "https://developers.google.com/workspace/gmail/api/auth/scopes",
    ],
    // Another Google product with its own rules.
    skip: /developers\.google\.com\/health\//,
    gotchas: [
      {
        text: "Restricted Gmail data that reaches or passes through a server needs a security assessment by a Google-approved third party, every year.",
        evidence: { url: googleRestricted, quote: "Apps accessing restricted data from or through a third-party server must undergo an annual security assessment by a Google-approved third party." },
        appliesTo: { audiences: outsiders, access: ["read_sensitive", "write"] },
      },
    ],
    timeToProduction: {
      text: "Restricted-scope verification can take several weeks. No exact number is published on this page.",
      evidence: { url: googleRestricted, quote: "the restricted scopes verification process can potentially take several weeks to complete." },
      appliesTo: { audiences: outsiders, access: ["read_sensitive", "write"] },
    },
  },
};
