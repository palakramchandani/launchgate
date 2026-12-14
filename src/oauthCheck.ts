// The GitHub web flow plus a real API call. Returns only facts: no token or secret leaves this file.
export type OAuthResult = {
  apiCallPassed: boolean;
  token: { expiresIn: "yes" | "no"; refreshToken: "yes" | "no"; refreshWorked: "yes" | "no" | "not tried" };
  problem: string | null;
};

export const SCOPE = "read:user";

export const authorizeUrl = (clientId: string, redirectUri: string, state: string) =>
  `https://github.com/login/oauth/authorize?${new URLSearchParams({ client_id: clientId, redirect_uri: redirectUri, scope: SCOPE, state })}`;

/** Returns the code only when the state is the one we sent. */
export function codeFrom(callback: URL, state: string): { code: string } | { problem: string } {
  if (callback.searchParams.get("state") !== state) return { problem: "state did not match" };
  const error = callback.searchParams.get("error");
  if (error) return { problem: `GitHub returned ${error.replace(/[^a-z_]/gi, "")}` };
  const code = callback.searchParams.get("code");
  return code ? { code } : { problem: "no code in the callback" };
}

async function tokenRequest(body: Record<string, string>, f: typeof fetch) {
  const res = await f("https://github.com/login/oauth/access_token", {
    method: "POST",
    headers: { Accept: "application/json", "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  });
  const data: any = await res.json().catch(() => ({}));
  return res.ok && data.access_token ? data : { problem: `token request failed (${res.status} ${String(data.error ?? "").replace(/[^a-z_]/gi, "")})` };
}

async function readsUser(accessToken: string, f: typeof fetch) {
  const res = await f("https://api.github.com/user", {
    headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/vnd.github+json", "User-Agent": "launchgate-oauth-check" },
    signal: AbortSignal.timeout(30_000),
  });
  const data: any = await res.json().catch(() => ({}));
  return res.ok && typeof data.id === "number";
}

export async function check(app: { clientId: string; clientSecret: string }, code: string, redirectUri: string, f: typeof fetch = fetch): Promise<OAuthResult> {
  const creds = { client_id: app.clientId, client_secret: app.clientSecret };
  const result: OAuthResult = { apiCallPassed: false, token: { expiresIn: "no", refreshToken: "no", refreshWorked: "not tried" }, problem: null };

  const first = await tokenRequest({ ...creds, code, redirect_uri: redirectUri }, f);
  if (first.problem) return { ...result, problem: first.problem };
  result.token.expiresIn = first.expires_in ? "yes" : "no";
  result.token.refreshToken = first.refresh_token ? "yes" : "no";
  result.apiCallPassed = await readsUser(first.access_token, f);
  if (!result.apiCallPassed) return { ...result, problem: "GET /user failed" };

  if (first.refresh_token) {
    const second = await tokenRequest({ ...creds, grant_type: "refresh_token", refresh_token: first.refresh_token }, f);
    const worked = !second.problem && (await readsUser(second.access_token, f));
    result.token.refreshWorked = worked ? "yes" : "no";
    if (!worked) result.problem = second.problem ?? "GET /user failed with the refreshed token";
  }
  return result;
}
