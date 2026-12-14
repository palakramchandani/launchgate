"use client";
import { useState, type ReactNode } from "react";
import { isCode } from "../../../src/plan.ts";
import type { View } from "../../../src/view.ts";
import type { Who } from "../../../src/words.ts";
import { Logo } from "../../ui/Logo.tsx";
import { CopyButton } from "./CopyButton.tsx";

type Step = View["me"]["steps"][number];
const DEFAULT_URL = "http://localhost:3000";

const Mark = ({ label }: { label: string }) =>
  label === "sourced" ? null : <span className="who plain">{label === "community" ? "Not from the provider" : "Unconfirmed"}</span>;

const Src = ({ url, children }: { url: string | null; children: ReactNode }) =>
  url ? <a className="src" href={url} target="_blank" rel="noreferrer">{children} ↗</a> : null;

const Said = ({ item }: { item: { text: string; label: string; url: string | null } }) => (
  <>
    <Mark label={item.label} /> {item.text} <Src url={item.url}>Source</Src>
  </>
);

function agentPrompt(view: View, steps: Step[], url: string) {
  const key = view.slug.toUpperCase().replace(/-/g, "_");
  const mine = steps.filter((s) => !isCode(s));
  const watch = view.gotchas.filter((g) => g.label === "sourced");
  return [
    view.flow ? `Add "Connect ${view.app}" to my app.` : `Add "Connect ${view.app}" (OAuth 2.0) to my app.`,
    `App URL: ${url}`,
    `Callback URL: ${url}/callback`,
    "",
    `First read the official docs:\n${view.docs.join("\n") || `Find ${view.app}'s own developer documentation.`}`,
    "",
    view.flow
      ? `${view.app} does not use standard OAuth 2.0 (its docs use ${view.flow.terms.join(", ")}). Do not use a generic OAuth library; follow the flow in the docs.\nYou do: the redirect to ${view.app}, the callback, every check the docs ask for, the token request, token storage, and one real API call to prove it works.`
      : `You do: the redirect to ${view.app} with a random state, the callback, the state check, the code-for-token exchange, token storage, refresh if tokens expire, and one real API call to prove it works.`,
    ...(steps.some((s) => s.copy.length) ? ["From the docs:", ...steps.filter((s) => s.quote).map((s) => `- ${s.text}`), ...watch.map((g) => `- ${g.text}`), ""] : []),
    `Read ${key}_CLIENT_ID and ${key}_CLIENT_SECRET (or the key and secret the docs name) from .env. Never print secrets or tokens.`,
    ...(view.extra ? [view.extra.test] : []),
    "",
    `I do these myself on ${view.app}. Stop and tell me when you need one:\n${mine.map((s) => `- ${s.title}`).join("\n") || "- Create the app and add the keys to .env"}`,
    ...(watch.length ? ["", `Watch out for:\n${watch.map((g) => `- ${g.text}`).join("\n")}`] : []),
    "",
    "If the docs disagree with this, follow the docs and tell me.",
  ].join("\n");
}

export function Wizard({ view, initialWho }: { view: View; initialWho: Who }) {
  const [screen, setScreen] = useState<"plan" | "step" | "agent" | "end">("plan");
  const [who, setWho] = useState<Who>(initialWho);
  const [url, setUrl] = useState(DEFAULT_URL);
  const [i, setI] = useState(0);
  const [done, setDone] = useState<number[]>([]);

  const v = view[who];
  const base = url.trim().replace(/\/+$/, "") || DEFAULT_URL;
  const { steps, plan } = v;
  const prompt = agentPrompt(view, steps, base);

  const go = (next: typeof screen) => {
    setScreen(next);
    scrollTo(0, 0);
  };
  const choose = (next: Who) => {
    setWho(next);
    setI(0);
    setDone([]);
    history.replaceState(null, "", `?who=${next}`);
  };

  const promptBox = (
    <>
      <textarea readOnly value={prompt} aria-label="Prompt for your coding agent" />
      <div className="row"><CopyButton className="pri" label="Copy prompt" text={prompt} /><span className="small mut">Paste into Claude Code, Cursor or Codex.</span></div>
    </>
  );

  function body() {
    if (screen === "agent")
      return (
        <>
          <h2>Prompt for your coding agent</h2>
          <p className="mut">It builds the code and tells you when it needs you.</p>
          {promptBox}
          <div className="row"><button className="sec" onClick={() => go("plan")}>Back</button></div>
        </>
      );

    if (screen === "end")
      return (
        <>
          <h1>{!plan.effort ? "End of the listed steps. This guide is incomplete." : done.length >= steps.length ? "All steps done" : `${done.length} of ${steps.length} steps done`}</h1>
          {!!view.gotchas.length && (
            <>
              <p className="mut">Before real users arrive:</p>
              <ul>{view.gotchas.map((g, n) => <li key={n}><Said item={g} /></li>)}</ul>
            </>
          )}
          <div className="row"><button className="sec" onClick={() => go("plan")}>Back to summary</button></div>
        </>
      );

    const s = steps[i];
    if (screen === "step" && s) {
      const code = isCode(s);
      const consent = !code && !view.flow && /consent|authoriz/i.test(s.title);
      return (
        <>
          <div className="rail">
            {steps.map((x, n) => <button key={n} className={n === i ? "now" : done.includes(n) ? "ok" : ""} onClick={() => setI(n)} aria-label={`Step ${n + 1}: ${x.title}`} />)}
          </div>
          <span className={code ? "who ag" : "who"}>{code ? "🤖 Your agent can do this" : "🙋 You do this"}</span> <span className="who plain">Estimate: {s.range}</span>
          <h2>{i + 1}. {consent ? "Try it: connect your own account" : s.title}</h2>
          <p>{consent ? `Open your app, click your connect button, then approve on ${view.app}'s screen.` : s.text}</p>
          {s.copy.map(([name, value]) => (
            <div key={name} className="copy"><small>{name}</small><code>{value}</code><CopyButton label="Copy" text={value} /></div>
          ))}
          {s.quote && <blockquote className="quote">From {view.app}&apos;s docs: “{s.quote}”</blockquote>}
          {i === 0 && view.extra && (
            <>
              {view.extra.values.map(([name, value]) => {
                const shown = value.replace(DEFAULT_URL, base);
                return <div key={name} className="copy"><small>{name}</small><code>{shown}</code><CopyButton label="Copy" text={shown} /></div>;
              })}
              <div className="row"><a className="btn pri" href={view.extra.formUrl} target="_blank" rel="noreferrer">Open the {view.app} page ↗</a></div>
            </>
          )}
          {code && promptBox}
          <p className="done">✓ Done when: {consent ? "you are back in your app, connected." : s.doneWhen}</p>
          {s.label !== "sourced" && <div className="tip"><Mark label={s.label} /> Menus may differ. Check this step in {view.app}&apos;s docs.</div>}
          <div className="row">
            <button className="pri" onClick={() => {
              setDone((d) => (d.includes(i) ? d : [...d, i]));
              if (i < steps.length - 1) setI(i + 1);
              else go("end");
            }}>Done, next</button>
            <button className="sec" onClick={() => (i ? setI(i - 1) : go("plan"))}>Back</button>
            <Src url={s.url ?? view.docs[0] ?? null}>{view.app} docs</Src>
          </div>
        </>
      );
    }

    const titles = (list: Step[]) => list.map((x, n) => <li key={n}>{x.title} <span className="mut">({x.range})</span></li>);
    const agent = steps.filter(isCode);
    const human = steps.filter((x) => !isCode(x));
    return (
      <>
        <h1><Logo slug={view.logo} app={view.app} />{view.app}</h1>
        <p className="small mut">Agent-generated, checked {view.date}.{view.handChosen && " Some official pages and statements here were chosen by hand."}</p>
        <div className="row">
          <button className={who === "me" ? "pri" : "sec"} aria-pressed={who === "me"} onClick={() => choose("me")}>Just me or my team</button>
          <button className={who === "others" ? "pri" : "sec"} aria-pressed={who === "others"} onClick={() => choose("others")}>My customers</button>
        </div>
        <h2 className="verdict">{plan.difficulty.label}</h2>
        <p>{plan.difficulty.reason}</p>
        {view.tested && who === "me" && <p className="small mut">We set this up ourselves and a real API call passed. <a className="src" href={`/audit#test-${view.slug}`}>See the test</a></p>}
        {view.flow && <div className="tip"><b>Not standard OAuth 2.0.</b> {view.flow.text} <Src url={view.flow.url}>Source</Src></div>}
        <dl className="facts">
          {plan.effort ? (
            <>
              <dt>Effort</dt><dd>You: {plan.effort.you} {plan.effort.you === 1 ? "step" : "steps"}. Agent: {plan.effort.agent} {plan.effort.agent === 1 ? "step" : "steps"}.</dd>
              <dt>Hands-on time</dt><dd>{plan.effort.time} <span className="who plain">estimate</span></dd>
            </>
          ) : (
            <><dt>Effort</dt><dd>Incomplete guide: time not estimated</dd></>
          )}
          <dt>Approval wait</dt><dd>{plan.wait.text} <Src url={plan.wait.url}>Source</Src></dd>
        </dl>
        {v.gates.map((g, n) => (
          <div key={n} className="tip"><b>{g.name}.</b> {g.text}{g.when && ` Applies when ${g.when}.`} <Src url={g.url}>Source</Src></div>
        ))}
        {v.question && <div className="copy"><small>Ask them</small><code>{v.question}</code><CopyButton label="Copy" text={v.question} /></div>}
        <div className="can">
          <div className="ok-a"><b>🤖 Your agent can</b>{agent.length ? <ul>{titles(agent)}</ul> : <p>No code step was found in the docs.</p>}</div>
          <div className="ok-h"><b>🙋 You take over to</b>{human.length ? <ul>{titles(human)}</ul> : <p>No step of yours was found in the docs.</p>}</div>
        </div>
        <p className="small mut">Times are estimates of hands-on work, not waiting. Keep the client secret private.</p>
        {!!plan.missing.length && (
          <ul>{plan.missing.map((stage) => <li key={stage}><b>{stage}.</b> Not found in the docs: check <Src url={view.docsUrl}>{view.app} docs</Src>{!view.docsUrl && `${view.app} docs`}</li>)}</ul>
        )}
        <details>
          <summary>Gate check</summary>
          <ul>{view.gateCheck.map((g) => <li key={g.name}><b>{g.name}: {g.status}</b>{g.label !== "unverified" && <> <Said item={g} /></>}</li>)}</ul>
          {view.ask && <p className="small mut">{view.ask}</p>}
          <p className="small mut">Not settled: {v.open.join(", ") || "nothing"}. No provider approval was tested.</p>
        </details>
        {!!view.blockers.length && (
          <details><summary>Something not working?</summary><ul>{view.blockers.map((b, n) => <li key={n}><b>{b.problem}</b> <Said item={b} /></li>)}</ul></details>
        )}
        {!!view.milestones.length && (
          <details><summary>Optional: marketplace listing</summary><ul>{view.milestones.map((m, n) => <li key={n}><Said item={m} /></li>)}</ul></details>
        )}
        <details>
          <summary>Skip your own app for now?</summary>
          <p>
            {view.composio.status === "managed" ? "Composio has a managed app for this provider, so you can try it before registering your own. You still need your own to show your app's name to users and to control its scopes."
              : view.composio.status === "not_managed" ? "Composio has no managed app for this provider, so you need your own."
              : "We could not tell whether Composio has a managed app for this provider."}{" "}
            <Src url={view.composio.url}>Composio&apos;s setup page</Src>
          </p>
        </details>
        <label>Where does your app run?<input value={url} onChange={(e) => setUrl(e.target.value)} /></label>
        <div className="row">
          {!!steps.length && <button className="pri" onClick={() => { setI(0); go("step"); }}>Start step 1</button>}
          <CopyButton label="Copy as Markdown" text={view.markdown} />
        </div>
      </>
    );
  }

  return (
    <>
      <div className="top">
        <b>Connect your app to {view.app}</b>
        <span><a className="navbtn" href="/">Search</a> <button className="navbtn" onClick={() => go("agent")}>✨ Agent prompt</button></span>
      </div>
      <main>
        <div className="card">{body()}</div>
        <p className="foot">Last checked {view.date}. Providers change their rules, so confirm in their docs before you launch.</p>
      </main>
    </>
  );
}
