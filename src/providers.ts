export type Page = { url: string; title: string; text: string };
export type Search = (query: string, domains?: string[]) => Promise<Page[]>;
export type Llm = { name: string; maxInputChars: number; json: (prompt: string) => Promise<unknown> };
export type ComposioInfo = {
  appUrl: string | null;
  status: "managed" | "not_managed" | "unknown";
  apps: { id: string; isDefault: boolean }[];
};
export type Composio = (slug: string) => Promise<ComposioInfo>;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Free tiers return 429 often, so wait and retry before giving up.
export async function post(url: string, headers: Record<string, string>, body: unknown, f: typeof fetch = fetch, waitMs = 5000): Promise<any> {
  for (let attempt = 1; ; attempt++) {
    const res = await f(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(90_000),
    });
    if (res.ok) return res.json();
    if ((res.status === 429 || res.status >= 500) && attempt < 3) {
      await sleep(waitMs * attempt);
      continue;
    }
    throw new Error(`${new URL(url).host} returned ${res.status}: ${(await res.text()).slice(0, 300)}`);
  }
}

export const tavily = (key: string): Search => async (query, domains) => {
  const data = await post(
    "https://api.tavily.com/search",
    { Authorization: `Bearer ${key}` },
    { query, max_results: 4, search_depth: "basic", include_raw_content: "text", ...(domains?.length ? { include_domains: domains } : {}) },
  );
  return (data.results ?? []).map((r: any) => ({ url: r.url, title: r.title ?? "", text: r.raw_content || r.content || "" }));
};

export const gemini = (key: string, model: string): Llm => ({
  name: model,
  maxInputChars: 80_000,
  async json(prompt) {
    const data = await post(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      { "x-goog-api-key": key },
      { contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseMimeType: "application/json", temperature: 0.1 } },
    );
    const text = data.candidates?.[0]?.content?.parts?.map((p: any) => p.text ?? "").join("");
    if (!text) throw new Error("Gemini returned no text");
    return JSON.parse(text);
  },
});

export const groq = (key: string, model: string): Llm => ({
  name: model,
  maxInputChars: 18_000, // free-tier token limits are tight
  async json(prompt) {
    const data = await post(
      "https://api.groq.com/openai/v1/chat/completions",
      { Authorization: `Bearer ${key}` },
      { model, temperature: 0.1, response_format: { type: "json_object" }, messages: [{ role: "user", content: prompt }] },
    );
    return JSON.parse(data.choices[0].message.content);
  },
});

export const composio = (key: string): Composio => async (slug) => {
  const res = await fetch(`https://backend.composio.dev/api/v3.1/toolkits/${encodeURIComponent(slug)}`, {
    headers: { "x-api-key": key },
    signal: AbortSignal.timeout(20_000),
  });
  // A missing toolkit or a failed call must not read as "not managed".
  if (!res.ok) return { appUrl: null, status: "unknown", apps: [] };
  const t: any = await res.json();
  return {
    appUrl: t.meta?.app_url ?? null,
    status: t.composio_managed_auth_schemes?.length ? "managed" : "not_managed",
    apps: (t.composio_managed_auth ?? []).map((a: any) => ({ id: a.managed_app_id, isDefault: !!a.is_default })),
  };
};
