import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AuditView } from "../app/audit/AuditView.tsx";
import { GuideView } from "../app/guides/[slug]/GuideView.tsx";
import checks from "../data/checks.json";
import { finalize } from "../src/finalize.ts";
import { fileGuide } from "../src/library.ts";
import { about, approvalWait, difficulty, kindOf, missingStages, span, total, type PlanInput } from "../src/plan.ts";
import { guideView } from "../src/view.ts";

const step = (title: string, extra: Partial<PlanInput> = {}): PlanInput => ({ title, text: "", actor: "human", label: "sourced", ...extra });
const view = async (slug: string) => guideView((await fileGuide(slug))!, null);
const facts = { app: "Acme", who: "me" as const, docsFound: true, gates: [], reviewRuledOut: false, tested: false, steps: [step("Register the app")] };
const review = { name: "Provider review", when: "" };

test("difficulty follows the gates and the audience", () => {
  assert.equal(difficulty(facts).label, "You can start right away");
  assert.equal(difficulty({ ...facts, gates: [review] }).label, "Acme has to review your app first");
  assert.equal(difficulty({ ...facts, gates: [{ name: "ID check", when: "" }] }).label, "There's something to sort out first");
  assert.equal(difficulty({ ...facts, who: "others" }).label, "Check with Acme before you launch");
  assert.equal(difficulty({ ...facts, docsFound: false }).label, "We couldn't find enough to say");
  assert.equal(difficulty({ ...facts, steps: [step("Register", { label: "unverified" })] }).label, "We couldn't find enough to say");
});

test("finding nothing never makes it easy for customers", () => {
  for (const reviewRuledOut of [true, false]) assert.notEqual(difficulty({ ...facts, who: "others", reviewRuledOut }).label, "You can start right away");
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
  assert.deepEqual(total([step("Register the app"), step("Implement OAuth"), step("Submit for Review")]), [75, 280]);
  assert.equal(span([75, 280]), "1 h 15 min to 4 h 40 min");
});

test("a stage with no step is reported", () => {
  assert.deepEqual(missingStages([step("Register the app", { text: "Copy the client ID and set the callback URL." })]), ["Sign-in and token code", "Test call"]);
});

test("an approval wait is shown only for a published figure or a found review", () => {
  const figure = { text: "10 days", url: "https://acme.test/review", label: "sourced" };
  assert.deepEqual(approvalWait("Acme", false, figure), { text: "10 days", url: figure.url });
  assert.equal(approvalWait("Acme", true, null)!.text, "Not published: ask Acme");
  assert.equal(approvalWait("Acme", true, { ...figure, label: "community" })!.text, "Not published: ask Acme");
  assert.equal(approvalWait("Acme", false, null), null);
});

test("saved guides get a plan per audience", async () => {
  const gmail = await view("gmail");
  assert.equal(gmail.others.plan.difficulty.label, "Gmail has to review your app first");
  assert.deepEqual([gmail.me.plan.missing, gmail.others.plan.missing], [[], []]);
  assert.equal((await view("linear")).others.plan.difficulty.label, "Check with Linear before you launch");
  const github = await view("github");
  assert.equal(github.me.plan.difficulty.label, "You can start right away");
  assert.equal(github.me.plan.time, "22–58 minutes");
  assert.equal(github.others.plan.wait, null);
});

test("the plan screen is a numbered list without testing notes or a gate check", async () => {
  const html = renderToStaticMarkup(createElement(GuideView, { guide: (await fileGuide("github"))!, attempt: null }));
  const text = html.replaceAll("<!-- -->", "");
  assert.match(text, /about 22–58 minutes/);
  assert.match(text, /You do this/);
  assert.match(text, /Your agent can/);
  for (const gone of [/Approval wait/, /Gate check/, /chosen by hand/, /in our test/, /steps confirmed/, /10 min to/]) assert.ok(!gone.test(text), String(gone));
});

test("a guide with a missing stage gets no total", async () => {
  const guide = (await fileGuide("outlook"))!;
  assert.equal(guideView(guide, null).me.plan.time, null);
  const html = renderToStaticMarkup(createElement(GuideView, { guide, attempt: null }));
  assert.match(html, /Incomplete guide: time not estimated/);
  assert.match(html, /Unconfirmed/);
});

test("a passed real test lets you start, unless a gate was found", () => {
  const tried = { ...facts, tested: true, steps: [step("Register the app", { label: "unverified" })] };
  assert.equal(difficulty(tried).label, "You can start right away");
  assert.equal(difficulty({ ...tried, gates: [review] }).label, "Acme has to review your app first");
  assert.equal(difficulty({ ...tried, who: "others" }).label, "Check with Acme before you launch");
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

test("a range past 90 minutes is shown in half hours", () => {
  assert.equal(about([22, 58]), "22–58 minutes");
  assert.equal(about([40, 90]), "40–90 minutes");
  assert.equal(about([108, 381]), "2–6.5 hours");
});

test("customers are told what comes before launch, and the line needs a closing review step", async () => {
  const page = async (slug: string, who: "me" | "others") => renderToStaticMarkup(createElement(GuideView, { guide: (await fileGuide(slug))!, attempt: null, who }));
  const gmail = await page("gmail", "others");
  assert.match(gmail, /Before customers can use it/);
  assert.match(gmail, /You can build and test first/);
  assert.ok(!(await page("gmail", "me")).includes("Before customers"));
  const asana = await page("asana", "others");
  assert.match(asana, /Before customers can use it/);
  assert.ok(!asana.includes("You can build and test first"));
});
