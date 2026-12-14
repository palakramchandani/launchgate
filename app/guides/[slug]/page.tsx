import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { notFound } from "next/navigation";
import { Attempt, type Guide } from "../../../src/schema.ts";
import { GuideView } from "./GuideView.tsx";

export const dynamic = "force-dynamic";

async function json(folder: string, slug: string) {
  try {
    return JSON.parse(await readFile(join(process.cwd(), "data", folder, `${slug}.json`), "utf8"));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw e;
  }
}

export default async function Page({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!/^[a-z0-9-]+$/.test(slug)) notFound();
  const guide = (await json("guides", slug)) as Guide | null;
  if (!guide) notFound();
  // The attempt file is newer than the copy inside a saved guide.
  const attempt = await json("attempts", slug);
  return <GuideView guide={guide} attempt={attempt ? Attempt.parse(attempt) : null} />;
}
