import type { Page } from "./providers.ts";
import type { Guide } from "./schema.ts";
import { bareName, isOfficial, registrable } from "./verify.ts";

// Company-type words that a developer site usually leaves out: "5paisa Capital" signs its docs "5paisa".
const SUFFIX = /[\s,]+(capital|securities|financial|technologies|technology|solutions|software|labs|holdings|group|company|corporation|corp|limited|ltd|llc|llp|inc|gmbh|pvt|private|hq)\.?$/i;

export function brandName(name: string) {
  let brand = name.trim();
  while (SUFFIX.test(brand)) brand = brand.replace(SUFFIX, "");
  return brand;
}

const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Domains in the results whose name is the company's own, such as 5paisa.com for 5paisa. */
export function namedDomains(name: string, pages: Page[]) {
  const want = new Set([squash(name), squash(brandName(name))]);
  const seen = [...new Set(pages.map((p) => registrable(p.url)).filter((d): d is string => !!d))];
  return { seen, named: seen.filter((d) => want.has(squash(bareName(d) ?? ""))) };
}

export const developerHosts = (domains: string[]) =>
  domains.flatMap((d) => [d, `developers.${d}`, `developer.${d}`, `docs.${d}`, `dev.${d}`, `api.${d}`]);

const AUTH_WORDS = /oauth|authorization code|access[ _-]?token|client[ _-]?id|request[ _-]?token/gi;
const AUTH_ADDRESS = /oauth|auth(entication|orization|orizing)?\b|login|token/i;

const TECHNICAL = /access[ _-]?token|client[ _-]?(id|secret)|request[ _-]?token|redirect[ _-]?(uri|url)|authorization code|api[ _-]?secret/i;

// Hosting, identity and social sites that official pages mention without owning.
const NOT_DOCS = /^(google|apple|github|gitlab|microsoft|youtube|twitter|x|facebook|linkedin|instagram|whatsapp|t|bit|npmjs|pypi|readthedocs|example)\./;

/**
 * Some companies document their API under another name (Zerodha's is on kite.trade).
 * Only domains that the company's own pages point to are candidates.
 */
export function mentionedDocDomains(pages: Page[], domains: string[]) {
  const found = new Set<string>();
  for (const p of pages.filter((p) => isOfficial(p.url, domains)))
    for (const m of p.text.matchAll(/\b(?:(?:developers?|docs|api)\.([a-z0-9-]+\.[a-z]{2,})|([a-z0-9-]+\.[a-z]{2,})\/docs)\b/gi)) {
      const domain = registrable((m[1] ?? m[2]).toLowerCase());
      if (domain && !domains.includes(domain) && !NOT_DOCS.test(domain)) found.add(domain);
    }
  return [...found].slice(0, 3);
}

/** Does the page get as far as the token, or only to creating a key? */
export const showsSignIn = (p: Page) => /(access|request)[ _-]?token|authorization code/i.test(p.text);

/** A page on the provider's own domain that is actually about signing a user in. */
export function isAuthPage(p: Page, domains: string[]) {
  if (!isOfficial(p.url, domains)) return false;
  // A help article about passwords mentions logins too; developer docs name the technical parts.
  if (!TECHNICAL.test(p.text)) return false;
  const mentions = p.text.match(AUTH_WORDS)?.length ?? 0;
  // A sign-in style address needs one mention; any other page needs several.
  return mentions >= (AUTH_ADDRESS.test(p.url) ? 1 : 3);
}

const STANDARD = /response_type\s*[=:]\s*["']?code|authorization[ _-]code|grant_type\W{0,6}authorization_code|\/oauth2?(\/v\d+)?\/authorize/i;
const OWN_TERMS = /\b(request_?token|vendor_?key|encry\w*key|checksum|request_code)\b|request token/gi;

/** Reads the official sign-in pages and says whether an ordinary OAuth 2.0 library will work. */
export function classifyFlow(pages: Page[]): NonNullable<Guide["flow"]> | null {
  if (!pages.length) return null;
  const text = pages.map((p) => p.text).join("\n");
  if (STANDARD.test(text) || (/client_?id/i.test(text) && /redirect_?ur[il]/i.test(text))) return null;
  const terms = [...new Set([...text.matchAll(OWN_TERMS)].map((m) => m[0]))];
  if (!terms.length) return null;
  // Spellings of one field (EncryKey, EncrypKey, encryptionKey) are listed once.
  const kind = (t: string) => (/encry/i.test(t) ? "encry" : t.toLowerCase().replace(/[ _]/g, ""));
  const distinct = [...new Map(terms.reverse().map((t) => [kind(t), t])).values()].reverse().slice(0, 4);
  const at = pages.find((p) => /oauth|login|auth/i.test(p.url)) ?? pages[0];
  return { standard: false, terms: distinct, url: at.url };
}

export const flowWarning = (flow: NonNullable<Guide["flow"]>) =>
  `The official page uses ${flow.terms.join(", ")}, and shows no authorization code or client_id with redirect_uri. Ordinary OAuth libraries will probably not work: follow the provider's own flow.`;

/** Older saved guides have no record, so require at least one claim from the provider. */
export const hasDocs = (g: Guide) =>
  g.docsFound ?? [...g.gates.map((x) => x.claim), g.timeToProduction, ...g.steps, ...g.gotchas].some((c) => c.label === "sourced");
