import { notFound } from "next/navigation";
import { readAttempt } from "../../../src/deps.ts";
import { findGuide, validSlug } from "../../../src/library.ts";
import { ACCESS, AUDIENCES } from "../../../src/schema.ts";
import { storeFromEnv } from "../../../src/store.ts";
import { DEFAULT_SITUATION } from "../../../src/words.ts";
import { GuideView } from "./GuideView.tsx";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ who?: string; data?: string }> };

export default async function Page({ params, searchParams }: Props) {
  const { slug } = await params;
  const { who, data } = await searchParams;
  if (!validSlug(slug)) notFound();
  const guide = await findGuide(slug, storeFromEnv());
  if (!guide) notFound();
  const situation = {
    audience: AUDIENCES.find((a) => a === who) ?? DEFAULT_SITUATION.audience,
    access: ACCESS.find((a) => a === data) ?? DEFAULT_SITUATION.access,
  };
  // The attempt file is newer than the copy inside a saved guide.
  return <GuideView guide={guide} attempt={await readAttempt(slug)} situation={situation} />;
}
