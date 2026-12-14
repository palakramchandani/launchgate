// The plan a developer reads first: difficulty, effort, time and missing stages.
// All of it is worked out from the saved guide, so no model is called.
import type { Who } from "./words.ts";

export type Kind = "register" | "keys" | "consent" | "code" | "test" | "review" | "other";

// Hands-on minutes for one step of each type. These are our estimates, not the provider's figures.
export const MINUTES: Record<Kind, [number, number]> = {
  register: [5, 10],
  keys: [3, 8],
  consent: [10, 20],
  code: [10, 30],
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

// The headline of the plan screen, and one line under it.
export function difficulty(f: Facts): Difficulty {
  const start = { label: "You can start right away", reason: "We found no approval step for your own account." };
  const cant = (reason: string) => ({ label: "We couldn't find enough to say", reason });
  // A recorded real attempt settles your own use, unless a gate was found.
  if (f.who === "me" && f.tested && !f.gates.length) return start;
  if (!f.docsFound) return cant(`We did not read an official sign-in page for ${f.app}.`);
  const review = f.gates.filter((g) => g.name === "Provider review");
  if (review.length) {
    // A review that only some kinds of access need must not read as one every app needs.
    const when = review.every((g) => g.when) ? `This applies when ${review.map((g) => g.when).join(" or ")}.` : f.who === "me" ? "This applies even to your own account." : "Do this before your customers connect.";
    return { label: `${f.app} has to review your app first`, reason: when };
  }
  if (f.gates.length) return { label: "There's something to sort out first", reason: `${f.gates.map((g) => g.name).join(", ")}.` };
  if (f.who === "others")
    return {
      label: `Check with ${f.app} before you launch`,
      reason: f.reviewRuledOut ? `A page of theirs says no review is needed. Confirm it before you launch.` : "We couldn't find whether they need to approve it.",
    };
  // "Official steps" means at least one step shown here is quoted from the provider.
  if (!f.steps.some((s) => s.label === "sourced")) return cant(`No setup step for your own account could be confirmed against ${f.app}'s docs.`);
  return start;
}

export const minutes = (n: number) => (n < 60 ? `${n} min` : `${Math.floor(n / 60)} h${n % 60 ? ` ${n % 60} min` : ""}`);
export const span = ([low, high]: [number, number]) => `${minutes(low)} to ${minutes(high)}`;

export const total = (steps: PlanInput[]) =>
  steps.reduce<[number, number]>(([low, high], s) => [low + MINUTES[kindOf(s)][0], high + MINUTES[kindOf(s)][1]], [0, 0]);

/** A range reaching past 90 minutes is given in hours, to the nearest half. */
export function about([low, high]: [number, number]) {
  const hours = (n: number) => Math.round(n / 30) / 2;
  return high > 90 ? `${hours(low)}–${hours(high)} hours` : `${low}–${high} minutes`;
}

/** A total would read as the whole job, so a guide with a missing stage gets none. */
export function handsOn(steps: PlanInput[]) {
  if (missingStages(steps).length) return null;
  return about(total(steps));
}

/** Shown only when there is something to say: a published figure, or a review with no figure. */
export function approvalWait(app: string, reviewFound: boolean, published: { text: string; url: string | null; label: string } | null) {
  if (published?.label === "sourced" && published.url) return { text: published.text, url: published.url };
  return reviewFound ? { text: `Not published: ask ${app}`, url: null } : null;
}
