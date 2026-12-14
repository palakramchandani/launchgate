import extras from "../../../data/extras.json";
import { toMarkdown } from "../../../src/markdown.ts";
import { PINNED } from "../../../src/pinned.ts";
import { ACCESS, type Attempt, type Claim, type Guide } from "../../../src/schema.ts";
import { host } from "../../../src/verify.ts";
import { DATA, GATE_NAMES, launch, type Who } from "../../../src/words.ts";
import type { Access } from "../../../src/schema.ts";
import { CopyButton } from "./CopyButton.tsx";
import { Steps } from "./Steps.tsx";

type Extra = { formUrl: string; values: string[][]; test: string };

// Only a checked claim gets a link, and only http(s) addresses become links.
const linkOf = (c: Claim) => (c.label !== "unverified" && c.evidence && host(c.evidence.url) ? c.evidence.url : null);

function Line({ claim }: { claim: Claim }) {
  const url = linkOf(claim);
  return (
    <>
      {claim.label === "community" && <span className="who">Not from the provider</span>}
      {claim.label === "unverified" && <span className="who">Unconfirmed</span>} {claim.text}{" "}
      {url && <a className="src" href={url} target="_blank" rel="noreferrer" title={claim.evidence!.quote}>{host(url)} ↗</a>}
    </>
  );
}

const agentPrompt = (guide: Guide, test: string) =>
  `Write and run a local script that tests OAuth with ${guide.app}. Listen on http://localhost:3000/callback. Print the authorize link with a random state. On callback, check the state, exchange the code using the client ID and secret in .env, make one read-only API call and print pass or fail. Never print or save secrets or tokens. Handle expiring tokens and refresh. Use ${guide.app}'s official documentation for addresses and scopes. ${test}`.trim();

export function GuideView({ guide, attempt, who = "me", access = "read" }: { guide: Guide; attempt: Attempt | null; who?: Who; access?: Access }) {
  const tested = !!attempt?.liveCheckPassed;
  const a = launch(guide, who, access, tested);
  const extra = (extras as Record<string, Extra>)[guide.slug];
  const to = (w: Who, d: Access) => `/guides/${guide.slug}?who=${w}&data=${d}`;
  const dated = guide.gotchas.find((c) => c.label === "sourced" && /\b(from|starting|as of) [A-Z]?\w+ \d{1,2},? \d{4}/i.test(c.text));
  const composio = guide.composio.toolkit ? `https://composio.dev/auth/${encodeURIComponent(guide.composio.toolkit)}` : null;

  return (
    <main>
      <p><a className="src" href="/">All guides</a></p>
      <h1>Connect your app to {guide.app}</h1>
      <p className="sub">What you need to do, how long it takes, and what could stop you.</p>
      <p className="note">Agent-generated, checked {guide.checkedOn}.{PINNED[guide.slug] && " Some official pages and statements here were chosen by hand."}</p>

      <p className="q">Who will connect their {guide.app} account?</p>
      <div className="seg">
        <a href={to("me", access)} aria-current={who === "me" ? "true" : undefined}>Just me</a>
        <a href={to("others", access)} aria-current={who === "others" ? "true" : undefined}>Other people too</a>
      </div>
      <p className="q">What will your app do?</p>
      <div className="seg">
        {ACCESS.map((d) => <a key={d} href={to(who, d)} aria-current={d === access ? "true" : undefined}>{DATA[d]}</a>)}
      </div>

      <div className={a.good ? "ans" : "ans amber"}>
        <h2>{a.title}</h2>
        <p><b>{guide.steps.length} steps.</b>{a.gates.length ? ` Gates: ${a.gates.join(", ")}.` : " No approval came up for this choice."}</p>
        <p className="note">First connection: {a.first}</p>
        {who === "others" && <p className="note">Production: {a.production}</p>}
        {!!a.more.length && <p className="note"><b>More gates apply when {a.more.join(" or ")}.</b></p>}
        {tested && (
          <p className="note">
            We did a setup ourselves on {attempt!.date} and a real API call passed. <a className="src" href={`/audit#test-${guide.slug}`}>See the test</a>
          </p>
        )}
        {a.question && (
          <>
            <p className="note">Ask {guide.app} before you set a launch date:</p>
            <div className="copy"><span>{a.question}</span><CopyButton label="Copy" text={a.question} /></div>
          </>
        )}
      </div>

      {dated && <p className="warn"><Line claim={dated} /></p>}

      {extra && (
        <div className="card">
          <b>What we typed in {guide.app}&apos;s form</b>
          {extra.values.map(([k, v]) => (
            <div key={k} className="copy"><small>{k}</small><span>{v}</span><CopyButton label="Copy" text={v} /></div>
          ))}
          <a className="btn" href={extra.formUrl} target="_blank" rel="noreferrer">Open the form ↗</a>
        </div>
      )}

      <div style={{ marginTop: 22 }}>
        <Steps
          prompt={agentPrompt(guide, extra?.test ?? "")}
          steps={guide.steps.map((s) => ({ title: s.title, actor: s.actor, text: s.text, doneWhen: s.doneWhen, label: s.label, url: linkOf(s) }))}
        />
      </div>

      <div className="card">
        <b>Gate check</b>
        <ul>
          {guide.gates.map((g) => (
            <li key={g.kind}>
              <b>{GATE_NAMES[g.kind]}: {g.status === "not_found" ? "not found" : g.status}</b>
              {g.claim.label !== "unverified" && <div><Line claim={g.claim} /></div>}
            </li>
          ))}
        </ul>
        {guide.timeToProduction.ask && <p className="note">{guide.timeToProduction.ask}</p>}
      </div>

      {!!guide.gotchas.length && (
        <details className="card"><summary>Watch out for</summary><ul>{guide.gotchas.map((c, i) => <li key={i}><Line claim={c} /></li>)}</ul></details>
      )}
      {!!guide.blockers.length && (
        <details className="card">
          <summary>Something not working?</summary>
          <ul>{guide.blockers.map((b, i) => <li key={i}><b>{b.problem}</b> <Line claim={b.whatToDo} /></li>)}</ul>
        </details>
      )}
      {!!guide.milestones.length && (
        <details className="card"><summary>Optional: marketplace listing</summary><ul>{guide.milestones.map((c, i) => <li key={i}><Line claim={c} /></li>)}</ul></details>
      )}
      <details className="card">
        <summary>Skip your own app for now?</summary>
        <p>
          {guide.composio.status === "managed" ? "Composio has a managed app for this provider, so you can try it before registering your own. You still need your own to show your app's name to users and to control its scopes."
            : guide.composio.status === "not_managed" ? "Composio has no managed app for this provider, so you need your own."
            : "We could not tell whether Composio has a managed app for this provider."}
          {composio && <> <a className="src" href={composio} target="_blank" rel="noreferrer">Composio&apos;s setup page ↗</a></>}
        </p>
      </details>
      <details className="card">
        <summary>How do we know this?</summary>
        <ul>
          <li><b>Tested:</b> {tested ? <a className="src" href={`/audit#test-${guide.slug}`}>one real setup, described on the audit page</a> : "not attempted."}</li>
          <li><b>From the provider:</b> linked statements are quoted from that page.</li>
          <li><b>Not settled:</b> {a.open.join(", ") || "nothing"}. No provider approval was tested.</li>
        </ul>
      </details>
      <CopyButton label="Copy as Markdown" text={toMarkdown(guide, { audience: who === "me" ? "team" : "public", access })} />
    </main>
  );
}
