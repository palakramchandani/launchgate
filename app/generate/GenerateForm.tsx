"use client";
import { useState, type FormEvent } from "react";
import type { Event } from "../../src/serve.ts";

export function GenerateForm({ initial }: { initial: string }) {
  const [app, setApp] = useState(initial);
  const [steps, setSteps] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [running, setRunning] = useState(false);

  async function run(e: FormEvent) {
    e.preventDefault();
    setSteps([]);
    setError("");
    setRunning(true);
    try {
      const res = await fetch("/api/generate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ app }) });
      const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";
      let finished = false;
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += value;
        const parts = buffer.split("\n\n");
        buffer = parts.pop()!;
        for (const part of parts) {
          const event = JSON.parse(part.replace(/^data: /, "")) as Event;
          if (event.type === "step") setSteps((s) => [...s, event.text]);
          else {
            finished = true;
            if (event.type === "done") return location.assign(`/guides/${event.slug}`);
            setError(event.text);
          }
        }
      }
      if (!finished) setError("The connection ended early. Try again in a few minutes.");
    } catch {
      setError("Could not reach the server. Try again.");
    }
    setRunning(false);
  }

  return (
    <>
      <form onSubmit={run} className="mt-4 flex gap-2">
        <input value={app} onChange={(e) => setApp(e.target.value)} required minLength={2} maxLength={100} placeholder="App name or website, such as linear.app"
          aria-label="App name or website" className="flex-1 rounded border border-neutral-300 px-3 py-2" />
        <button disabled={running} className="rounded bg-neutral-900 px-4 py-2 text-white disabled:opacity-50">{running ? "Working…" : "Generate"}</button>
      </form>
      <ol className="mt-4 list-decimal space-y-1 pl-5" aria-live="polite">{steps.map((s, i) => <li key={i}>{s}</li>)}</ol>
      {running && <p className="mt-2 text-sm text-neutral-500">This usually takes one to four minutes.</p>}
      {error && <p className="mt-4 rounded border border-amber-400 bg-amber-50 p-3">{error}</p>}
    </>
  );
}
