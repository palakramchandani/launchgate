import type { ReactNode } from "react";
import type { Attempt, Claim, Guide } from "../../../src/schema.ts";
import { host } from "../../../src/verify.ts";

const TONE: Record<Claim["label"], string> = {
  tested: "bg-blue-100 text-blue-900",
  sourced: "bg-green-100 text-green-900",
  community: "bg-amber-100 text-amber-900",
  unverified: "bg-neutral-100 text-neutral-600",
};
const GATE_NAMES = {
  payment: "Payment", sales_call: "Sales call", id_check: "ID check", captcha: "CAPTCHA",
  provider_review: "Provider review", domain_verification: "Domain verification",
};
const WHO = { team: "your own team", customers: "customers", public: "the public" };
const DATA = { sign_in: "sign-in", read: "reading data", read_sensitive: "reading sensitive data", write: "writing data" };

const Badge = ({ label }: { label: Claim["label"] }) => (
  <span className={`mr-2 inline-block rounded px-1.5 py-0.5 text-xs font-medium ${TONE[label]}`}>
    {label[0].toUpperCase() + label.slice(1)}
  </span>
);

function Source({ claim }: { claim: Claim }) {
  // Only http(s) addresses become links.
  if (!claim.evidence || !host(claim.evidence.url)) return null;
  return (
    <a className="ml-1 text-sm text-blue-700 underline" href={claim.evidence.url} target="_blank" rel="noreferrer" title={claim.evidence.quote}>
      {host(claim.evidence.url)}
    </a>
  );
}

function Line({ claim }: { claim: Claim }) {
  // A link or a scope beside an unverified claim would read as support for it.
  const checked = claim.label !== "unverified";
  const { audiences, access } = checked ? claim.appliesTo : { audiences: [], access: [] };
  const scope = [audiences.length && `for ${audiences.map((a) => WHO[a]).join(", ")}`, access.length && `when ${access.map((a) => DATA[a]).join(", ")}`]
    .filter(Boolean)
    .join(", ");
  return (
    <>
      <Badge label={claim.label} />
      {claim.text}
      {scope && <span className="text-sm text-neutral-500"> Applies {scope}.</span>}
      {checked && <Source claim={claim} />}
      {claim.ask && <span className="mt-1 block text-sm text-neutral-600">{claim.ask}</span>}
    </>
  );
}

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="mt-8">
    <h2 className="mb-3 text-lg font-semibold">{title}</h2>
    {children}
  </section>
);

function Tested({ attempt }: { attempt: Attempt }) {
  return (
    <Section title="Tested">
      <p className="text-sm text-neutral-600">
        One real setup attempt on {attempt.date}
        {attempt.startedAt ? `, started ${attempt.startedAt}` : ""}.{" "}
        {attempt.liveCheckPassed ? "A real API call with the new credentials succeeded." : "No real API call has succeeded yet."}
      </p>
      <ul className="mt-3 space-y-2">
        {attempt.facts.map((f) => (
          <li key={f}><Badge label="tested" />{f}</li>
        ))}
      </ul>
      <h3 className="mt-4 font-medium">Done</h3>
      <ul className="list-disc pl-5">{attempt.done.map((d) => <li key={d}>{d}</li>)}</ul>
      {!!attempt.humanSteps?.length && (
        <>
          <h3 className="mt-4 font-medium">Where a person had to step in</h3>
          <ul className="list-disc pl-5">{attempt.humanSteps.map((s) => <li key={s}>{s}</li>)}</ul>
        </>
      )}
      {attempt.stoppedAt && <p className="mt-4"><span className="font-medium">Stopped at:</span> {attempt.stoppedAt}</p>}
      <p className="mt-2"><span className="font-medium">Next action:</span> {attempt.nextAction}</p>
    </Section>
  );
}

export function GuideView({ guide, attempt }: { guide: Guide; attempt: Attempt | null }) {
  return (
    <main className="mx-auto max-w-3xl px-5 py-10 leading-relaxed">
      <h1 className="text-3xl font-bold">{guide.app}</h1>
      <p className="mt-1 text-sm text-neutral-500">Agent-generated, checked {guide.checkedOn}</p>

      {attempt && <Tested attempt={attempt} />}

      <Section title="Time">
        <p className="font-medium">To first connection</p>
        <p className="mb-3"><Line claim={guide.timeToFirstConnection} /></p>
        <p className="font-medium">To production</p>
        <p><Line claim={guide.timeToProduction} /></p>
      </Section>

      <Section title="Gate check">
        <ul className="space-y-2">
          {guide.gates.map((g) => (
            <li key={g.kind}>
              <span className="font-medium">{GATE_NAMES[g.kind]}: {g.status === "not_found" ? "not found" : g.status}</span>
              <div><Line claim={g.claim} /></div>
            </li>
          ))}
        </ul>
      </Section>

      <Section title="Steps">
        <ol className="list-decimal space-y-3 pl-5">
          {guide.steps.map((s) => (
            <li key={s.title}>
              <span className="font-medium">{s.title}</span>{" "}
              <span className="text-sm text-neutral-500">({s.actor === "human" ? "you" : "agent"})</span>
              <div><Line claim={s} /></div>
              <p className="text-sm text-neutral-600">Done when: {s.doneWhen}</p>
            </li>
          ))}
        </ol>
      </Section>

      {!!guide.gotchas.length && (
        <Section title="Watch out for">
          <ul className="space-y-2">{guide.gotchas.map((c) => <li key={c.text}><Line claim={c} /></li>)}</ul>
        </Section>
      )}
      {!!guide.blockers.length && (
        <Section title="If you get blocked">
          <ul className="space-y-2">
            {guide.blockers.map((b) => (
              <li key={b.problem}><span className="font-medium">{b.problem}</span><div><Line claim={b.whatToDo} /></div></li>
            ))}
          </ul>
        </Section>
      )}
      {!!guide.milestones.length && (
        <Section title="Optional: marketplace listing">
          <ul className="space-y-2">{guide.milestones.map((c) => <li key={c.text}><Line claim={c} /></li>)}</ul>
        </Section>
      )}

      <Section title="Composio">
        <p>
          {guide.composio.status === "managed" ? "Composio offers a managed app for this provider." : guide.composio.status === "not_managed" ? "Composio has no managed app for this provider." : "We could not tell whether Composio has a managed app."}
        </p>
      </Section>
    </main>
  );
}
