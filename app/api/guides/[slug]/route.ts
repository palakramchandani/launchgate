import { findGuide } from "../../../../src/library.ts";
import { storeFromEnv } from "../../../../src/store.ts";

export const dynamic = "force-dynamic";

// The guide as data, with every claim's quote, for an agent or a reviewer.
export async function GET(_: Request, { params }: { params: Promise<{ slug: string }> }) {
  const guide = await findGuide((await params).slug, storeFromEnv());
  return guide ? Response.json(guide) : Response.json({ error: "No guide with that name" }, { status: 404 });
}
