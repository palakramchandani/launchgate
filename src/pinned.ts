import type { Access, Audience, GateKind } from "./schema.ts";

// A claim written by hand. It passes the same checks as a model's claim against the freshly read page,
// so it drops to unverified if the provider changes the wording.
export type Fact = { text: string; evidence: { url: string; quote: string }; appliesTo: { audiences: Audience[]; access: Access[] } };
type Step = Fact & { title: string; actor: "agent" | "human"; doneWhen: string };
// steps, when given, replace the model's list, so the path is complete and in order.
type Pin = { pages: string[]; skip?: RegExp; gate?: Fact & { kind: GateKind }; timeToProduction?: Fact; gotchas?: Fact[]; steps?: Step[] };

const outsiders: Audience[] = ["customers", "public"];
const slackLimits = "https://docs.slack.dev/changelog/2025/05/29/rate-limit-changes-for-non-marketplace-apps";
const slackReview = "https://docs.slack.dev/slack-marketplace/slack-marketplace-review-guide";
const hubspotCap = "https://developers.hubspot.com/changelog/new-marketplace-distribution-app-install-limits";
const hubspotListing = "https://developers.hubspot.com/docs/apps/developer-platform/list-apps/listing-your-app/app-marketplace-listing-requirements";
const githubCreate = "https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/creating-an-oauth-app";
const githubAuthorize = "https://docs.github.com/en/apps/oauth-apps/building-oauth-apps/authorizing-oauth-apps";
const everyone = { audiences: [] as Audience[], access: [] as Access[] };
const fact = (url: string, quote: string, text: string): Fact => ({ text, evidence: { url, quote }, appliesTo: everyone });
const step = (title: string, actor: Step["actor"], doneWhen: string, f: Fact): Step => ({ ...f, title, actor, doneWhen });
const googleRestricted = "https://developers.google.com/identity/protocols/oauth2/production-readiness/restricted-scope-verification";

// Official pages that search tends to miss, and the facts on them that change the answer.
export const PINNED: Record<string, Pin> = {
  github: {
    pages: [githubCreate, githubAuthorize],
    // GitHub Apps and the self-hosted server edition are different products.
    skip: /using-github-apps|\/enterprise-server|google-play/,
    steps: [
      step("Register the OAuth app", "human", "The app's settings page shows a client ID.",
        fact(githubCreate, "In the left sidebar, click Developer settings. 03. In the left sidebar, click OAuth apps.", "Open Developer settings, then OAuth apps, and create a new OAuth app.")),
      step("Generate a client secret", "human", "The secret is copied into your server's environment; it is not in your code.",
        fact(githubAuthorize, "The client secret you received from GitHub for your OAuth app.", "Your app needs a client secret from GitHub.")),
      step("Get the user's consent", "human", "GitHub returns to your callback URL with a code and the same state you sent.",
        fact(githubAuthorize, "If the user accepts your request, GitHub redirects back to your site with a temporary code in a code parameter as well as the state you provided", "When the user accepts, GitHub redirects back to your site with a temporary code and the state you provided.")),
      step("Exchange the code for a token", "agent", "The response contains an access token.",
        fact(githubAuthorize, "Exchange this code for an access token:", "Exchange the temporary code for an access token.")),
      step("Test with a real API call", "agent", "GET https://api.github.com/user returns your account.",
        fact(githubAuthorize, "The access token allows you to make requests to the API on a behalf of a user.", "Use the access token to make a request to the API on behalf of the user.")),
    ],
    gotchas: [
      fact(githubCreate, "You can enter up to 10 callback URLs.", "You can enter up to 10 callback URLs."),
      fact(githubCreate, "Expire user access tokens is enabled by default.", "Expiring user access tokens is enabled by default, so your app has to handle refresh."),
      fact(githubAuthorize, "The access token expires after eight hours, and the refresh token expires after six months without use.", "An expiring access token lasts eight hours; the refresh token expires after six months without use."),
    ],
  },
  slack: {
    pages: [slackLimits, slackReview],
    gate: {
      kind: "provider_review",
      text: "Only for commercially distributed apps outside the Slack Marketplace, when newly created or newly installed: conversations.history and conversations.replies are limited to 1 request per minute, 15 messages at a time. Internal apps are not affected.",
      evidence: { url: slackLimits, quote: "We're updating the rate limits for the conversations.history and conversations.replies Web API methods methods for non-Marketplace apps. This rate limit reduction will apply only to applications that are commercially distributed outside of the Marketplace (also called “unlisted” apps). It will immediately impact affect new unlisted applications and new installations of existing unlisted non-Marketplace applications. The new rate limits will be updated to allow 1 request per minute and will return a maximum of 15 objects per request." },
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
      text: "Marketplace-distribution apps on developer platform 2025.2 are capped at 25 installs until listed on the HubSpot Marketplace. Private-distribution apps are not under this cap: they have their own limit of 10 customers (100 for Solutions Partners).",
      evidence: { url: hubspotCap, quote: "New apps created with the “marketplace” distribution type on the Developer Platform (or public apps migrated to it) are capped at 25 installs until they receive approval for the Marketplace listing." },
      appliesTo: { audiences: outsiders, access: [] },
    },
    timeToProduction: {
      text: "Listing review: the initial review is completed within 10 business days of submitting.",
      evidence: { url: hubspotListing, quote: "the HubSpot Ecosystem Quality team will complete an initial review within 10 business days." },
      appliesTo: { audiences: outsiders, access: [] },
    },
    gotchas: [
      {
        text: "Marketplace listing needs at least 3 active installs: separate HubSpot accounts, unaffiliated with your organization, with app activity in the past 30 days.",
        evidence: { url: hubspotListing, quote: "your app must have at least three active, unique installs." },
        appliesTo: { audiences: outsiders, access: [] },
      },
    ],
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
