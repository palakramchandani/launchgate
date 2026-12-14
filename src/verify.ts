import { getDomain, getDomainWithoutSuffix } from "tldts";
import type { Page } from "./providers.ts";

const norm = (s: string) =>
  s
    // Page text arrives as markdown. Keep the words of a link and drop its address.
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    // Quoted blocks arrive with ">" at the start of every line.
    .replace(/(^|\n)([ \t]*>)+[ \t]?/g, "$1")
    // A quote that runs across list items has the same words without the numbers and bullets.
    .replace(/(^|\n)[ \t]*(\d{1,2}\.|[-+•*])[ \t]+/g, "$1")
    .replace(/(^|[.:] )\d{1,2}\. /g, "$1")
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[*_`#>\\]/g, "")
    .replace(/\s+/g, " ")
    .trim();

export const host = (url: string): string | null => {
  try {
    const u = new URL(url);
    return u.protocol === "https:" || u.protocol === "http:" ? u.hostname.replace(/^www\./, "") : null;
  } catch {
    return null;
  }
};

// Private suffixes keep someone.github.io separate from every other github.io page.
const tld = { allowPrivateDomains: true };

/** mail.google.com and https://developers.google.com/x both give google.com */
export const registrable = (urlOrHost: string) => getDomain(urlOrHost, tld);
export const bareName = (urlOrHost: string) => getDomainWithoutSuffix(urlOrHost, tld);

// Other domains a provider publishes its own documentation on. Added by hand, one hop only.
const ALSO: Record<string, string[]> = {
  "slack.com": ["slack.dev"],
  "microsoft.com": ["live.com"],
  "live.com": ["microsoft.com"],
  "notion.so": ["notion.com"],
  "notion.com": ["notion.so"],
  "github.com": ["github.blog"],
  "zoom.us": ["zoom.com"],
  "zoom.com": ["zoom.us"],
  "linkedin.com": ["microsoft.com"],
};

export const officialDomains = (domains: string[]) => [...new Set(domains.flatMap((d) => [d, ...(ALSO[d] ?? [])]))];

export const onDomain = (url: string, domains: string[]) => {
  const h = host(url);
  return !!h && domains.some((d) => h === d || h.endsWith("." + d));
};

// Forums, issues and shared documents sit on the provider's domain but anyone can write them.
export function isUserContent(url: string) {
  const h = host(url);
  if (!h) return true;
  if (h === "github.com" || h === "docs.google.com") return true;
  if (/^(community|communities|forums?|devforum|discuss|discussions|answers|groups|sites|gist|techcommunity)\./.test(h)) return true;
  return /\/(community|discussions|issues|thread|answers\/questions)(\/|$)/i.test(new URL(url).pathname);
}

export const isOfficial = (url: string, domains: string[]) => onDomain(url, domains) && !isUserContent(url);

// Open-web search returns strangers' repositories and pages that merely use the same words.
export function isRelated(page: Page, app: string, domains: string[]) {
  if (/^https?:\/\/(www\.)?github\.com\/(?!orgs\/community\/)[^/]+\/[^/]+/i.test(page.url)) return false;
  if (onDomain(page.url, domains)) return true;
  return page.text.toLowerCase().split(app.toLowerCase()).length > 3;
}

// True only if the quote is really on a page we fetched. No model involved.
export function quoteOnPage(evidence: { url: string; quote: string } | null, pages: Page[]) {
  if (!evidence) return false;
  const quote = norm(evidence.quote);
  if (quote.length < 20) return false; // too short to prove anything
  return pages.some((p) => p.url === evidence.url && norm(p.text).includes(quote));
}
