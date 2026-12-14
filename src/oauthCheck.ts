// The web OAuth flow plus one real API call. Returns only facts: no token or secret leaves this file.
export type OAuthApp = {
  name: string;
  authorizeUrl: string;
  authorizeParams: Record<string, string>; // scope and anything else the provider wants
  tokenUrl: string;
  credentials: "body" | "basic"; // where the client secret goes
  form?: boolean; // the token request is form-encoded, not JSON
  redirectUri?: string; // when the provider will not accept http://localhost
  testUrl: string;
  testHeaders?: Record<string, string>;
  passes: (data: any) => boolean;
};

export const APPS: Record<string, OAuthApp> = {
  github: {
    name: "GitHub",
    authorizeUrl: "https://github.com/login/oauth/authorize",
    authorizeParams: { scope: "read:user" },
    tokenUrl: "https://github.com/login/oauth/access_token",
    credentials: "body",
    testUrl: "https://api.github.com/user",
    passes: (d) => typeof d.id === "number",
  },
  notion: {
    name: "Notion",
    authorizeUrl: "https://api.notion.com/v1/oauth/authorize",
    authorizeParams: { response_type: "code", owner: "user" },
    tokenUrl: "https://api.notion.com/v1/oauth/token",
    credentials: "basic",
    testUrl: "https://api.notion.com/v1/users/me",
    testHeaders: { "Notion-Version": "2022-06-28" },
    passes: (d) => d.object === "user",
  },
  // Message headers only: the narrowest scope that is still "restricted", so the test shows that path.
  gmail: {
    name: "Gmail",
    authorizeUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    authorizeParams: { response_type: "code", scope: "https://www.googleapis.com/auth/gmail.metadata", access_type: "offline", prompt: "consent" },
    tokenUrl: "https://oauth2.googleapis.com/token",
    credentials: "body",
    form: true,
    testUrl: "https://gmail.googleapis.com/gmail/v1/users/me/profile",
    passes: (d) => typeof d.historyId === "string",
  },
  slack: {
    name: "Slack",
    authorizeUrl: "https://slack.com/oauth/v2/authorize",
    authorizeParams: { scope: "team:read" },
    tokenUrl: "https://slack.com/api/oauth.v2.access",
    credentials: "body",
    form: true,
    redirectUri: "https://launchgate-tau.vercel.app/oauth/callback",
    testUrl: "https://slack.com/api/auth.test",
    passes: (d) => d.ok === true,
  },
};

type YesNo = "yes" | "no";
export type OAuthResult = {
  apiCallPassed: boolean;
  token: { expiresIn: YesNo; refreshToken: YesNo; refreshWorked: YesNo | "not tried" };
  problem: string | null;
};
export type Credentials = { clientId: string; clientSecret: string };

export const authorizeUrl = (app: OAuthApp, clientId: string, redirectUri: string, state: string) =>
  `${app.authorizeUrl}?${new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, state, ...app.authorizeParams })}`;

/** Returns the code only when the state is the one we sent. */
export function codeFrom(callback: URL, state: string): { code: string } | { problem: string } {
  if (callback.searchParams.get("state") !== state) return { problem: "state did not match" };
  const error = callback.searchParams.get("error");
  if (error) return { problem: `the provider returned ${error.replace(/[^a-z_]/gi, "")}` };
  const code = callback.searchParams.get("code");
  return code ? { code } : { problem: "no code in the callback" };
}

async function tokenRequest(app: OAuthApp, creds: Credentials, grant: Record<string, string>, f: typeof fetch) {
  const basic = app.credentials === "basic";
  const fields: Record<string, string> = basic ? grant : { client_id: creds.clientId, client_secret: creds.clientSecret, ...grant };
  const res = await f(app.tokenUrl, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": app.form ? "application/x-www-form-urlencoded" : "application/json",
      ...(basic ? { Authorization: `Basic ${Buffer.from(`${creds.clientId}:${creds.clientSecret}`).toString("base64")}` } : {}),
    },
    body: app.form ? new URLSearchParams(fields).toString() : JSON.stringify(fields),
    signal: AbortSignal.timeout(30_000),
  });
  const data: any = await res.json().catch(() => ({}));
  return res.ok && data.access_token ? data : { problem: `token request failed (${res.status} ${String(data.error ?? "").replace(/[^a-z_]/gi, "")})` };
}

async function works(app: OAuthApp, accessToken: string, f: typeof fetch) {
  const res = await f(app.testUrl, {
    headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json", "User-Agent": "launchgate-oauth-check", ...app.testHeaders },
    signal: AbortSignal.timeout(30_000),
  });
  const data: any = await res.json().catch(() => ({}));
  return res.ok && app.passes(data);
}

export async function check(app: OAuthApp, creds: Credentials, code: string, redirectUri: string, f: typeof fetch = fetch): Promise<OAuthResult> {
  const result: OAuthResult = { apiCallPassed: false, token: { expiresIn: "no", refreshToken: "no", refreshWorked: "not tried" }, problem: null };
  const first = await tokenRequest(app, creds, { grant_type: "authorization_code", code, redirect_uri: redirectUri }, f);
  if (first.problem) return { ...result, problem: first.problem };
  result.token.expiresIn = first.expires_in ? "yes" : "no";
  result.token.refreshToken = first.refresh_token ? "yes" : "no";
  result.apiCallPassed = await works(app, first.access_token, f);
  if (!result.apiCallPassed) return { ...result, problem: "the test API call failed" };

  if (first.refresh_token) {
    const second = await tokenRequest(app, creds, { grant_type: "refresh_token", refresh_token: first.refresh_token }, f);
    const ok = !second.problem && (await works(app, second.access_token, f));
    result.token.refreshWorked = ok ? "yes" : "no";
    if (!ok) result.problem = second.problem ?? "the API call failed with the refreshed token";
  }
  return result;
}
