import type { Attempt, Guide } from "../../src/schema.ts";
import { PINNED } from "../../src/pinned.ts";
import { host } from "../../src/verify.ts";

export type Correction = {
  id: number; app: string; topic: string; agentSaid: string; sourceShowed: string; change: string; result: string; handChecked: boolean;
  source: { url: string; quote: string } | null; officialDocs?: { url: string; quote: string };
};
export type Check = { app: string; claim: string; url: string; quote: string; result: "Confirmed" | "Corrected" | "Couldn't verify" | null; note: string; ai?: "Supported" | "Overstated" | "Not found" };

const Link = ({ url }: { url: string }) =>
  host(url) ? <a className="text-blue-700 underline" href={url} target="_blank" rel="noreferrer">{host(url)}</a> : null;

export function AuditView({ guides, attempts, others, corrections, checks }: {
  guides: Guide[]; attempts: Record<string, Attempt>; others: number; corrections: Correction[]; checks: Check[];
}) {
  const tested = guides.filter((g) => attempts[g.slug]);
  const name = (slug: string) => guides.find((g) => g.slug === slug)?.app ?? slug;
  const checked = checks.filter((c) => c.result).length;
  const pre = checks.filter((c) => c.ai);
  const preCount = (ai: Check["ai"]) => pre.filter((c) => c.ai === ai).length;
  return (
    <>
    <div className="top"><b>OAuth setup guides</b><span><a className="navbtn" href="/">Search</a></span></div>
    <main>
    <div className="card">
      <h1 className="mt-3">Audit</h1>
      <p className="mt-2 text-neutral-600">What was tried for real, what was wrong, and what nobody has checked yet.</p>
      <p className="mt-4 rounded border border-amber-400 bg-amber-50 p-3">
        <strong>No provider approval was tested.</strong> No app was submitted for review, verification or a marketplace listing. Each test
        used the developer's own account and a callback on their own computer.
      </p>

      <h2 className="mt-8 text-xl font-semibold">Setup tests</h2>
      <ul className="mt-2">
        {guides.map((g) => (
          <li key={g.slug}>
            <a className="text-blue-700 underline" href={`/guides/${g.slug}`}>{g.app}</a>:{" "}
            {attempts[g.slug] ? <a className="underline" href={`#test-${g.slug}`}>{attempts[g.slug].liveCheckPassed ? "tested, real API call passed" : "tried, no API call passed"}</a> : "not attempted"}
            . {g.steps.filter((s) => s.label === "sourced").length} of {g.steps.length} steps confirmed by the provider&apos;s docs.
            {PINNED[g.slug] && " Some official pages and statements were chosen by hand."}
          </li>
        ))}
      </ul>
      <p className="mt-2 text-sm text-neutral-600">The other {others} apps in the library were not attempted.</p>

      {tested.map((g) => {
        const a = attempts[g.slug];
        return (
          <section key={g.slug} id={`test-${g.slug}`} className="item">
            <h3 className="font-semibold">{g.app}, {a.date}{a.startedAt ? `, started ${a.startedAt}` : ""}</h3>
            <ul className="mt-2 list-disc pl-5">{a.facts.map((f) => <li key={f}>{f}</li>)}</ul>
            <p className="mt-3 font-medium">Done</p>
            <ul className="list-disc pl-5">{a.done.map((d) => <li key={d}>{d}</li>)}</ul>
            {!!a.humanSteps?.length && (
              <>
                <p className="mt-3 font-medium">Where a person had to step in</p>
                <ul className="list-disc pl-5">{a.humanSteps.map((s) => <li key={s}>{s}</li>)}</ul>
              </>
            )}
            {a.stoppedAt && <p className="mt-3">Stopped at: {a.stoppedAt}</p>}
          </section>
        );
      })}

      <h2 className="mt-10 text-xl font-semibold">Corrections ({corrections.length})</h2>
      <p className="text-sm text-neutral-600">Wrong or missing claims the agent produced, found while building. The fixes were made by the builder.</p>
      <ul className="mt-3 space-y-4">
        {corrections.map((c) => (
          <li key={c.id} className="item">
            <p className="font-semibold">{name(c.app)}: {c.topic} <span className="font-normal text-neutral-500">({c.result}{c.handChecked ? ", checked by hand" : ""})</span></p>
            <p className="mt-1"><span className="font-medium">Agent said:</span> {c.agentSaid}</p>
            <p><span className="font-medium">Source showed:</span> {c.sourceShowed} {c.source && <Link url={c.source.url} />}</p>
            {c.source && <p className="text-sm text-neutral-600">“{c.source.quote}”</p>}
            {c.officialDocs && <p className="text-sm text-neutral-600">Official docs: “{c.officialDocs.quote}” <Link url={c.officialDocs.url} /></p>}
            <p><span className="font-medium">Changed:</span> {c.change}</p>
          </li>
        ))}
      </ul>

      {!!pre.length && (
        <>
          <h2 className="mt-10 text-xl font-semibold">AI pre-check of {pre.length} claims</h2>
          <p className="text-sm text-neutral-600">
            {preCount("Supported")} supported, {preCount("Overstated")} overstated, {preCount("Not found")} not found. An AI compared each claim with
            its source. This is not a check by a person.
          </p>
          <ul className="mt-2 list-disc pl-5">
            {pre.filter((c) => c.ai !== "Supported").map((c, i) => <li key={i}><span className="font-medium">{name(c.app)}, {c.ai!.toLowerCase()}:</span> {c.claim} {c.note}</li>)}
          </ul>
        </>
      )}

      <h2 className="mt-10 text-xl font-semibold">Claims checked by a person: {checked} of {checks.length}</h2>
      <p className="text-sm text-neutral-600">A quote that is really on the page can still be misread, so these need a human to compare them.</p>
      <ul className="mt-3 space-y-3">
        {checks.map((c, i) => (
          <li key={i}>
            <p><span className="font-medium">{name(c.app)}:</span> {c.claim} <span className="text-neutral-500">({c.result ?? "not checked by a person"}{c.ai && `; AI pre-check: ${c.ai.toLowerCase()}`})</span></p>
            <p className="text-sm text-neutral-600">“{c.quote}” <Link url={c.url} /></p>
            {c.note && <p className="text-sm">{c.note}</p>}
          </li>
        ))}
      </ul>

      <h2 className="mt-10 text-xl font-semibold">Were the source pages live?</h2>
      <ul className="mt-2 text-sm">
        {guides.flatMap((g) => (g.liveChecks ?? []).map((c) => (
          <li key={g.slug + c.url}>{g.app}: {c.ok ? "live" : `not confirmed (${c.detail})`} <span className="break-all"><Link url={c.url} /></span></li>
        )))}
      </ul>
    </div>
    </main>
    </>
  );
}
