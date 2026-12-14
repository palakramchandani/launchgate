import type { Page } from "./providers.ts";
import type { Claim, Guide } from "./schema.ts";
import { onDomain } from "./verify.ts";

// Reads sign-in facts straight from API reference pages: addresses, parameter tables, code samples
// and expiry sentences. No model is involved, and every fact keeps the exact text it came from.

export type Quoted = { quote: string; url: string };
export type ApiFacts = {
  login: (Quoted & { endpoint: string; params: string[] }) | null;
  token: (Quoted & { endpoint: string; method: string; fields: string[] }) | null;
  returns: (Quoted & { names: string[] }) | null;
  expiry: (Quoted & { subject: string })[];
  account: (Quoted & { kind: string }) | null;
  twoFactor: Quoted | null;
  keys: Quoted | null;
  use: Quoted | null;
};

// Table rows start with a pipe; what follows is still the page's own text.
const clip = (s: string) => s.replace(/^[|\s]+/, "").slice(0, 300).trim();
const unique = (names: string[]) => [...new Map(names.map((n) => [n.toLowerCase(), n])).values()];
const queryKeys = (url: string) => unique([...url.matchAll(/[?&]([A-Za-z_][\w-]*)=/g)].map((m) => m[1]));

type Address = { method: string; endpoint: string; line: string; at: number };

// A request address is a line of its own (sometimes after GET or POST), on the provider's domain.
function addresses(lines: string[], domains: string[]): Address[] {
  return lines.flatMap((line, at) => {
    const m = line.match(/^(?:(GET|POST|PUT)\s+)?(https:\/\/.+)$/i);
    if (!m) return [];
    const endpoint = m[2].split("?")[0].split(/\s/)[0];
    return onDomain(endpoint, domains) ? [{ method: (m[1] ?? "").toUpperCase(), endpoint, line, at }] : [];
  });
}
const path = (url: string) => url.replace(/^https:\/\/[^/]+/, "");
const isToken = (a: Address) => /token|\/sessions?\b/i.test(path(a.endpoint)) && !/authori[sz]e|revoke|introspect|device/i.test(path(a.endpoint));
const isLogin = (a: Address) => !isToken(a) && /authori[sz]e|log-?in|sign-?in|\/connect\b/i.test(path(a.endpoint));

/** Field names of the first JSON object after a line that announces the request. */
function sampleFields(lines: string[]) {
  const start = lines.findIndex((l) => /request (body|sample)|sample request|^curl\b|--data|^\{$/i.test(l));
  if (start < 0) return [];
  const text = lines.slice(start).join("\n");
  const open = text.indexOf("{\n");
  if (open < 0) return [];
  let depth = 0;
  let inString = false;
  let end = open;
  for (; end < text.length; end++) {
    const c = text[end];
    if (inString) {
      if (c === "\\") end++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === "{") depth++;
    else if (c === "}" && --depth === 0) break;
  }
  return unique([...text.slice(open, end + 1).matchAll(/"([A-Za-z_][\w-]*)"\s*:\s*(?!\s*\{)/g)].map((m) => m[1]));
}

// Rows such as "client_id | string | Required | ...".
const tableFields = (lines: string[]) =>
  unique(lines.flatMap((l) => l.match(/^\|?\s*`?([A-Za-z_]\w{1,40})`?\s*\|.*\b(required|yes|mandatory|strongly recommended)\b/i)?.[1] ?? []));

const DURATION = /\d+\s*(seconds?|min(ute)?s?|hours?|days?|months?)\b|\b(a|one) day\b|\d{1,2}[:.]\d{2}\s*(am|pm)\b/i;
const SUBJECT = /(request|access|refresh)[ _]?token|(authorization|temporary) code/i;

function expiries(pages: Page[]) {
  const found = new Map<string, ApiFacts["expiry"][number] & { exact: boolean }>();
  for (const p of pages)
    for (const line of p.text.split("\n")) {
      let subject = "";
      for (const sentence of line.split(/(?<=[.!?])\s+/)) {
        subject = sentence.match(SUBJECT)?.[0].toLowerCase().replace("_", " ") ?? subject;
        // A quote under 20 characters cannot be checked against the page.
        if (!subject || sentence.length < 25 || !/valid|expir/i.test(sentence) || !DURATION.test(sentence)) continue;
        const exact = /\d/.test(sentence);
        if (!found.has(subject) || (exact && !found.get(subject)!.exact)) found.set(subject, { subject, quote: clip(sentence), url: p.url, exact });
      }
    }
  return [...found.values()].map(({ exact, ...e }) => e);
}

function firstLine(pages: Page[], test: RegExp): Quoted | null {
  for (const p of pages)
    for (const line of p.text.split("\n"))
      if (line.length >= 25 && test.test(line)) {
        // Keep the sentences around the match, so the quote stays readable.
        const at = line.search(test);
        const from = line.length <= 300 ? 0 : Math.max(line.lastIndexOf(". ", at) + 2, 0);
        return { quote: clip(line.slice(from)), url: p.url };
      }
  return null;
}

export function extractApiFacts(pages: Page[], domains: string[]): ApiFacts {
  let login: ApiFacts["login"] = null;
  let token: ApiFacts["token"] = null;
  for (const p of pages) {
    const lines = p.text.split("\n").map((l) => l.trim());
    const found = addresses(lines, domains);
    const l = found.find((a) => isLogin(a) && queryKeys(a.line).length) ?? found.find(isLogin);
    if (l && (!login || (!login.params.length && queryKeys(l.line).length))) {
      const params = queryKeys(l.line).length ? queryKeys(l.line) : tableFields(lines.slice(l.at, l.at + 30));
      login = { endpoint: l.endpoint, params, quote: clip(l.line), url: p.url };
    }
    const t = found.find((a) => isToken(a) && a.method !== "GET");
    if (t && (!token || !token.fields.length)) {
      const after = lines.slice(t.at + 1);
      const sample = sampleFields(after);
      token = { endpoint: t.endpoint, method: t.method || "POST", fields: sample.length ? sample : tableFields(after.slice(0, 40)), quote: clip(t.line), url: p.url };
    }
  }

  // What comes back on the redirect: the query of the sample callback address.
  let returns: ApiFacts["returns"] = null;
  const sentence = firstLine(pages, /\b(login|log in|redirect|authori[sz])[^.]*\b(request[_ ]?token|code)\b[^.]*\b(url|query|param|callback)/i);
  for (const p of pages) {
    const sample = p.text.split("\n").find((l) => /^https?:\/\/\S+\?/.test(l) && /[?&](code|\w*token)=/i.test(l) && !/client_?id=|vendor|[?&]response/i.test(l));
    if (!sample) continue;
    returns = { names: queryKeys(sample).filter((k) => /token|code|state/i.test(k)), ...(sentence ?? { quote: clip(sample), url: p.url }) };
    break;
  }

  const account = firstLine(pages, /\b(demat|trading|brokerage|merchant|business|developer|workspace|admin) account\b/i);
  return {
    login,
    token,
    returns,
    expiry: expiries(pages),
    account: account && { ...account, kind: account.quote.match(/\b(demat|trading|brokerage|merchant|business|developer|workspace|admin) account\b/i)![0].toLowerCase() },
    // A passing mention of TOTP is not a statement about how signing in works.
    twoFactor:
      firstLine(pages, /\b(2-factor|two-factor|2FA)\b/i) ??
      firstLine(pages, /\b(log-?in|sign-?in|authentication)\b[^.]*\b(is based on|requires?|needs?|uses?)\b[^.]*\bT?OTP\b/i),
    keys: firstLine(pages, /(api key|app ?key|client (id|secret)|credentials)[^.]*\b(provided|received|generate|create|register|dashboard)|\b(provided|received|issued)\b[^.]*(api key|api credentials|client (id|secret))|\bkeys? can be (found|find)/i),
    use: firstLine(pages, /access[_ ]?token[^.]*\b(used|use it) to (call|make|access)/i),
  };
}

const EVERYONE = { audiences: [], access: [] };
const said = (text: string, q: Quoted | null): Claim => ({
  text,
  evidence: q && { url: q.url, quote: q.quote },
  appliesTo: EVERYONE,
  label: q ? "sourced" : "unverified",
});

/**
 * The sign-in path, written from the facts above. Only when both the login and the token
 * address were read; otherwise null, and the model's steps stand.
 */
export function stepsFromFacts(f: ApiFacts): { steps: Guide["steps"]; gotchas: Claim[] } | null {
  if (!f.login || !f.token) return null;
  const list = (names: string[]) => names.join(", ");
  const names = f.returns?.names ?? [];
  const oneUse = names.find((n) => !/state/i.test(n));
  const life = (of: RegExp) => f.expiry.find((e) => of.test(e.subject));
  const step = (title: string, actor: "agent" | "human", claim: Claim, doneWhen: string, copy?: [string, string][]) => ({ ...claim, title, actor, doneWhen, ...(copy ? { copy } : {}) });

  const steps: Guide["steps"] = [
    step("Get your API keys", "human", said("Get the API credentials the sign-in needs from the provider.", f.keys), "You have the keys, stored in .env and not in code."),
    step(
      "Send the user to the login page",
      "agent",
      said(`Redirect the user to ${f.login.endpoint}${f.login.params.length ? ` with ${list(f.login.params)}` : ""}.`, f.login),
      "The provider's login page opens.",
      [["Login URL", f.login.endpoint], ...(f.login.params.length ? [["Parameters", list(f.login.params)] as [string, string]] : [])],
    ),
    step(
      "The user signs in",
      "human",
      said(`The user signs in on the provider's page${f.account ? ` with their ${f.account.kind}` : ""}${f.twoFactor ? " and passes two-factor authentication" : ""}.`, f.twoFactor ?? f.account),
      "The provider sends the user back to your callback URL.",
    ),
    step(
      "Read what the redirect returns",
      "agent",
      said(
        names.length
          ? `Your callback receives ${list(names)}.${oneUse && /token/i.test(oneUse) && !/access/i.test(oneUse) ? ` ${oneUse} is not the access token.` : ""}`
          : "Your callback receives a one-time value to exchange. Check its name in the docs.",
        f.returns,
      ),
      names.length ? `Your server has read ${list(names)}.` : "Your server has read the value.",
    ),
    step(
      "Get the access token",
      "agent",
      said(`Send a ${f.token.method} request to ${f.token.endpoint}${f.token.fields.length ? ` with ${list(f.token.fields)}` : ""}.`, f.token),
      "The response contains an access token.",
      [["Token URL", f.token.endpoint], ...(f.token.fields.length ? [["Fields", list(f.token.fields)] as [string, string]] : [])],
    ),
    step("Test with one API call", "agent", said("Use the access token to call the API once.", f.use), "A call with the token returns your own data."),
  ];

  const named = (s: string) => s[0].toUpperCase() + s.slice(1);
  const gotchas: Claim[] = [
    ...[life(/request|code/), life(/access/), life(/refresh/)].flatMap((e) => (e ? [said(`${named(e.subject)}: ${e.quote}`, e)] : [])),
    ...(f.account ? [said(`Every user needs a ${f.account.kind} to sign in.`, f.account)] : []),
    ...(f.twoFactor ? [said("Signing in needs two-factor authentication.", f.twoFactor)] : []),
  ];
  return { steps, gotchas };
}
