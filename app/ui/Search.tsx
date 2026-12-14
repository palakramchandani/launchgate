"use client";
import { useState, type FormEvent } from "react";
import { Logo } from "./Logo.tsx";

export type Saved = { slug: string; app: string; logo: string; tested: boolean };

export function Search({ saved, more }: { saved: Saved[]; more: string[] }) {
  const [q, setQ] = useState("");
  const want = q.trim().toLowerCase().replace(/^https?:\/\/|www\./g, "");
  const match = saved.filter((s) => s.app.toLowerCase().includes(want.replace(/\..*$/, "")));
  const later = more.filter((a) => a.toLowerCase().includes(want));

  function go(e: FormEvent) {
    e.preventDefault();
    if (!q.trim()) return;
    const exact = saved.find((s) => s.app.toLowerCase() === want || s.slug === want);
    location.assign(exact ? `/guides/${exact.slug}` : `/generate?app=${encodeURIComponent(q.trim())}`);
  }

  return (
    <>
      <form onSubmit={go} className="search">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="App name or website" autoComplete="off" aria-label="App name or website" />
        <button className="pri" type="submit">Go</button>
      </form>
      <div className="chips">
        {match.map((s) => (
          <a key={s.slug} className="chip" href={`/guides/${s.slug}`} title={s.tested ? "Agent-generated, setup tested" : "Agent-generated"}>
            <Logo slug={s.logo} app={s.app} />{s.app}{s.tested && <span className="tick"> ✓</span>}
          </a>
        ))}
        {!match.length && <p className="mut">No saved guide for “{q}”. Press Go to generate one now.</p>}
      </div>
      <p className="small mut center">✓ means we set it up ourselves. Every guide is agent-generated.</p>
      {!!later.length && (
        <details>
          <summary>Not generated yet ({later.length})</summary>
          <div className="chips">{later.map((a) => <a key={a} className="chip" href={`/generate?app=${encodeURIComponent(a)}`}>{a}</a>)}</div>
        </details>
      )}
    </>
  );
}
