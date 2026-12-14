import { test } from "node:test";
import assert from "node:assert/strict";
import { generate, parseInput, type Deps } from "../src/generate.ts";
import type { Llm } from "../src/providers.ts";
import { composio, gemini, modelList, post } from "../src/providers.ts";
import { verdict } from "../src/verdict.ts";
import { isOfficial, officialDomains, quoteOnPage } from "../src/verify.ts";
import { selectPassages } from "../src/passages.ts";

const official = "https://developers.example.com/oauth";
const forum = "https://forum.other.net/t/1";
const review = "Public apps must pass our review before other users can connect.";
const rumour = "My review took about three weeks to come back.";

const claim = (text: string, url?: string, quote?: string, access: string[] = []) => ({
  text,
  evidence: url ? { url, quote } : null,
  appliesTo: { audiences: [], access },
});

const draft = {
  supportsOAuth: "yes",
  oauthEvidence: { url: official, quote: "Example supports OAuth 2.0 for all apps." },
  gates: [
    { kind: "provider_review", status: "found", claim: claim("Review is required", official, review, ["read_sensitive"]) },
    { kind: "payment", status: "found", claim: claim("Costs $99", official, "A fee of $99 applies to every app.") },
    { kind: "captcha", status: "not_found", claim: claim("No captcha") },
  ],
  timeToFirstConnection: claim("10 minutes"),
  timeToProduction: claim("About three weeks", forum, rumour),
  steps: [{ ...claim("Register", official, review), title: "Register", actor: "human", doneWhen: "ID shown" }],
};

const llm = (supported: boolean, name = "fake"): Llm => ({
  name,
  maxInputChars: 5000,
  async json(prompt) {
    if (prompt.startsWith("Which of these")) return { domains: ["example.com"] };
    if (prompt.startsWith("For each item")) {
      const items = JSON.parse(prompt.slice(prompt.indexOf("\n[") + 1));
      return { results: items.map((i: { id: number }) => ({ id: i.id, supported })) };
    }
    return draft;
  },
});

const deps = (llms: Llm[]): Deps => ({
  llms,
  today: "2026-12-14",
  search: async () => [
    { url: official, title: "docs", text: `Example supports OAuth 2.0 for all apps.\n${review}` },
    { url: forum, title: "forum", text: rumour },
  ],
});

test("labels come from checks, not from the model", async () => {
  const g = await generate("Example", deps([llm(true)]));
  const gate = (k: string) => g.gates.find((x) => x.kind === k)!;
  assert.equal(gate("provider_review").claim.label, "sourced");
  assert.equal(gate("payment").status, "unknown", "invented quote cannot raise a gate");
  assert.equal(gate("captcha").status, "unknown", "silence cannot rule out a gate");
  assert.equal(gate("sales_call").status, "unknown");
  assert.equal(g.timeToProduction.label, "community");
  assert.equal(g.timeToFirstConnection.label, "unverified");
  assert.equal(g.timeToFirstConnection.text, "No page we read gives a time.");
});

test("a rejecting checker leaves nothing sourced", async () => {
  const g = await generate("Example", deps([llm(false)]));
  assert.equal(g.steps[0].label, "unverified");
  assert.equal(g.gates.find((x) => x.kind === "provider_review")!.status, "unknown");
});

test("verdict changes with the developer's situation", async () => {
  const g = await generate("Example", deps([llm(true)]));
  assert.equal(verdict(g, { audience: "public", access: "read_sensitive" }).tier, "review-gated");
  assert.equal(verdict(g, { audience: "public", access: "sign_in" }).tier, "no-gate-found");
});

test("falls back to the next model", async () => {
  const broken: Llm = { name: "broken", maxInputChars: 100, json: async () => { throw new Error("429"); } };
  const g = await generate("Example", deps([broken, llm(true, "backup")]));
  assert.equal(g.model, "backup");
});

test("retries a rate limit, then succeeds", async () => {
  let calls = 0;
  const fake = (async () => (++calls < 3 ? new Response("slow down", { status: 429 }) : Response.json({ ok: true }))) as typeof fetch;
  assert.deepEqual(await post("https://x.test", {}, {}, fake, 1), { ok: true });
  assert.equal(calls, 3);
});

test("accepts a name or a website", () => {
  assert.deepEqual(parseInput("Google Calendar"), { name: "Google Calendar", domain: null });
  assert.deepEqual(parseInput("https://www.calendly.com/x"), { name: "calendly", domain: "calendly.com" });
});

test("GEMINI_MODEL can list backups", () => {
  assert.deepEqual(modelList(" a, b ,"), ["a", "b"]);
});

test("Gemini 3 is asked to think briefly", async () => {
  let sent: any;
  const fake = (async (_: unknown, init: RequestInit) => {
    sent = JSON.parse(init.body as string);
    return Response.json({ candidates: [{ content: { parts: [{ text: "{}" }] } }] });
  }) as typeof fetch;
  await gemini("k", "gemini-3.6-flash", fake).json("p");
  assert.equal(sent.generationConfig.thinkingConfig.thinkingLevel, "low");
});

test("a rejected Composio key is reported, not swallowed", async () => {
  const fake = (async () => new Response("no", { status: 401 })) as typeof fetch;
  const steps: string[] = [];
  const g = await generate("Example", { ...deps([llm(true)]), composio: composio("bad", fake), emit: (s) => steps.push(s) });
  assert.equal(g.composio.status, "unknown");
  assert.ok(steps.some((s) => s.includes("Composio rejected the API key")));
});

test("an unbacked gate does not repeat the model's guess", async () => {
  const g = await generate("Example", deps([llm(true)]));
  assert.equal(g.gates.find((x) => x.kind === "captcha")!.claim.text, "No page we read settles this.");
});

test("a subdomain is reduced to the company's domain", () => {
  assert.deepEqual(parseInput("developers.hubspot.com"), { name: "hubspot", domain: "hubspot.com" });
  assert.deepEqual(parseInput("mail.google.com"), { name: "google", domain: "google.com" });
});

test("a provider can have several domains, but its forums are not its word", () => {
  const slack = officialDomains(["slack.com"]);
  assert.ok(isOfficial("https://docs.slack.dev/authentication", slack));
  assert.ok(!isOfficial("https://slack.com.evil.io/x", slack));
  assert.ok(!isOfficial("https://community.calendly.com/t/1", ["calendly.com"]));
  assert.ok(!isOfficial("https://github.com/someone/repo/issues/1", ["github.com"]));
  assert.ok(isOfficial("https://docs.github.com/en/apps", ["github.com"]));
});

test("a quote still matches across markdown links", () => {
  const pages = [{ url: official, title: "", text: "You must [submit your app](https://x.test/a) for review first." }];
  assert.ok(quoteOnPage({ url: official, quote: "You must submit your app for review first." }, pages));
});

test("passage selection finds the gate far down a long page", () => {
  const gate = "Apps requesting restricted scopes need a security assessment and verification review.";
  const text = `${"Welcome to our product.\n".repeat(600)}${gate}`;
  const [page] = selectPassages([{ url: official, title: "", text }], 3000, () => true);
  assert.ok(page.text.includes(gate));
  assert.ok(page.text.length <= 3100);
});

test("Composio matches exactly or says it does not know", async () => {
  const fake = (async (url: string) =>
    Response.json(
      url.includes("?limit")
        ? { items: [{ slug: "googlecalendar", name: "Google Calendar" }, { slug: "one_drive", name: "OneDrive" }] }
        : { meta: { app_url: "https://calendar.google.com" }, composio_managed_auth_schemes: ["OAUTH2"] },
    )) as typeof fetch;
  const lookup = composio("k", fake);
  assert.equal((await lookup("Google Calendar")).toolkit, "googlecalendar");
  const near = await lookup("Drive");
  assert.equal(near.toolkit, null);
  assert.equal(near.status, "unknown");
  assert.deepEqual(near.closeNames, ["OneDrive"]);
});

test("a used-up daily quota is not retried", async () => {
  let calls = 0;
  const fake = (async () => (calls++, new Response("GenerateRequestsPerDayPerProject", { status: 429 }))) as typeof fetch;
  await assert.rejects(post("https://x.test", {}, {}, fake, 1), /daily free quota/);
  assert.equal(calls, 1);
});

test("the checker is told which gate a quote is meant to prove", async () => {
  let asked = "";
  const spy: Llm = { ...llm(true), json: async (p) => (p.startsWith("For each item") && (asked = p), llm(true).json(p)) };
  await generate("Example", deps([spy]));
  assert.ok(asked.includes("The provider requires the provider to review and approve the app"));
});

test("a listing review only gates public apps", async () => {
  const listing = "Every app goes through a review before it is listed in the Marketplace.";
  const d = {
    ...draft,
    gates: [{ kind: "provider_review", status: "found", claim: claim("Review before listing", official, listing) }],
  };
  const g = await generate("Example", {
    ...deps([{ ...llm(true), json: async (p) => (p.startsWith("You write") ? d : llm(true).json(p)) }]),
    search: async () => [{ url: official, title: "docs", text: listing }],
  });
  assert.equal(verdict(g, { audience: "public", access: "read" }).tier, "review-gated");
  assert.equal(verdict(g, { audience: "team", access: "read" }).tier, "no-gate-found");
});

test("an unverified claim says which check it failed", async () => {
  const g = await generate("Example", deps([llm(true)]));
  assert.equal(g.gates.find((x) => x.kind === "payment")!.claim.why, "quote_not_on_page");
  assert.equal(g.timeToFirstConnection.why, "no_quote");
});

test("a quote may run across numbered list items", () => {
  const pages = [{ url: official, title: "", text: "1. In the sidebar, click Settings.\n2. In the sidebar, click OAuth apps." }];
  assert.ok(quoteOnPage({ url: official, quote: "In the sidebar, click Settings. In the sidebar, click OAuth apps." }, pages));
});

const oneGate = async (kind: string, status: string, quote: string, text = "Claim") => {
  const d = { ...draft, gates: [{ kind, status, claim: claim(text, official, quote) }], timeToProduction: claim("It does not say.", official, quote) };
  const g = await generate("Example", {
    ...deps([{ ...llm(true), json: async (p) => (p.startsWith("You write") ? d : llm(true).json(p)) }]),
    search: async () => [{ url: official, title: "docs", text: quote }],
  });
  return { gate: g.gates.find((x) => x.kind === kind)!, g };
};

test("ruling a gate out needs words that rule it out", async () => {
  const off = await oneGate("provider_review", "not_found", "This article applies to publishing apps in the store only.");
  assert.equal(off.gate.status, "unknown");
  const ruled = await oneGate("payment", "not_found", "There is no charge for publisher verification.");
  assert.equal(ruled.gate.status, "not_found");
});

test("an open gate does not show an off-topic sentence as sourced", async () => {
  const { gate } = await oneGate("payment", "unknown", "Webhooks are available on every plan, including Free.");
  assert.equal(gate.claim.label, "unverified");
  assert.equal(gate.claim.text, "No page we read settles this.");
});

test("publisher verification does not gate a team-only app", async () => {
  const { g } = await oneGate("id_check", "found", "Publisher verification needs a verified partner account.");
  assert.equal(verdict(g, { audience: "team", access: "read" }).found.length, 0);
  assert.deepEqual(verdict(g, { audience: "customers", access: "read" }).found, ["id_check"]);
});

test("a time claim without a duration is not a time", async () => {
  const { g } = await oneGate("payment", "unknown", "The documentation describes environments in detail.");
  assert.equal(g.timeToProduction.label, "unverified");
  assert.equal(g.timeToProduction.text, "No page we read gives a time.");
});

test("a gate quote has to name the gate", async () => {
  const off = await oneGate("provider_review", "found", "This article applies to publishing apps in the store only.");
  assert.equal(off.gate.status, "unknown");
  const on = await oneGate("provider_review", "found", "Every app is reviewed by our team before release.");
  assert.equal(on.gate.status, "found");
});
