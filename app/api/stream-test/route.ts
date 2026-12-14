// Deployment check: does the host let one response stream for two minutes?
export const maxDuration = 300;
export const dynamic = "force-dynamic";

export function GET() {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      for (let second = 0; second <= 120; second += 5) {
        controller.enqueue(encoder.encode(`data: ${second}s\n\n`));
        if (second < 120) await new Promise((r) => setTimeout(r, 5000));
      }
      controller.enqueue(encoder.encode("data: done\n\n"));
      controller.close();
    },
  });
  return new Response(stream, { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" } });
}
