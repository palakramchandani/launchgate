import { notFound } from "next/navigation";
import { readAttempt } from "../../../src/deps.ts";
import { findGuide, validSlug } from "../../../src/library.ts";
import { storeFromEnv } from "../../../src/store.ts";
import { GuideView } from "./GuideView.tsx";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ who?: string }> };

export default async function Page({ params, searchParams }: Props) {
  const { slug } = await params;
  const { who } = await searchParams;
  if (!validSlug(slug)) notFound();
  const guide = await findGuide(slug, storeFromEnv());
  if (!guide) notFound();
  // The attempt file is newer than the copy inside a saved guide.
  return <GuideView guide={guide} attempt={await readAttempt(slug)} who={who === "others" ? "others" : "me"} />;
}
