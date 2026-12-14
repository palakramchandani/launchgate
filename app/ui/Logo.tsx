"use client";
import { useState } from "react";

// Composio serves a logo per toolkit; a first letter stands in when it has none.
export function Logo({ slug, app }: { slug: string; app: string }) {
  const [missing, setMissing] = useState(false);
  return (
    <span className="logo" aria-hidden="true">
      {missing ? app[0].toUpperCase() : <img src={`https://logos.composio.dev/api/${encodeURIComponent(slug)}`} alt="" onError={() => setMissing(true)} />}
    </span>
  );
}
