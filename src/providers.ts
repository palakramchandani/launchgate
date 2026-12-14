export type Page = { url: string; title: string; text: string };
export type Search = (query: string, domains?: string[]) => Promise<Page[]>;
export type Llm = { name: string; maxInputChars: number; json: (prompt: string) => Promise<unknown> };
export type ComposioInfo = {
  toolkit: string | null; // Composio's slug, only when the name matched exactly
  closeNames: string[];
  authGuideUrl: string | null;
  appUrl: string | null;
  status: "managed" | "not_managed" | "unknown";
  apps: { id: string; isDefault: boolean }[];
};
export type Composio = (appName: string) => Promise<ComposioInfo>;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Free tiers return 429 often, so wait and retry before giving up.
export async function post(url: string, headers: Record<string, string>, body: unknown, f: typeof fetch = fetch, waitMs = 5000, timeoutMs = 90_000): Promise<any> {
  for (let attempt = 1; ; attempt++) {
    const res = await f(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (res.ok) return res.json();
    const text = await res.text();
    // A used-up daily quota will not come back in a few seconds.
    const daily = res.status === 429 && /PerDay|per day/i.test(text);
    if (!daily && (res.status === 429 || res.status >= 500) && attempt < 3) {
      // Services that limit tokens per minute say how long to wait.
      const asked = Number(res.headers.get("retry-after")) * 1000;
      await sleep(Math.min(Math.max(asked || 0, waitMs * attempt), 45_000));
      continue;
    }
    throw new Error(`${new URL(url).host} returned ${res.status}${daily ? " (daily free quota used up)" : ""}: ${text.slice(0, 300)}`);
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

// GEMINI_MODEL may list several ids, tried in order, because free-tier models are often busy.
export const modelList = (value: string) => value.split(",").map((m) => m.trim()).filter(Boolean);

export type Extract = (urls: string[]) => Promise<Page[]>;

// Reads named pages, for the official ones search does not return.
export const tavilyExtract = (key: string, f: typeof fetch = fetch): Extract => async (urls) => {
  const data = await post("https://api.tavily.com/extract", { Authorization: `Bearer ${key}` }, { urls, format: "text" }, f);
  return (data.results ?? []).map((r: any) => ({ url: r.url, title: "", text: r.raw_content ?? "" }));
};

export const gemini = (key: string, model: string, f: typeof fetch = fetch, timeoutMs = 90_000): Llm => ({
  name: model,
  maxInputChars: 80_000,
  async json(prompt) {
    const data = await post(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      { "x-goog-api-key": key },
      {
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          responseMimeType: "application/json",
          temperature: 0.1,
          // Long default thinking pushes calls past the timeout.
          ...(model.startsWith("gemini-3") ? { thinkingConfig: { thinkingLevel: "low" } } : {}),
        },
      },
      f,
      5000,
      timeoutMs,
    );
    const text = data.candidates?.[0]?.content?.parts?.map((p: any) => p.text ?? "").join("");
    if (!text) throw new Error("Gemini returned no text");
    return JSON.parse(text);
  },
});

export const groq = (key: string, model: string): Llm => ({
  name: model,
  maxInputChars: 13_000, // the free tier allows 8,000 tokens a minute, input and output together
  async json(prompt) {
    const data = await post(
      "https://api.groq.com/openai/v1/chat/completions",
      { Authorization: `Bearer ${key}` },
      { model, temperature: 0.1, ...(model.includes("gpt-oss") ? { reasoning_effort: "low" } : {}), response_format: { type: "json_object" }, messages: [{ role: "user", content: prompt }] },
    );
    return JSON.parse(data.choices[0].message.content);
  },
});

const COMPOSIO = "https://backend.composio.dev/api/v3.1/toolkits";
const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

export const composio = (key: string, f: typeof fetch = fetch): Composio => {
  let list: Promise<{ slug: string; name: string }[]> | undefined;

  async function get(url: string): Promise<any> {
    const res = await f(url, { headers: { "x-api-key": key }, signal: AbortSignal.timeout(20_000) });
    if (res.status === 401 || res.status === 403)
      throw new Error(`Composio rejected the API key (${res.status}). It needs a project API key, which starts with ak_`);
    if (!res.ok) throw new Error(`Composio returned ${res.status}`);
    return res.json();
  }

  async function toolkits() {
    const items: { slug: string; name: string }[] = [];
    let cursor: string | undefined;
    do {
      const page = await get(`${COMPOSIO}?limit=1000${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
      items.push(...page.items);
      cursor = page.next_cursor ?? undefined;
    } while (cursor && items.length < 20_000);
    return items;
  }

  return async (appName) => {
    list ??= toolkits().catch((e) => {
      list = undefined;
      throw e;
    });
    const all = await list;
    const want = plain(appName);
    const match = all.find((t) => plain(t.slug) === want) ?? all.find((t) => plain(t.name) === want);
    // No exact match means we do not know. Say which names are close instead of picking one.
    if (!match) {
      const closeNames = want.length < 3 ? [] : all.filter((t) => plain(t.name).includes(want)).slice(0, 5).map((t) => t.name);
      return { toolkit: null, closeNames, authGuideUrl: null, appUrl: null, status: "unknown", apps: [] };
    }
    const t = await get(`${COMPOSIO}/${encodeURIComponent(match.slug)}`);
    return {
      toolkit: match.slug,
      closeNames: [],
      authGuideUrl: t.auth_guide_url ?? null,
      appUrl: t.meta?.app_url ?? null,
      status: t.composio_managed_auth_schemes?.length ? "managed" : "not_managed",
      apps: (t.composio_managed_auth ?? []).map((a: any) => ({ id: a.managed_app_id, isDefault: !!a.is_default })),
    };
  };
};
