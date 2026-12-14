"use client";
import { useState } from "react";

export function CopyButton({ text, label }: { text: string; label: string }) {
  const [state, setState] = useState("");
  return (
    <button type="button" className="rounded border border-neutral-300 px-3 py-1 text-sm"
      onClick={() => navigator.clipboard.writeText(text).then(() => setState("Copied"), () => setState("Could not copy"))}>
      {state || label}
    </button>
  );
}
