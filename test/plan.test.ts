import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AuditView } from "../app/audit/AuditView.tsx";
import { GuideView } from "../app/guides/[slug]/GuideView.tsx";
import checks from "../data/checks.json";
import { finalize } from "../src/finalize.ts";
import { fileGuide } from "../src/library.ts";
import { approvalWait, difficulty, kindOf, missingStages, span, total, type PlanInput } from "../src/plan.ts";
import { guideView } from "../src/view.ts";

const step = (title: string, extra: Partial<PlanInput> = {}): PlanInput => ({ title, text: "", actor: "human", label: "sourced", ...extra });
const view = async (slug: string) => guideView((await fileGuide(slug))!, null);
const facts = { app: "Acme", who: "me" as const, docsFound: true, gates: [], reviewRuledOut: false, tested: false, steps: [step("Register the app")] };
const review = { name: "Provider review", when: "" };

test("difficulty follows the gates and the audience", () => {
  assert.equal(difficulty(facts).label, "Straightforward to start");
  assert.equal(difficulty({ ...facts, gates: [review] }).label, "Needs provider review");
  assert.equal(difficulty({ ...facts, gates: [{ name: "ID check", when: "" }] }).label, "Extra checks needed");
  assert.equal(difficulty({ ...facts, who: "others" }).label, "Approval unconfirmed");
  assert.equal(difficulty({ ...facts, docsFound: false }).label, "Can't tell yet");
  assert.equal(difficulty({ ...facts, steps: [step("Register", { label: "unverified" })] }).label, "Can't tell yet");
});

test("finding nothing never makes it easy for customers", () => {
  for (const reviewRuledOut of [true, false]) assert.notEqual(difficulty({ ...facts, who: "others", reviewRuledOut }).label, "Straightforward to start");
});

test("each step has one type, and unknown ones are other", () => {
  const kinds = {
    "Register the OAuth app": "register", "Generate a client secret": "keys", "Configure OAuth": "keys", "Configure Consent Screen": "consent",
    "Send user to consent screen": "code", "Get the user's consent": "test", "Exchange code for token": "code", "First API call": "test",
    "Submit for Verification": "review", "Publisher Verification": "review", "Verify Domain": "other", "Do a dance": "other",
  };
  for (const [title, kind] of Object.entries(kinds)) assert.equal(kindOf(step(title)), kind, title);
});

test("the time is the sum of the step ranges", () => {
  assert.deepEqual(total([step("Register the app"), step("Implement OAuth"), step("Submit for Review")]), [80, 295]);
  assert.equal(span([80, 295]), "1 h 20 min to 4 h 55 min");
});

test("a stage with no step is reported", () => {
  assert.deepEqual(missingStages([step("Register the app", { text: "Copy the client ID and set the callback URL." })]), ["Sign-in and token code", "Test call"]);
});

test("an approval wait is the provider's figure or a question, never a guess", () => {
  const figure = { text: "10 days", url: "https://acme.test/review", label: "sourced" };
  assert.deepEqual(approvalWait("Acme", "others", 1, figure), { text: "10 days", url: figure.url });
  assert.equal(approvalWait("Acme", "others", 0, null).text, "Not published: ask Acme");
  assert.equal(approvalWait("Acme", "others", 1, { ...figure, label: "community" }).text, "Not published: ask Acme");
  assert.equal(approvalWait("Acme", "me", 0, null).text, "No approval step found for your own use.");
});

test("saved guides get a plan per audience", async () => {
  const gmail = await view("gmail");
  assert.equal(gmail.others.plan.difficulty.label, "Needs provider review");
  assert.deepEqual([gmail.me.plan.missing, gmail.others.plan.missing], [[], []]);
  assert.equal((await view("linear")).others.plan.difficulty.label, "Approval unconfirmed");
  const github = await view("github");
  assert.equal(github.me.plan.difficulty.label, "Straightforward to start");
  assert.deepEqual([github.me.plan.effort!.you, github.me.plan.effort!.agent], [3, 2]);
  assert.equal(github.others.plan.wait.text, "Not published: ask GitHub");
});

test("the plan screen shows effort, estimate and wait", async () => {
  const html = renderToStaticMarkup(createElement(GuideView, { guide: (await fileGuide("github"))!, attempt: null }));
  assert.match(html, /You: (<!-- -->)?3/);
  assert.match(html, /estimate/);
});

test("a guide with a missing stage has no total or step count, only per-step ranges", async () => {
  const guide = (await fileGuide("outlook"))!;
  assert.equal(guideView(guide, null).me.plan.effort, null);
  const html = renderToStaticMarkup(createElement(GuideView, { guide, attempt: null }));
  assert.match(html, /Incomplete guide: time not estimated/);
  assert.ok(!html.includes("You: ") && !html.includes("Hands-on time"));
  assert.match(html, /\d+ min to/);
});

test("a passed real test makes your own use straightforward, unless a gate was found", () => {
  const tried = { ...facts, tested: true, steps: [step("Register the app", { label: "unverified" })] };
  assert.equal(difficulty(tried).label, "Straightforward to start");
  assert.equal(difficulty({ ...tried, gates: [review] }).label, "Needs provider review");
  assert.equal(difficulty({ ...tried, who: "others" }).label, "Approval unconfirmed");
});

test("a price for agents does not settle payment", async () => {
  const linear = (await fileGuide("linear"))!;
  const payment = linear.gates.find((g) => g.kind === "payment")!;
  const agentsFree = { ...payment, status: "not_found" as const, claim: { ...payment.claim, text: "There is no cost to develop agents in Linear.", label: "sourced" as const } };
  const done = finalize({ ...linear, gates: [agentsFree] });
  assert.equal(done.gates[0].status, "unknown");
});

test("the AI pre-check is shown apart from a person's check", () => {
  const audit = renderToStaticMarkup(createElement(AuditView, { guides: [], attempts: {}, others: 0, corrections: [], checks: checks as never }));
  const text = audit.replaceAll("<!-- -->", "");
  assert.match(text, /26 supported, 3 overstated, 1 not found/);
  assert.match(text, /checked by a person: 0 of 30/);
});
