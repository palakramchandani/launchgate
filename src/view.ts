import extras from "../data/extras.json";
import { flowWarning, hasDocs } from "./discover.ts";
import { toMarkdown } from "./markdown.ts";
import { PINNED } from "./pinned.ts";
import { approvalWait, difficulty, isCode, kindOf, MINUTES, missingStages, span, stepsFor, total } from "./plan.ts";
import { ACCESS, type Attempt, type Claim, type Guide } from "./schema.ts";
import { host, isOfficial } from "./verify.ts";
import { DATA, GATE_NAMES, launch, type Who } from "./words.ts";

type Extra = { formUrl: string; values: string[][]; test: string };

// Only a checked claim gets a link, and only http(s) addresses become links.
const linkOf = (c: Claim) => (c.label !== "unverified" && c.evidence && host(c.evidence.url) ? c.evidence.url : null);
const line = (c: Claim) => ({ text: c.text, label: c.label, url: linkOf(c) });

/** Everything the guide screens show, worked out on the server from the saved guide. */
export function guideView(guide: Guide, attempt: Attempt | null) {
  const sourced = [...guide.gates.map((g) => g.claim), ...guide.steps, ...guide.gotchas].filter((c) => c.label === "sourced").map((c) => c.evidence!.url);
  const docs = [...new Set([...sourced, ...guide.sources.filter((u) => isOfficial(u, guide.officialDomains))])].slice(0, 3);

  const steps = guide.steps.map((s) => ({
    title: s.title,
    actor: s.actor,
    doneWhen: s.doneWhen,
    copy: s.copy ?? [],
    quote: s.label === "sourced" ? s.evidence!.quote : null,
    range: span(MINUTES[kindOf(s)]),
    ...line(s),
  }));
  const found = hasDocs(guide);
  const reviewRuledOut = guide.gates.some((g) => g.kind === "provider_review" && g.status === "not_found" && g.claim.label === "sourced");
  const ownGates = launch(guide, "me", "any", false).gates.length;

  const version = (who: Who) => {
    const audiences = who === "me" ? ["team"] : ["customers", "public"];
    const gates = guide.gates
      .filter((g) => g.status === "found" && (!g.claim.appliesTo.audiences.length || g.claim.appliesTo.audiences.some((a) => audiences.includes(a))))
      .map((g) => ({
        ...line(g.claim),
        name: GATE_NAMES[g.kind],
        when: g.claim.appliesTo.access.length && g.claim.appliesTo.access.length < ACCESS.length ? g.claim.appliesTo.access.map((a) => DATA[a]).join(" or ") : "",
      }));
    const a = launch(guide, who, "any", !!attempt?.liveCheckPassed);
    const time = guide.timeToProduction;
    const applies = !time.appliesTo.audiences.length || time.appliesTo.audiences.some((x) => audiences.includes(x));
    const production = who === "others" && applies && time.label !== "unverified" ? line(time) : null;
    const shown = stepsFor(steps, who, ownGates);
    const tested = who === "me" && !!attempt?.liveCheckPassed;
    const plan = {
      difficulty: difficulty({ app: guide.app, who, docsFound: found, gates, reviewRuledOut, tested, steps: shown }),
      you: shown.filter((s) => !isCode(s)).length,
      agent: shown.filter(isCode).length,
      time: span(total(shown)),
      // A published figure for the audience in view; your own use only needs one if a gate applies to it.
      wait: approvalWait(guide.app, who, gates.length, applies && (who === "others" || gates.length) && time.label !== "unverified" ? line(time) : null),
      missing: missingStages(shown),
    };
    return { title: a.title, good: a.good, question: a.question, open: a.open, gates, production, steps: shown, plan };
  };

  return {
    slug: guide.slug,
    app: guide.app,
    logo: guide.composio.toolkit ?? guide.slug,
    date: guide.checkedOn,
    found,
    handChosen: !!PINNED[guide.slug],
    tested: !!attempt?.liveCheckPassed,
    flow: guide.flow ? { text: flowWarning(guide.flow), terms: guide.flow.terms, url: guide.flow.url } : null,
    docs,
    // Where to send the reader for a stage the guide does not cover.
    docsUrl: docs[0] ?? (guide.officialDomains[0] ? `https://${guide.officialDomains[0]}` : null),
    me: version("me"),
    others: version("others"),
    gotchas: guide.gotchas.map(line),
    blockers: guide.blockers.map((b) => ({ problem: b.problem, ...line(b.whatToDo) })),
    milestones: guide.milestones.map(line),
    gateCheck: guide.gates.map((g) => ({ name: GATE_NAMES[g.kind], status: g.status === "not_found" ? "not found" : g.status, ...line(g.claim) })),
    ask: guide.timeToProduction.ask ?? null,
    composio: { status: guide.composio.status, url: guide.composio.toolkit ? `https://composio.dev/auth/${encodeURIComponent(guide.composio.toolkit)}` : null },
    extra: (extras as Record<string, Extra>)[guide.slug] ?? null,
    markdown: toMarkdown(guide, { audience: "public", access: "read" }),
  };
}
export type View = ReturnType<typeof guideView>;
