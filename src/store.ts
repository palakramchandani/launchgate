import type { Guide } from "./schema.ts";

export type Claimed = { result: "ok"; id: number } | { result: "busy" | "ip_limit" | "day_limit" };
export type Store = {
  get(slug: string): Promise<Guide | null>;
  list(): Promise<Guide[]>;
  save(guide: Guide): Promise<void>;
  claim(slug: string, ipHash: string, perIp: number, perDay: number): Promise<Claimed>;
  finish(id: number): Promise<void>;
};

export function supabase(url: string, key: string, f: typeof fetch = fetch): Store {
  async function call(path: string, init: RequestInit = {}) {
    const res = await f(`${url.replace(/\/$/, "")}/rest/v1/${path}`, {
      ...init,
      headers: { apikey: key, "Content-Type": "application/json", ...init.headers },
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`Database returned ${res.status}`);
    const text = await res.text();
    return text ? JSON.parse(text) : null;
  }
  return {
    get: async (slug) => (await call(`guides?select=guide&slug=eq.${encodeURIComponent(slug)}`))[0]?.guide ?? null,
    list: async () => (await call("guides?select=guide&order=updated_at.desc&limit=200")).map((r: { guide: Guide }) => r.guide),
    save: async (guide) => {
      await call("guides?on_conflict=slug", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
        body: JSON.stringify({ slug: guide.slug, guide, updated_at: new Date().toISOString() }),
      });
    },
    claim: (slug, ipHash, perIp, perDay) =>
      call("rpc/claim_run", { method: "POST", body: JSON.stringify({ p_slug: slug, p_ip: ipHash, p_per_ip: perIp, p_per_day: perDay }) }),
    finish: async (id) => {
      await call(`runs?id=eq.${id}`, { method: "PATCH", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ finished_at: new Date().toISOString() }) });
    },
  };
}

export const storeFromEnv = (env: NodeJS.ProcessEnv = process.env): Store | null =>
  env.SUPABASE_URL && env.SUPABASE_SECRET_KEY ? supabase(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY) : null;
