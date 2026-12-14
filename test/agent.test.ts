import { test } from "node:test";
import assert from "node:assert/strict";
import { generate, NoDocs, parseInput, type Deps } from "../src/generate.ts";
import type { Llm } from "../src/providers.ts";
import { composio, gemini, modelList, post } from "../src/providers.ts";
import { verdict } from "../src/verdict.ts";
import { isOfficial, isRelated, officialDomains, quoteOnPage } from "../src/verify.ts";
import { selectPassages } from "../src/passages.ts";
import { finalize, NOT_PUBLISHED, restrictsUnlisted } from "../src/finalize.ts";
import { PINNED } from "../src/pinned.ts";
import { Attempt } from "../src/schema.ts";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AuditView } from "../app/audit/AuditView.tsx";
import { GuideView } from "../app/guides/[slug]/GuideView.tsx";
import { checkLink, isPrivateAddress, refusal } from "../src/liveCheck.ts";
import { answer, launch } from "../src/words.ts";
import { findGuide } from "../src/library.ts";
import { extractApiFacts, stepsFromFacts } from "../src/apiFacts.ts";
import { htmlToText } from "../src/pageText.ts";
import { brandName, flowWarning, isAuthPage } from "../src/discover.ts";
import { toMarkdown } from "../src/markdown.ts";
import { serveGeneration, type Event } from "../src/serve.ts";
import type { Claimed, Store } from "../src/store.ts";
import type { Guide } from "../src/schema.ts";
import { APPS, check, codeFrom } from "../src/oauthCheck.ts";

const official = "https://developers.example.com/oauth";
const forum = "https://forum.other.net/t/1";
const review = "Public apps must pass our review before other users can connect.";
const rumour = "My review took about three weeks to come back.";
const thread = `Example apps. Example forum. ${rumour} I build on Example.`;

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
    { url: official, title: "docs", text: `Example supports OAuth 2.0 for all apps.\n${review}\nUse the authorization code to get an access token.` },
    { url: forum, title: "forum", text: thread },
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
  assert.equal(g.timeToFirstConnection.text, NOT_PUBLISHED);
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

test("a marketplace listing is an optional milestone, not a gate", async () => {
  const listing = "Every app goes through a review before it is listed in the Marketplace.";
  const { gate, g } = await oneGate("provider_review", "found", listing);
  assert.equal(gate.status, "unknown");
  assert.equal(g.milestones[0].evidence!.quote, listing);
  assert.notEqual(verdict(g, { audience: "public", access: "read" }).tier, "review-gated");
});

test("it stays a gate when unlisted apps are restricted", async () => {
  const limit = "Apps not listed in the Marketplace are limited to 25 installs until they pass review.";
  const { gate, g } = await oneGate("provider_review", "found", limit);
  assert.equal(gate.status, "found");
  assert.equal(g.milestones.length, 0);
});

test("a listing review time is not the time to production", async () => {
  const slow = "Marketplace review takes up to 10 weeks for new submissions.";
  const { g } = await oneGate("payment", "unknown", slow, "Claim", "Review takes up to 10 weeks.");
  assert.equal(g.timeToProduction.text, NOT_PUBLISHED);
  assert.equal(g.milestones.length, 1);
});

test("an unpublished time comes with a question for the provider", async () => {
  const g = await generate("Example", deps([llm(true)]));
  assert.match(g.timeToFirstConnection.ask!, /^Ask Example: .+\?$/);
});

test("pinned official pages are read and another product's page is skipped", async () => {
  const seen: string[] = [];
  await generate("Gmail", {
    ...deps([llm(true)]),
    search: async () => [{ url: "https://developers.google.com/health/app-verification", title: "", text: "health" }],
    extract: async (urls) => urls.map((url) => ({ url, title: "", text: "Restricted scopes need a security assessment." })),
    onPages: (_, pages) => seen.push(...pages.map((p) => p.url)),
  });
  assert.ok(seen.some((u) => u.includes("restricted-scope-verification")));
  assert.ok(!seen.some((u) => u.includes("/health/")));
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

const signIn = "Sign in with OAuth 2.0: redirect to get an authorization code and access token.";
const oneGate = async (kind: string, status: string, quote: string, text = "Claim", time = "It does not say.") => {
  const d = { ...draft, gates: [{ kind, status, claim: claim(text, official, quote) }], timeToProduction: claim(time, official, quote) };
  const g = await generate("Example", {
    ...deps([{ ...llm(true), json: async (p) => (p.startsWith("You write") ? d : llm(true).json(p)) }]),
    search: async () => [{ url: official, title: "docs", text: `${quote}\n${signIn}` }],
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
  assert.equal(g.timeToProduction.text, NOT_PUBLISHED);
});

test("a gate quote has to name the gate", async () => {
  const off = await oneGate("provider_review", "found", "This article applies to publishing apps in the store only.");
  assert.equal(off.gate.status, "unknown");
  const on = await oneGate("provider_review", "found", "Every app is reviewed by our team before release.");
  assert.equal(on.gate.status, "found");
});

test("a sentence saying listing is not required is not a listing milestone", async () => {
  const quote = "You can start as soon as you add a redirect URI; Marketplace review is not required.";
  const { g } = await oneGate("payment", "unknown", quote, "Claim", "You can start right away.");
  assert.equal(g.timeToProduction.label, "sourced");
  assert.equal(g.milestones.length, 0);
});

test("a time needs the duration in the quote, not only in the sentence", async () => {
  const { g } = await oneGate("payment", "unknown", "A new app can only be installed in its own workspace.", "Claim", "Installs immediately.");
  assert.equal(g.timeToProduction.text, NOT_PUBLISHED);
});

test("a pinned fact is checked against the page like any other claim", async () => {
  const fact = PINNED.slack.gate!;
  const run = (text: string) =>
    generate("slack.com", {
      ...deps([llm(true)]),
      search: async () => [{ url: "https://slack.com/x", title: "", text: "Slack" }],
      extract: async () => [{ url: fact.evidence.url, title: "", text }],
    });
  const gate = async (text: string) => (await run(text)).gates.find((x) => x.kind === "provider_review")!;
  const live = await gate(`${fact.evidence.quote} from two methods.`);
  assert.equal(live.status, "found");
  assert.equal(live.claim.label, "sourced");
  assert.equal((await gate("The page was rewritten.")).status, "unknown");
});

test("an install cap on unlisted apps keeps the listing review a gate", () => {
  for (const app of ["slack", "hubspot"] as const) {
    const fact = PINNED[app].gate!;
    assert.ok(restrictsUnlisted({ ...fact, label: "sourced" }), app);
  }
});

test("a tip about redirect domains is not domain verification", async () => {
  const tip = "Ensure the redirect URIs in your app are limited only to domain names in your direct control.";
  assert.equal((await oneGate("domain_verification", "found", tip)).gate.status, "unknown");
});

test("app verification covers customers as well as the public", async () => {
  const { g } = await oneGate("provider_review", "found", "Apps with sensitive scopes must pass an OAuth verification review.");
  g.gates.find((x) => x.kind === "provider_review")!.claim.appliesTo.audiences = ["public"];
  assert.equal(verdict(finalize(g), { audience: "customers", access: "read" }).tier, "review-gated");
});

const gh = (tokenReply: object) => {
  const sent: string[] = [];
  const fake = (async (url: string, init: RequestInit) => {
    sent.push(`${url} ${init.body ?? ""}`);
    return url.includes("access_token") ? Response.json(tokenReply) : Response.json({ id: 1 });
  }) as typeof fetch;
  return { sent, fake };
};

test("a callback with the wrong state is refused", () => {
  assert.deepEqual(codeFrom(new URL("http://localhost:3000/callback?code=abc&state=other"), "mine"), { problem: "state did not match" });
  assert.deepEqual(codeFrom(new URL("http://localhost:3000/callback?code=abc&state=mine"), "mine"), { code: "abc" });
});

test("the OAuth check reports yes or no and never returns a token", async () => {
  const { sent, fake } = gh({ access_token: "tok-SECRET", expires_in: 28800, refresh_token: "ref-SECRET" });
  const result = await check(APPS.github, { clientId: "id", clientSecret: "cs-SECRET" }, "c", "http://localhost:3000/callback", fake);
  assert.deepEqual(result.token, { expiresIn: "yes", refreshToken: "yes", refreshWorked: "yes" });
  assert.ok(result.apiCallPassed);
  assert.ok(sent.some((s) => s.includes('"grant_type":"refresh_token"')));
  assert.ok(!JSON.stringify(result).includes("SECRET"));
});

test("a failed token exchange is not a passing check", async () => {
  const { fake } = gh({ error: "bad_verification_code" });
  const result = await check(APPS.github, { clientId: "id", clientSecret: "s" }, "c", "u", fake);
  assert.equal(result.apiCallPassed, false);
  assert.match(result.problem!, /bad_verification_code/);
});

test("unrelated search results are dropped", () => {
  const page = (url: string, text = "GitHub GitHub GitHub") => ({ url, title: "", text });
  assert.ok(isRelated(page("https://docs.github.com/en/apps", ""), "GitHub", ["github.com"]));
  assert.ok(isRelated(page("https://github.com/orgs/community/discussions/1", ""), "GitHub", ["github.com"]));
  assert.ok(!isRelated(page("https://github.com/someone/project/issues/10"), "GitHub", ["github.com"]));
  assert.ok(!isRelated(page("https://blog.test/google-play", "Play Store testers"), "GitHub", ["github.com"]));
});

test("a setup attempt keeps what the live check found", () => {
  const saved = Attempt.parse({ date: "d", done: [], stoppedAt: null, gate: null, nextAction: "n", liveCheckPassed: true,
    startedAt: "17:00 IST", humanSteps: ["Signed in"], token: { expiresIn: "yes", refreshToken: "yes", refreshWorked: "yes" } });
  assert.equal(saved.token!.refreshWorked, "yes");
  assert.deepEqual(saved.humanSteps, ["Signed in"]);
});

test("test details are on the audit page, not the guide", async () => {
  const guide = await generate("Example", deps([llm(true)]));
  const attempt = Attempt.parse({ date: "d", done: ["x"], stoppedAt: null, gate: null, nextAction: "n", liveCheckPassed: true, facts: ["Up to 10 redirect URIs."] });
  const page = renderToStaticMarkup(createElement(GuideView, { guide, attempt }));
  assert.ok(!page.includes("Up to 10 redirect URIs."));
  assert.ok(!page.includes("/audit#test-example") && !page.includes("We set this up"), "testing notes stay on the audit page");
  const audit = renderToStaticMarkup(createElement(AuditView, { guides: [guide], attempts: { example: attempt }, others: 3, corrections: [], checks: [] }));
  assert.match(audit, /Up to 10 redirect URIs\./);
  assert.match(audit, /No provider approval was tested/);
});

test("an app without an attempt is marked not attempted", async () => {
  const guide = await generate("Example", deps([llm(true)]));
  const audit = renderToStaticMarkup(createElement(AuditView, { guides: [guide], attempts: {}, others: 0, corrections: [], checks: [] }));
  assert.match(audit, /not attempted/);
});

test("an unverified claim shows no source link", async () => {
  const guide = await generate("Example", deps([llm(false)]));
  const html = renderToStaticMarkup(createElement(GuideView, { guide, attempt: null }));
  assert.ok(guide.steps[0].evidence);
  assert.ok(!html.includes(">Source"), "the docs link for a missing stage is not a claim's source");
  assert.ok(!/<p[^>]*>(?:(?!<\/p>).)*<p/.test(html), "no paragraph inside a paragraph");
});

test("live checks refuse anything but public HTTPS pages on official domains", async () => {
  const domains = ["example.com", "localtest.me"];
  assert.equal(refusal("http://example.com/x", domains), "not HTTPS");
  assert.equal(refusal("https://user:pw@example.com/", domains), "contains a user name or password");
  assert.equal(refusal("https://127.0.0.1/", domains), "is a bare IP address");
  assert.equal(refusal("https://evil.test/", domains), "not on an official domain");
  assert.equal(refusal("https://docs.example.com/a", domains), null);
  for (const ip of ["127.0.0.1", "10.1.2.3", "169.254.169.254", "192.168.0.1", "::1", "fd00::1", "::ffff:127.0.0.1"])
    assert.ok(isPrivateAddress(ip), ip);
  assert.ok(!isPrivateAddress("93.184.216.34"));
});

test("a redirect away from the official domain is not followed", async () => {
  const asked: string[] = [];
  const result = await checkLink("https://example.com/a", ["example.com"], async (url) => (asked.push(url), { status: 302, location: "https://evil.test/login" }));
  assert.equal(result.ok, false);
  assert.deepEqual(asked, ["https://example.com/a"]);
});

const memoryStore = (claim: Claimed = { result: "ok", id: 1 }) => {
  const saved: Guide[] = [];
  const finished: number[] = [];
  const store: Store = {
    get: async (slug) => saved.find((g) => g.slug === slug) ?? null,
    list: async () => saved,
    save: async (g) => void saved.push(g),
    claim: async () => claim,
    finish: async (id) => void finished.push(id),
  };
  return { store, saved, finished };
};
const serve = async (input: unknown, m: ReturnType<typeof memoryStore>, make: () => Deps = () => deps([llm(true)])) => {
  const events: Event[] = [];
  await serveGeneration(input, "ip", { store: m.store, deps: make, emit: (e) => events.push(e), perIp: 5, perDay: 20, fetchStatus: async () => ({ status: 200 }) });
  return events;
};

test("a generation is saved with its live checks and releases its run", async () => {
  const m = memoryStore();
  const events = await serve("Example", m);
  assert.deepEqual(events.at(-1), { type: "done", slug: "example" });
  assert.ok(m.saved[0].liveChecks!.length);
  assert.deepEqual(m.finished, [1]);
});

test("a saved guide is returned without using any quota", async () => {
  const events = await serve("GitHub", memoryStore({ result: "day_limit" }), () => assert.fail("must not generate"));
  assert.deepEqual(events, [{ type: "done", slug: "github" }]);
});

test("limits and bad input stop before any model call", async () => {
  for (const result of ["busy", "ip_limit", "day_limit"] as const) {
    const events = await serve("Example", memoryStore({ result }), () => assert.fail("must not generate"));
    assert.equal(events[0].type, "error", result);
  }
  assert.equal((await serve("<script>", memoryStore()))[0].type, "error");
});

test("a failed generation shows no service error text and saves nothing", async () => {
  const m = memoryStore();
  const events = await serve("Example", m, () => ({ ...deps([llm(true)]), search: async () => { throw new Error("api.tavily.com returned 401: secret-detail"); } }));
  assert.ok(!JSON.stringify(events).includes("secret-detail"));
  assert.equal(m.saved.length, 0);
  assert.deepEqual(m.finished, [1]);
});

test("Markdown copy keeps page text from adding links", async () => {
  const g = await generate("Example", deps([llm(true)]));
  g.steps[0].text = "Click [here](javascript:alert(1)) <img>";
  const md = toMarkdown(g, { audience: "public", access: "read" });
  assert.ok(!md.includes("[here](javascript"));
  assert.ok(!md.includes("<img>"));
});

test("the answer says when more access brings more gates", async () => {
  const g = await generate("Example", deps([llm(true)]));
  assert.deepEqual(answer(g, { audience: "public", access: "read" }).more, ["reading sensitive data"]);
  assert.deepEqual(answer(g, { audience: "public", access: "read_sensitive" }).more, []);
});

test("a database error does not crash a guide page", async () => {
  const broken = { ...memoryStore().store, get: async () => { throw new Error("Database returned 404"); } };
  assert.equal(await findGuide("nope", broken), null);
});

test("a rate limit that says how long to wait is obeyed", async () => {
  let calls = 0;
  const started = Date.now();
  const fake = (async () => (++calls < 2 ? new Response("slow", { status: 429, headers: { "retry-after": "1" } }) : Response.json({}))) as typeof fetch;
  await post("https://x.test", {}, {}, fake, 1);
  assert.ok(Date.now() - started >= 900);
});

test("deprecated documentation is not used", async () => {
  const seen: string[] = [];
  await generate("Example", { ...deps([llm(true)]),
    search: async () => [{ url: "https://developers.example.com/oauth-deprecated", title: "", text: "Example Example Example" }, { url: official, title: "", text: "Example supports OAuth 2.0 for all apps. Use the authorization code for an access token." }],
    onPages: (_, pages) => seen.push(...pages.map((p) => p.url)) });
  assert.deepEqual(seen, [official]);
});

test("a quote still matches inside a quoted block with bullets", () => {
  const pages = [{ url: official, title: "", text: "Submit only if you intend to:\n> \n> - Make your app available to users beyond your own organization" }];
  assert.ok(quoteOnPage({ url: official, quote: "Submit only if you intend to: Make your app available to users beyond your own organization" }, pages));
});

test("a review needed for outside users stays a gate even if a directory is mentioned", async () => {
  const both = "Submit for review to make your app available beyond your own organization or to list it in the app directory.";
  assert.equal((await oneGate("provider_review", "found", both)).gate.status, "found");
});

test("a provider that wants Basic auth keeps the secret out of the body", async () => {
  let sent: any;
  const fake = (async (url: string, init: any) =>
    url.includes("token") ? ((sent = init), Response.json({ access_token: "t" })) : Response.json({ object: "user" })) as typeof fetch;
  const result = await check(APPS.notion, { clientId: "id", clientSecret: "cs-SECRET" }, "c", "u", fake);
  assert.ok(result.apiCallPassed);
  assert.match(sent.headers.Authorization, /^Basic /);
  assert.ok(!sent.body.includes("SECRET"));
});

test("a provider that wants a form-encoded token request gets one", async () => {
  let sent: any;
  const fake = (async (url: string, init: any) =>
    url.includes("oauth2.googleapis") ? ((sent = init), Response.json({ access_token: "t" })) : Response.json({ historyId: "1" })) as typeof fetch;
  assert.ok((await check(APPS.gmail, { clientId: "id", clientSecret: "s" }, "c", "u", fake)).apiCallPassed);
  assert.equal(new URLSearchParams(sent.body).get("grant_type"), "authorization_code");
});


test("the first answer says today only for your own use after a real test", async () => {
  const g = await generate("Example", deps([llm(false)]));
  assert.equal(launch(g, "me", "read", true).title, "You can do this today");
  assert.notEqual(launch(g, "me", "read", false).title, "You can do this today");
  const others = launch(g, "others", "read", true);
  assert.equal(others.good, false);
  assert.match(others.title, /Approval is unconfirmed/);
  assert.ok(others.question);
});

test("a review gate is never shown as ready for other people", async () => {
  const g = await generate("Example", deps([llm(true)]));
  assert.match(launch(g, "others", "read_sensitive", true).title, /has to review your app before others/);
});

const vendorLogin = "OAuth Login. Pass VendorKey and ResponseURL. A RequestToken comes back; fetch the access token with your EncryKey.";
const paisa = (pageText: string): Deps => ({
  ...deps([{ ...llm(true), json: async (p) => (p.startsWith("Which of these") ? { domains: [] } : llm(true).json(p)) }]),
  search: async () => [
    { url: "https://pypi.org/project/py5paisa", title: "", text: "5paisa 5paisa 5paisa 5paisa python" },
    { url: "https://xstream.5paisa.com/dev-docs/user-authentication-system/oauth-login", title: "", text: pageText },
  ],
});

test("a company suffix is dropped and its own domain is picked without the model", async () => {
  assert.equal(brandName("5paisa Capital"), "5paisa");
  assert.equal(brandName("Acme Technologies Pvt Ltd"), "Acme");
  assert.equal(brandName("Capital"), "Capital");
  const g = await generate("5paisa Capital", paisa(vendorLogin));
  assert.deepEqual(g.officialDomains, ["5paisa.com"]);
  assert.ok(g.sources.some((u) => u.includes("oauth-login")));
});

test("a sign-in that is not OAuth 2.0 is flagged", async () => {
  const g = await generate("5paisa Capital", paisa(vendorLogin));
  assert.ok(g.flow!.terms.includes("VendorKey"));
  assert.match(flowWarning(g.flow!), /shows no authorization code/);
  const standard = await generate("5paisa Capital", paisa("OAuth: send client_id and redirect_uri, then exchange the authorization code for an access token."));
  assert.equal(standard.flow, null);
});

test("with no sign-in page it searches again, then says the docs were not found", async () => {
  const queries: string[] = [];
  const deps5: Deps = { ...paisa("x"), search: async (q) => (queries.push(q), [{ url: "https://zzpaisa.com/about", title: "", text: "zzpaisa zzpaisa zzpaisa zzpaisa brokers" }]) };
  await assert.rejects(generate("zzpaisa Capital", deps5), NoDocs);
  assert.ok(queries[0].startsWith("zzpaisa developer API OAuth docs"));
  assert.ok(queries.some((q) => q.includes("authentication login access token")));
  const m = memoryStore();
  const events = await serve("zzpaisa Capital", m, () => deps5);
  assert.match((events.at(-1) as { text: string }).text, /We couldn't find the setup docs/);
  assert.equal(m.saved.length, 0);
});

test("a help article about logging in is not a sign-in page", () => {
  const help = { url: "https://support.example.com/articles/login-credentials", title: "", text: "Login with your password. Access your account." };
  assert.equal(isAuthPage(help, ["example.com"]), false);
});

test("docs under another name are used only when both sides name each other", async () => {
  const run = (linkedText: string) =>
    generate("example.com", { ...deps([llm(true)]),
      search: async (_, domains) =>
        domains?.includes("other.trade")
          ? [{ url: "https://other.trade/docs/login", title: "", text: linkedText }]
          : [{ url: "https://support.example.com/kite", title: "", text: "Example Example Example API docs are at https://developers.other.trade/apps" }] });
  const g = await run("Example API login: send the redirect_url, get a request_token and an access token.");
  assert.ok(g.officialDomains.includes("other.trade"));
  await assert.rejects(run("Another firm: redirect_url, request_token, access token."), NoDocs);
});

test("a refresh-token rule is not an app review, and a custom sign-in is not called no-OAuth", async () => {
  const { g } = await oneGate("provider_review", "found", "Refresh tokens are only given to approved platforms.");
  assert.equal(finalize(g).gates.find((x) => x.kind === "provider_review")!.status, "unknown");
  assert.equal(finalize({ ...g, supportsOAuth: "no", flow: { standard: false, terms: ["request_token"], url: official } }).supportsOAuth, "unknown");
});

test("a saved guide with nothing from the provider shows no verdict", async () => {
  const g = await generate("Example", deps([llm(false)]));
  const html = renderToStaticMarkup(createElement(GuideView, { guide: { ...g, docsFound: undefined }, attempt: null }));
  assert.match(html, /We couldn&#x27;t find enough to say/);
  assert.ok(!html.includes("Only you should"));
});

test("the page warns about a sign-in that is not OAuth 2.0", async () => {
  const g = await generate("5paisa Capital", paisa(vendorLogin));
  const html = renderToStaticMarkup(createElement(GuideView, { guide: g, attempt: null }));
  assert.match(html, /Not standard OAuth 2\.0/);
});

test("a price with a free option beside it is a warning, not a gate", async () => {
  const { g } = await oneGate("payment", "found", "Personal plan is Free. The paid plan has a fee of 500 per month.");
  const done = finalize(g);
  assert.equal(done.gates.find((x) => x.kind === "payment")!.status, "unknown");
  assert.ok(done.gotchas.some((c) => c.evidence?.quote.includes("500 per month")));
});

const loginDoc = `<html><body><h1>Web login</h1><p>Customers sign in with their trading account credentials on our page.</p><p>Your PartnerKey is provided with your API credentials.</p>
<pre>https://api.acme.test/Login/Index?PartnerKey=<span>&lt;key&gt;</span>&amp;ReturnURL=&lt;url&gt;</pre>
<p>A successful login comes with a TicketToken as a URL query parameter.</p>
<p>Login is based on PIN and a real-time TOTP code.</p>
<p>https://www.google.com/?TicketToken=abc&amp;state=x</p>
<p>The request token generated at login remains valid for 45 min from its creation.</p></body></html>`;
const tokenDoc = `<html><body><h1>Access token</h1><p>REQUEST URL</p><p>https://api.acme.test/v1/GetAccessToken</p>
<p>Request body</p><pre>{
"head": { "Key": "{{key}}" },
"body": { "TicketToken": "{{t}}", "SecretWord": "{{s}}" }
}</pre><p>This access token can be used to call all further APIs.</p>
<p>The access token expires every day at 11:59 PM.</p></body></html>`;

const acmePages = [
  { url: "https://docs.acme.test/oauth-login", title: "", text: htmlToText(loginDoc) },
  { url: "https://docs.acme.test/access-token", title: "", text: htmlToText(tokenDoc) },
];

test("addresses, fields and expiry are read from reference pages", () => {
  const f = extractApiFacts(acmePages, ["acme.test"]);
  assert.equal(f.login!.endpoint, "https://api.acme.test/Login/Index");
  assert.deepEqual(f.login!.params, ["PartnerKey", "ReturnURL"]);
  assert.equal(f.token!.endpoint, "https://api.acme.test/v1/GetAccessToken");
  assert.deepEqual(f.token!.fields, ["Key", "TicketToken", "SecretWord"]);
  assert.deepEqual(f.returns!.names, ["TicketToken", "state"]);
  assert.equal(f.expiry.length, 2);
  assert.equal(f.account!.kind, "trading account");
  assert.ok(f.twoFactor);
});

test("steps built from the pages quote them, and code is the agent's work", () => {
  const built = stepsFromFacts(extractApiFacts(acmePages, ["acme.test"]))!;
  for (const c of [...built.steps, ...built.gotchas]) assert.ok(quoteOnPage(c.evidence, acmePages), c.text);
  assert.deepEqual(built.steps.map((s) => s.actor), ["human", "agent", "human", "agent", "agent", "agent"]);
  assert.match(built.steps[3].text, /TicketToken is not the access token/);
});

test("without both addresses nothing is built", () => {
  assert.equal(stepsFromFacts(extractApiFacts([acmePages[0]], ["acme.test"])), null);
});

test("redirect and token steps are the agent's, and there is one test step", async () => {
  const g = await generate("Example", deps([llm(true)]));
  const step = (title: string) => ({ ...g.steps[0], title, actor: "human" as const });
  const done = finalize({ ...g, steps: ["Register the app", "Send user to consent screen", "Token exchange", "First API call", "Test with a real API call"].map(step) });
  assert.deepEqual(done.steps.map((s) => [s.title, s.actor]), [["Register the app", "human"], ["Send user to consent screen", "agent"], ["Token exchange", "agent"], ["First API call", "agent"]]);
});

test("a mention of TOTP is not proof of two-factor sign-in", () => {
  const page = (text: string) => [{ url: "https://docs.acme.test/token", title: "", text }];
  assert.equal(extractApiFacts(page("This is the token received after logging in through TOTP or OAUTH."), ["acme.test"]).twoFactor, null);
  assert.ok(extractApiFacts(page("Login is based on client code, PIN and a real-time TOTP."), ["acme.test"]).twoFactor);
});

test("a guide saved by older rules is rebuilt", async () => {
  const m = memoryStore();
  await serve("Example", m);
  m.saved[0] = { ...m.saved[0], rules: 1 };
  let rebuilt = false;
  await serve("Example", m, () => ((rebuilt = true), deps([llm(true)])));
  assert.ok(rebuilt);
});
