"use client";
import { useState } from "react";

export function CopyButton({ text, label, className = "sec" }: { text: string; label: string; className?: string }) {
  const [state, setState] = useState("");
  const copy = () =>
    navigator.clipboard.writeText(text).then(
      () => { setState("Copied ✓"); setTimeout(() => setState(""), 1200); },
      () => setState("Could not copy"),
    );
  return <button type="button" className={className} onClick={copy}>{state || label}</button>;
}
