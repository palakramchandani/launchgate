"use client";
import { useState } from "react";
import { CopyButton } from "./CopyButton.tsx";

export type StepView = { title: string; actor: "agent" | "human"; text: string; doneWhen: string; label: string; url: string | null };

export function Steps({ steps, prompt }: { steps: StepView[]; prompt: string }) {
  const [open, setOpen] = useState(0);
  const [done, setDone] = useState<number[]>([]);
  const firstAgent = steps.findIndex((s) => s.actor === "agent");

  function mark(i: number) {
    setDone((d) => (d.includes(i) ? d : [...d, i]));
    setOpen(i + 1);
  }

  return (
    <>
      <b>{done.length} of {steps.length} done</b>
      <div className="bar"><i style={{ width: `${(done.length / Math.max(steps.length, 1)) * 100}%` }} /></div>
      {steps.map((s, i) => (
        <div key={i} className={done.includes(i) ? "step done" : "step"}>
          <button type="button" className="head" aria-expanded={open === i} onClick={() => setOpen(open === i ? -1 : i)}>
            <span className="num">{i + 1}</span>
            <b>{s.title}</b>
            <span className={s.actor === "agent" ? "who ag" : "who"}>{s.actor === "agent" ? "An agent can do this" : "You do this"}</span>
          </button>
          {/* Hidden, not removed, so the whole guide is in the page for search and printing. */}
          <div className="body" hidden={open !== i}>
            <div>{s.label !== "sourced" && <span className="who">{s.label === "community" ? "Not from the provider" : "Unconfirmed"}</span>} {s.text}</div>
            {i === firstAgent && <div><CopyButton label="Copy prompt for your coding agent" text={prompt} /></div>}
            <p className="ok">✓ Done when: {s.doneWhen}</p>
            <button type="button" className="btn" onClick={() => mark(i)}>Mark as done</button>
            {s.url && <a className="src" href={s.url} target="_blank" rel="noreferrer">Source ↗</a>}
          </div>
        </div>
      ))}
    </>
  );
}
