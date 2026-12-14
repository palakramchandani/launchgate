"use client";
import { useState } from "react";

export function CopyButton({ text, label }: { text: string; label: string }) {
  const [state, setState] = useState("");
  return (
    <button type="button" className="btn ghost"
      onClick={() => navigator.clipboard.writeText(text).then(() => setState("Copied"), () => setState("Could not copy"))}>
      {state || label}
    </button>
  );
}
