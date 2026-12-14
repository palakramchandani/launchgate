"use client";
import { useEffect, useState, type ReactNode } from "react";
import type { View } from "../../../src/view.ts";
import type { Who } from "../../../src/words.ts";
import { Logo } from "../../ui/Logo.tsx";
import { CopyButton } from "./CopyButton.tsx";

type Step = View["me"]["steps"][number];
const DEFAULT_URL = "http://localhost:3000";
type Screen = "plan" | "step" | "agent" | "end";
type Place = { screen: Screen; i: number };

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
  const mine = steps.filter((s) => !s.code);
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
  const [{ screen, i }, setPlace] = useState<Place>({ screen: "plan", i: 0 });
  const [who, setWho] = useState<Who>(initialWho);
  const [url, setUrl] = useState(DEFAULT_URL);
  const [done, setDone] = useState<number[]>([]);

  const v = view[who];
  const base = url.trim().replace(/\/+$/, "") || DEFAULT_URL;
  const { steps, plan } = v;
  const prompt = agentPrompt(view, steps, base);

  // Each screen is a history entry, so the browser's Back and ours go to the same place.
  useEffect(() => {
    const read = () => setPlace(history.state?.place ?? { screen: "plan", i: 0 });
    read();
    addEventListener("popstate", read);
    return () => removeEventListener("popstate", read);
  }, []);
  const go = (next: Screen, n = i) => {
    const place = { screen: next, i: n };
    history.pushState({ place }, "");
    setPlace(place);
    scrollTo(0, 0);
  };
  const back = <button className="sec" onClick={() => history.back()}>Back</button>;
  const choose = (next: Who) => {
    setWho(next);
    setDone([]);
    history.replaceState(null, "", `?who=${next}`);
  };

  const promptBox = (
    <>
      <textarea readOnly value={prompt} aria-label="Prompt for your coding agent" />
      <div className="row"><CopyButton className="pri" label="Copy prompt" text={prompt} /><span className="small mut">Paste into Claude Code, Cursor or Codex.</span></div>
    </>
  );
  const appUrl = <label>Where does your app run?<input value={url} onChange={(e) => setUrl(e.target.value)} /></label>;
  // The form and its values belong on the step that uses them.
  const formStep = Math.max(0, [steps.findIndex((s) => /client id|create client/i.test(s.title)), steps.findIndex((s) => s.kind === "register")].find((n) => n >= 0) ?? 0);

  function body() {
    if (screen === "agent")
      return (
        <>
          <h2>Prompt for your coding agent</h2>
          <p className="mut">It builds the code and tells you when it needs you.</p>
          {appUrl}
          {promptBox}
          <div className="row">{back}<CopyButton label="Copy guide as Markdown" text={view.markdown} /></div>
        </>
      );

    if (screen === "end")
      return (
        <>
          <h1>{!plan.time ? "End of the listed steps. This guide is incomplete." : done.length >= steps.length ? "All steps done" : `${done.length} of ${steps.length} steps done`}</h1>
          {!!view.gotchas.length && (
            <>
              <p className="mut">Before real users arrive:</p>
              <ul>{view.gotchas.map((g, n) => <li key={n}><Said item={g} /></li>)}</ul>
            </>
          )}
          <div className="row">{back}<button className="sec" onClick={() => go("plan")}>Summary</button></div>
        </>
      );

    const s = steps[i];
    if (screen === "step" && s) {
      const code = s.code;
      // Approving access is trying your own app. Setting up the consent screen is not.
      const consent = !code && !view.flow && s.kind !== "consent" && /consent|authoriz/i.test(s.title);
      return (
        <>
          <div className="rail">
            {steps.map((x, n) => <button key={n} className={n === i ? "now" : done.includes(n) ? "ok" : ""} onClick={() => go("step", n)} aria-label={`Step ${n + 1}: ${x.title}`} />)}
          </div>
          <span className={code ? "who ag" : "who"}>{code ? "🤖 Your agent can do this" : "🙋 You do this"}</span> <span className="who plain">Estimate: {s.range}</span>
          <h2>{i + 1}. {consent ? "Try it: connect your own account" : s.title}</h2>
          <p>{consent ? `Open your app, click your connect button, then approve on ${view.app}'s screen.` : s.text}</p>
          {s.copy.map(([name, value]) => (
            <div key={name} className="copy"><small>{name}</small><code>{value}</code><CopyButton label="Copy" text={value} /></div>
          ))}
          {s.quote && <blockquote className="quote">From {view.app}&apos;s docs: “{s.quote}”</blockquote>}
          {i === formStep && view.extra && (
            <>
              {appUrl}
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
              if (i < steps.length - 1) go("step", i + 1);
              else go("end");
            }}>Done, next</button>
            {back}
            <Src url={s.url ?? view.docs[0] ?? null}>{view.app} docs</Src>
          </div>
        </>
      );
    }

    return (
      <>
        <a className="src" href="/">← Back to search</a>
        <h1><Logo slug={view.logo} app={view.app} />{view.app}</h1>
        <p className="mut ask">Who will connect their {view.app} account?</p>
        <div className="tabs">
          <button className={who === "me" ? "on" : ""} aria-pressed={who === "me"} onClick={() => choose("me")}>Me or my team</button>
          <button className={who === "others" ? "on" : ""} aria-pressed={who === "others"} onClick={() => choose("others")}>My customers</button>
        </div>
        <h2 className="verdict">{plan.difficulty.label}</h2>
        <p className="mut">{plan.difficulty.reason}</p>
        {view.flow && <div className="tip"><b>Not standard OAuth 2.0.</b> {view.flow.text} <Src url={view.flow.url}>Source</Src></div>}
        {who === "others" && !!v.gates.length && (
          <>
            <h3 className="block">Before customers can use it</h3>
            {plan.reviewLast && <p className="mut">You can build and test first. The last steps below cover this.</p>}
          </>
        )}
        {v.gates.map((g, n) => (
          <div key={n} className="tip"><b>{g.name}.</b> <Mark label={g.label} /> {g.text}{g.when && ` Applies when ${g.when}.`} <Src url={g.url}>Source</Src></div>
        ))}
        <p className="block">{plan.time ? <>Time to complete the steps: <strong>about {plan.time}</strong> <span className="mut">(estimate)</span></> : <strong>Incomplete guide: time not estimated</strong>}</p>
        {plan.wait && <p className="block">Approval wait: {plan.wait.text} <Src url={plan.wait.url}>Source</Src></p>}
        <h3 className="block">Steps</h3>
        <ol className="steps">
          {steps.map((s, n) => (
            <li key={n}>
              <i>{n + 1}</i><span>{s.title} <Mark label={s.label} /></span>
              <em className={s.code ? "ag" : ""}>{s.code ? "Your agent can" : "You do this"}</em>
            </li>
          ))}
        </ol>
        {!!plan.missing.length && (
          <ul>{plan.missing.map((stage) => <li key={stage}><b>{stage}.</b> Not found in the docs: check <Src url={view.docsUrl}>{view.app} docs</Src>{!view.docsUrl && `${view.app} docs`}</li>)}</ul>
        )}
        {!!steps.length && <button className="pri wide" onClick={() => go("step", 0)}>Start step 1</button>}
        {!!view.blockers.length && (
          <details><summary>Something not working?</summary><ul>{view.blockers.map((b, n) => <li key={n}><b>{b.problem}</b> <Said item={b} /></li>)}</ul></details>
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
        <p className="foot">Agent-generated, last checked {view.date}. Providers change their rules, so confirm in their docs before you launch.</p>
      </main>
    </>
  );
}
