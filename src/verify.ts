import type { Page } from "./providers.ts";

const norm = (s: string) =>
  s.toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[*_`#>]/g, "").replace(/\s+/g, " ").trim();

export const host = (url: string): string | null => {
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:" ? u.hostname.replace(/^www\./, "") : null;
  } catch {
    return null;
  }
};

export const onDomain = (url: string, domain: string | null) => {
  const h = host(url);
  return !!h && !!domain && (h === domain || h.endsWith("." + domain));
};

// True only if the quote is really on a page we fetched. No model involved.
export function quoteOnPage(evidence: { url: string; quote: string } | null, pages: Page[]) {
  if (!evidence) return false;
  const quote = norm(evidence.quote);
  if (quote.length < 20) return false; // too short to prove anything
  return pages.some((p) => p.url === evidence.url && norm(p.text).includes(quote));
}
