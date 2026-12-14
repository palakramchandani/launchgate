import { test } from "node:test";
import assert from "node:assert/strict";
import { generate, parseInput, type Deps } from "../src/generate.ts";
import type { Llm } from "../src/providers.ts";
import { post } from "../src/providers.ts";
import { verdict } from "../src/verdict.ts";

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
  summary: "s",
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
    if (prompt.startsWith("Which of these")) return { domain: "example.com" };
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
