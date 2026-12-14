import { depsFromEnv } from "../../../src/deps.ts";
import { hashIp, serveGeneration, type Event } from "../../../src/serve.ts";
import { storeFromEnv } from "../../../src/store.ts";

export const maxDuration = 300;
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  const store = storeFromEnv();
  // Vercel sets this header itself, so a visitor cannot choose their own address.
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      let open = true;
      const emit = (e: Event) => {
        if (!open) return;
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(e)}\n\n`));
        } catch {
          open = false; // the visitor left; the run still finishes and is saved
        }
      };
      // Without storage there are no limits, so nothing is generated.
      if (!store) emit({ type: "error", text: "Generation is not set up on this server." });
      else
        await serveGeneration(body?.app, hashIp(ip, process.env.SUPABASE_SECRET_KEY!), {
          store,
          emit,
          deps: () => depsFromEnv(process.env, 60_000),
          perIp: Number(process.env.LIMIT_PER_IP) || 5,
          perDay: Number(process.env.LIMIT_PER_DAY) || 20,
        });
      if (open) controller.close();
    },
  });
  return new Response(stream, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform" } });
}
