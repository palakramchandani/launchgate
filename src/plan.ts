// The plan a developer reads first: difficulty, effort, time and missing stages.
// All of it is worked out from the saved guide, so no model is called.
import type { Who } from "./words.ts";

export type Kind = "register" | "keys" | "consent" | "code" | "test" | "review" | "other";

// Hands-on minutes for one step of each type. These are our estimates, not the provider's figures.
export const MINUTES: Record<Kind, [number, number]> = {
  register: [5, 10],
  keys: [3, 8],
  consent: [10, 20],
  code: [15, 45],
  test: [2, 5],
  review: [60, 240],
  other: [5, 30],
};

export type PlanInput = { title: string; text: string; actor: "agent" | "human"; label: string };

export const isCode = (s: PlanInput) => s.actor === "agent" || /implement|exchange|api call|test/i.test(s.title);
export const isReview = (s: PlanInput) => /review|verif|marketplace|submit|publish/i.test(s.title);

// Decided by the title. The first match wins, so "Send user to consent screen" is code, not setup.
export function kindOf({ title }: PlanInput): Kind {
  if (/\b(submit|submission|review|marketplace|publish\w*|listing)\b|(publisher|app|oauth)[ -]verification/i.test(title)) return "review";
  if (/get (the )?user'?s?.{0,3} consent|\btest\b|api call|first call/i.test(title)) return "test";
  if (/implement|exchange|redirect (the )?user|send (the )?user|authoriz\w*|login flow|sign[- ]?in flow|pkce|oauth flow/i.test(title)) return "code";
  if (/consent screen/i.test(title)) return "consent";
  if (/credential|client (id|secret)|api key|\bkeys?\b|redirect|callback|configure oauth/i.test(title)) return "keys";
  if (/regist|create .*\b(app|integration|client|connection)\b/i.test(title)) return "register";
  return "other";
}

/** Review steps are for other people, unless a gate applies to your own use too. */
export const stepsFor = <T extends PlanInput>(steps: T[], who: Who, ownGates: number) =>
  steps.filter((s) => who === "others" || ownGates > 0 || !isReview(s));

// The stages any OAuth setup has. A stage no step covers is reported, not filled in.
const STAGES: [string, (s: PlanInput) => boolean][] = [
  ["Register the app", (s) => kindOf(s) === "register"],
  ["Client keys", (s) => kindOf(s) === "keys" || /client[ _-]?(id|secret)|credential|api key/i.test(`${s.title} ${s.text}`)],
  ["Redirect URL", (s) => /redirect|callback/i.test(`${s.title} ${s.text}`)],
  ["Sign-in and token code", (s) => kindOf(s) === "code"],
  ["Test call", (s) => kindOf(s) === "test"],
];
export const missingStages = (steps: PlanInput[]) => STAGES.filter(([, has]) => !steps.some(has)).map(([name]) => name);

export type Difficulty = { label: string; reason: string };

type Facts = {
  app: string;
  who: Who;
  docsFound: boolean;
  gates: { name: string; when: string }[]; // found gates that apply to this audience
  reviewRuledOut: boolean;
  tested: boolean;
  steps: PlanInput[]; // the steps shown to this audience
};

export function difficulty(f: Facts): Difficulty {
  const cant = (reason: string) => ({ label: "Can't tell yet", reason });
  const sourced = f.steps.filter((s) => s.label === "sourced").length;
  // A recorded real attempt settles your own use, unless a gate was found.
  if (f.who === "me" && f.tested && !f.gates.length)
    return { label: "Straightforward to start", reason: `Your own use, and no gate found. A real API call passed in our test. ${sourced} of ${f.steps.length} steps are confirmed by ${f.app}'s docs.` };
  if (!f.docsFound) return cant(`We did not read an official sign-in page for ${f.app}.`);
  const named = f.gates.map((g) => (g.when ? `${g.name.toLowerCase()} (when ${g.when})` : g.name.toLowerCase())).join(", ");
  if (f.gates.some((g) => g.name === "Provider review"))
    return { label: "Needs provider review", reason: `Found in ${f.app}'s pages: ${named}.` };
  if (f.gates.length) return { label: "Extra checks needed", reason: `Found in ${f.app}'s pages: ${named}.` };
  if (f.who === "others")
    return {
      label: "Approval unconfirmed",
      reason: f.reviewRuledOut
        ? "A provider page rules out review, but no launch to customers was tested."
        : "We found no approval gate for customers, which does not show there is none.",
    };
  // "Official steps" means at least one step shown here is quoted from the provider.
  if (!sourced) return cant(`No setup step for your own use could be confirmed against ${f.app}'s docs.`);
  return {
    label: "Straightforward to start",
    reason: `Your own use, and no gate found. ${sourced} of ${f.steps.length} steps are confirmed by ${f.app}'s docs.`,
  };
}

export const minutes = (n: number) => (n < 60 ? `${n} min` : `${Math.floor(n / 60)} h${n % 60 ? ` ${n % 60} min` : ""}`);
export const span = ([low, high]: [number, number]) => `${minutes(low)} to ${minutes(high)}`;

export const total = (steps: PlanInput[]) =>
  steps.reduce<[number, number]>(([low, high], s) => [low + MINUTES[kindOf(s)][0], high + MINUTES[kindOf(s)][1]], [0, 0]);

/** Step counts and a total would read as the whole job, so a guide with a missing stage gets neither. */
export function effort(steps: PlanInput[]) {
  if (missingStages(steps).length) return null;
  const agent = steps.filter(isCode).length;
  return { you: steps.length - agent, agent, time: span(total(steps)) };
}

export function approvalWait(app: string, who: Who, gates: number, published: { text: string; url: string | null; label: string } | null) {
  if (published?.label === "sourced" && published.url) return { text: published.text, url: published.url };
  if (who === "me" && !gates) return { text: "No approval step found for your own use.", url: null };
  return { text: `Not published: ask ${app}`, url: null };
}
